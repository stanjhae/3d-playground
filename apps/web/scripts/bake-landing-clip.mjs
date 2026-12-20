// Bakes the landing hero's trailer (`HeroTrailer`) from the studio recording
// `RECORD=trailer pnpm e2e demo-recording` leaves in apps/web/trailer-frames/:
// the screencast's frames and, per step, when it began and ended (reel.json).
//
//   node scripts/bake-landing-clip.mjs            bake the frames already there
//   node scripts/bake-landing-clip.mjs --record   record them again first (dev
//                                                 server and local Supabase,
//                                                 as the e2e suite runs)
//
// Each step is cut to its length in src/components/landing/trailer-cut.json,
// in that order: sped up (at most 4×) where the recording took longer, its
// end kept, so the result of each step is what's seen. Then encoded twice,
// with no sound track: AV1 (most browsers) and H.264 (Safari before AV1, older
// phones), 30 fps, a keyframe a second. The poster is the trailer's first
// frame, so the switch from picture to video doesn't jump.
//
// Needs ffmpeg (with libsvtav1 and libx264) and cwebp on the PATH. Keep the
// results within scripts/budgets.json (`landingTrailerKiB`, `landingPictureKiB`).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const frames = `${root}trailer-frames/`
const out = (name) => `${root}public/landing/${name}`
const cut = JSON.parse(readFileSync(`${root}src/components/landing/trailer-cut.json`, 'utf8'))
const { width, height, fps } = cut
const MAX_SPEED = 4
// Quality: tuned by eye on a 392 px phone and a laptop (screen content: flat
// colour, sharp type, one moving garment). At these, AV1 and H.264 are each
// about 1.25 MiB for 29 s and look alike (19 Dec); AV1 wins on size only at a
// lower quality, so raise TRAILER_AV1_CRF if the budget ever bites.
const AV1_CRF = Number(process.env.TRAILER_AV1_CRF ?? 48)
const H264_CRF = Number(process.env.TRAILER_H264_CRF ?? 30)

if (process.argv.includes('--record')) {
  execFileSync('pnpm', ['exec', 'playwright', 'test', 'demo-recording', '-g', 'landing trailer', '--project', 'chromium', '--reporter', 'line'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, RECORD: 'trailer' },
  })
}

const reel = JSON.parse(readFileSync(`${frames}reel.json`, 'utf8'))
const work = mkdtempSync(join(tmpdir(), 'flv-trailer-'))

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
}

/** One step, cut to `seconds`: its frames as they were drawn, retimed and scaled. */
function bakeCut({ id, seconds }, index) {
  const mark = reel.cuts[id]

  if (!mark) {
    throw new Error(`The recording has no "${id}" step: record again (--record)`)
  }

  const shot = reel.frames.filter((frame) => frame.reel === mark.reel).sort((a, b) => a.t - b.t)
  const length = mark.to - mark.from
  const speed = Math.min(MAX_SPEED, Math.max(1, length / seconds))
  const from = Math.max(mark.from, mark.to - seconds * speed)
  // The frame on screen when the cut starts, then every frame drawn during it.
  const before = shot.filter((frame) => frame.t <= from).at(-1)
  const during = shot.filter((frame) => frame.t > from && frame.t < mark.to)
  const list = [...(before ? [{ ...before, t: from }] : []), ...during]

  if (list.length === 0) {
    throw new Error(`No frames for "${id}"`)
  }

  const lines = ['ffconcat version 1.0']
  list.forEach((frame, at) => {
    const next = list[at + 1]?.t ?? mark.to
    lines.push(`file '${frames}${frame.file}'`, `duration ${Math.max(0.001, next - frame.t).toFixed(4)}`)
  })
  // The concat demuxer drops the last entry's duration without a closing file.
  lines.push(`file '${frames}${list.at(-1).file}'`)
  const listFile = join(work, `${id}.txt`)
  writeFileSync(listFile, lines.join('\n'))
  const output = join(work, `${String(index).padStart(2, '0')}-${id}.mkv`)
  ffmpeg([
    '-f', 'concat', '-safe', '0', '-i', listFile,
    '-vf', [
      `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`,
      `fps=${fps}`,
      `scale=${width}:${height}:flags=lanczos`,
      `tpad=stop_mode=clone:stop_duration=${seconds}`,
      `trim=duration=${seconds}`,
      'setsar=1',
    ].join(','),
    '-c:v', 'ffv1', '-pix_fmt', 'yuv420p', output,
  ])
  console.log(`${id}: ${length.toFixed(1)} s recorded, ${speed.toFixed(2)}× → ${seconds} s (${list.length} frames)`)
  return output
}

try {
  const parts = cut.cuts.map(bakeCut)
  const joined = join(work, 'parts.txt')
  writeFileSync(joined, parts.map((part) => `file '${part}'`).join('\n'))
  const master = join(work, 'master.mkv')
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', joined, '-c', 'copy', master])

  const common = ['-an', '-r', String(fps), '-g', String(fps), '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
  ffmpeg(['-i', master, '-c:v', 'libsvtav1', '-preset', '4', '-crf', String(AV1_CRF), '-svtav1-params', 'tune=0', ...common, out('trailer-av1.mp4')])
  ffmpeg(['-i', master, '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', String(H264_CRF), '-profile:v', 'main', '-level', '3.1', ...common, out('trailer-h264.mp4')])

  // The poster: the trailer's first frame, at the two widths the hero asks for.
  const first = join(work, 'first.png')
  ffmpeg(['-i', master, '-frames:v', '1', first])
  execFileSync('cwebp', ['-quiet', '-q', '74', first, '-o', out('trailer-poster-720.webp')], { stdio: 'inherit' })
  execFileSync('cwebp', ['-quiet', '-q', '74', '-resize', '480', String(Math.round((480 * height) / width)), first, '-o', out('trailer-poster-480.webp')], {
    stdio: 'inherit',
  })

  const seconds = cut.cuts.reduce((sum, item) => sum + item.seconds, 0)
  for (const name of ['trailer-av1.mp4', 'trailer-h264.mp4', 'trailer-poster-720.webp', 'trailer-poster-480.webp']) {
    const bytes = statSync(out(name)).size
    const rate = name.endsWith('.mp4') ? `, ${((bytes * 8) / seconds / 1000).toFixed(0)} kbit/s` : ''
    console.log(`${name}: ${(bytes / 1024).toFixed(1)} KiB${rate}`)
  }
  console.log(`${seconds.toFixed(1)} s at ${fps} fps, ${width} × ${height}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
