import { describe, expect, test } from 'vitest'

import { clothFromPattern } from '../pattern/build-cloth'
import { PATTERN_TEMPLATE_KEYS, patternTemplateFor } from '../pattern/templates'
import { bodyColliders } from './colliders'
import { type DrapeMessage, type DrapedMesh, runDrapeJob } from './drape-job'

/**
 * Drape time for every current garment's pattern template, as the cloth
 * worker runs it (full collision, desktop node). Skipped unless
 * `DRAPE_BENCH=1`; `DRAPE_BENCH_OUT=<file>` also writes the rows as JSON.
 * Each garment drapes twice: the second run must match the first exactly.
 *
 *   DRAPE_BENCH=1 pnpm vitest run drape-bench
 */
const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
const BENCH = ENV.DRAPE_BENCH === '1'
// Older tee versions are kept for saved designs; the bench measures what the studio starts from now.
const GARMENTS = PATTERN_TEMPLATE_KEYS.filter((key) => !/^tee-crew-short@[456]$/.test(key))

function patternOf(key: string) {
  const [templateId, version] = key.split('@')
  return patternTemplateFor({ templateId: templateId!, templateVersion: Number(version) })!.pattern
}

/** Building the cloth alone (meshing every piece, sewing), best of three. */
function buildMs(key: string) {
  const pattern = patternOf(key)
  let best = Infinity

  for (let run = 0; run < 3; run += 1) {
    const started = performance.now()
    clothFromPattern({ pattern, colliders: bodyColliders() })
    best = Math.min(best, performance.now() - started)
  }

  return best
}

function drape(key: string) {
  const pattern = patternOf(key)
  let mesh: DrapedMesh | null = null
  const started = performance.now()
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message: DrapeMessage) => {
    if (message.type === 'done') {
      mesh = message.mesh
    } else if (message.type === 'failed') {
      throw new Error(message.message)
    }
  })
  const ms = performance.now() - started
  return { mesh: mesh! as DrapedMesh, ms }
}

describe.skipIf(!BENCH)('drape bench', () => {
  test('every garment drapes, repeatably', async () => {
    const rows = GARMENTS.map((key) => {
      const first = drape(key)
      const second = drape(key)
      const same =
        first.mesh.positions.length === second.mesh.positions.length &&
        first.mesh.positions.every((value, i) => value === second.mesh.positions[i]) &&
        first.mesh.indices.every((value, i) => value === second.mesh.indices[i])
      return {
        garment: key,
        particles: first.mesh.positions.length / 3,
        triangles: first.mesh.indices.length / 3,
        ms: Math.round(Math.min(first.ms, second.ms)),
        buildMs: Number(buildMs(key).toFixed(1)),
        settled: first.mesh.settled,
        seconds: Number(first.mesh.seconds.toFixed(2)),
        repeatable: same,
      }
    })
    console.table(rows)

    if (ENV.DRAPE_BENCH_OUT) {
      const fs = (await import(
        // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
        'node:fs'
      )) as { writeFileSync: (path: string, data: string) => void }
      fs.writeFileSync(ENV.DRAPE_BENCH_OUT, JSON.stringify(rows, null, 2))
    }

    expect(rows.every((row) => row.repeatable)).toBe(true)
  }, 600_000)
})
