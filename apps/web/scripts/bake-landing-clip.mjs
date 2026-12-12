// Bakes the landing's "How it works" clip (public/landing/how-it-works.*)
// from the recording `RECORD=landing pnpm e2e demo-recording` leaves in
// apps/web (landing-clip.webm, with its crop and start in landing-clip.json):
// cut to the moment the drawing starts, cropped to the flat side and the 3D
// view, sped up a little, scaled, and compressed as MP4 (H.264, which every
// browser plays; VP9 came out larger) with no sound track, plus a WebP
// poster of its last frame.
// Needs ffmpeg and cwebp on the PATH. Keep the results within scripts/budgets.json
// (`landingClipKiB`, `landingPictureKiB`).
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const input = `${root}landing-clip.webm`
const { x, y, width, height, start } = JSON.parse(readFileSync(`${root}landing-clip.json`, 'utf8'))
const out = (name) => `${root}public/landing/${name}`
const SPEED = 1.5
const WIDTH = 720
const even = (value) => Math.floor(value / 2) * 2
const filter = `crop=${even(width)}:${even(height)}:${x}:${y},setpts=PTS/${SPEED},scale=${WIDTH}:-2,fps=24`
const from = String(Math.max(0, start - 0.3))

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
}

ffmpeg(['-ss', from, '-i', input, '-an', '-vf', filter, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out('how-it-works.mp4')])
// The last frame: the drawing and the word on both the flat side and the tee.
const frame = `${tmpdir()}/flv-how-it-works-${process.pid}.png`
ffmpeg(['-sseof', '-0.2', '-i', out('how-it-works.mp4'), '-frames:v', '1', frame])
execFileSync('cwebp', ['-quiet', '-q', '78', frame, '-o', out('how-it-works.webp')], { stdio: 'inherit' })
rmSync(frame)

for (const name of ['how-it-works.mp4', 'how-it-works.webp']) {
  console.log(`${name}: ${(statSync(out(name)).size / 1024).toFixed(1)} KiB`)
}
