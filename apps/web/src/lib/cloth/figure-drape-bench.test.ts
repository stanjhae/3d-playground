import { describe, expect, test } from 'vitest'

import { avatarBodyMesh } from '../avatar-body-mesh'
import { AVATAR_PRESETS, avatarMeasurementsFor } from '../avatars'
import { patternTemplateFor } from '../pattern/templates'
import { loadFigureScene } from '../styled-figure.fixtures'
import { buildBodyField, skinDistance } from './body-field'
import { type DrapedMesh, runDrapeJob } from './drape-job'

/**
 * Drape time on each figure's real body, as the cloth worker runs it.
 * Skipped unless `DRAPE_BENCH=1`; `BENCH_GARMENTS=tee-crew-short@7,...`
 * picks the garments, `BENCH_AVATARS=` the figures.
 *
 *   DRAPE_BENCH=1 pnpm vitest run figure-drape-bench
 */
const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const GARMENTS = (ENV.BENCH_GARMENTS ?? 'tee-crew-short@7').split(',')
const AVATARS = ENV.BENCH_AVATARS?.split(',') ?? AVATAR_PRESETS.map((avatar) => avatar.id)

/** Girth of the cloth round the body at a height, centimetres: a ring of its outermost points by angle. */
function girthAt({ mesh, y }: { mesh: DrapedMesh; y: number }) {
  const ring = new Map<number, [number, number]>()

  for (let o = 0; o < mesh.positions.length; o += 3) {
    const [px, py, pz] = [mesh.positions[o]!, mesh.positions[o + 1]!, mesh.positions[o + 2]!]
    if (Math.abs(py - y) > 0.02 || Math.abs(px) > 0.33) continue
    const bin = Math.round((Math.atan2(pz, px) / Math.PI) * 18)
    const before = ring.get(bin)
    if (!before || Math.hypot(...before) < Math.hypot(px, pz)) ring.set(bin, [px, pz])
  }

  const points = [...ring].sort((a, b) => a[0] - b[0]).map(([, point]) => point)
  return Math.round(points.reduce((sum, point, at) => sum + Math.hypot(point[0] - points.at(at - 1)![0], point[1] - points.at(at - 1)![1]), 0) * 100)
}

describe.skipIf(ENV.DRAPE_BENCH !== '1')('draping on each figure', () => {
  test('settles, outside the skin', { timeout: 600_000 }, async () => {
    const scenes = { male: await loadFigureScene({ build: 'male' }), female: await loadFigureScene({ build: 'female' }) }
    const rows = []

    for (const avatarId of AVATARS) {
      const measurements = avatarMeasurementsFor({ avatarId })!
      const body = avatarBodyMesh({ scene: scenes[measurements.build === 'female' ? 'female' : 'male'], measurements })!
      let started = performance.now()
      const field = buildBodyField(body)
      const fieldMs = performance.now() - started
      const skin = skinDistance(body)

      for (const garment of GARMENTS) {
        const [templateId, version] = garment.split('@')
        const { pattern } = patternTemplateFor({ templateId: templateId!, templateVersion: Number(version) })!
        let mesh: DrapedMesh | null = null
        started = performance.now()
        runDrapeJob({ type: 'drape', job: 1, pattern, body }, (message) => {
          if (message.type === 'failed') throw new Error(message.message)
          if (message.type === 'done') mesh = message.mesh
        }, field)
        const ms = performance.now() - started
        const done = mesh! as DrapedMesh
        let deepest = 0
        let inside = 0
        let low = Infinity
        let high = -Infinity

        for (let o = 0; o < done.positions.length; o += 3) {
          const d = skin(done.positions[o]!, done.positions[o + 1]!, done.positions[o + 2]!)
          deepest = Math.min(deepest, d)
          if (d < 0) inside += 1
          low = Math.min(low, done.positions[o + 1]!)
          high = Math.max(high, done.positions[o + 1]!)
        }

        const up = measurements.height / 180
        rows.push({
          avatarId,
          garment,
          particles: done.positions.length / 3,
          fieldMs: Math.round(fieldMs),
          solveMs: Math.round(ms),
          settled: done.settled,
          seconds: Number(done.seconds.toFixed(1)),
          inside,
          deepestMm: Math.round(deepest * 1000),
          top: Number((high / up).toFixed(3)),
          hem: Number(low.toFixed(3)),
          chestCm: girthAt({ mesh: done, y: 1.27 * up }),
          waistCm: girthAt({ mesh: done, y: 1.05 * up }),
        })
        expect(Number.isFinite(low)).toBe(true)
      }
    }

    console.table(rows)
  })
})
