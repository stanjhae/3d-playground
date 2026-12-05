import { describe, expect, it } from 'vitest'

import { type DrapeMessage, runDrapeJob } from '../cloth/drape-job.ts'
import { patternTemplateFor } from './templates.ts'
import { TRIM_DEMO } from './trims.ts'

describe('trims spike', () => {
  it('drapes the tee with a sewn pocket and finds the neckline', () => {
    const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
    const run = (trims?: typeof TRIM_DEMO) => {
      let done: Extract<DrapeMessage, { type: 'done' }> | null = null
      const t0 = performance.now()
      runDrapeJob({ type: 'drape', job: 1, pattern: template.pattern, ...(trims ? { trims } : {}) }, (m) => {
        if (m.type === 'done') done = m
        if (m.type === 'failed') throw new Error(m.message)
      })
      return { mesh: done!.mesh, ms: performance.now() - t0 }
    }
    const plain = run()
    const trimmed = run(TRIM_DEMO)
    const t = trimmed.mesh.trims!
    const p = trimmed.mesh.positions
    // How far the sewn pocket edge sits from the tee: the nearest tee vertex to each sewn ring particle.
    let worst = 0
    let lift = 0
    const front = Array.from({ length: trimmed.mesh.pieceOf.length }, (_, i) => i).filter((i) => trimmed.mesh.pieceOf[i] === t.frontPiece)
    t.pocketRing.forEach((i, k) => {
      let best = Infinity
      for (const j of front) best = Math.min(best, Math.hypot(p[i * 3]! - p[j * 3]!, p[i * 3 + 1]! - p[j * 3 + 1]!, p[i * 3 + 2]! - p[j * 3 + 2]!))
      if (t.pocketSewn[k]) worst = Math.max(worst, best)
      else lift = Math.max(lift, best)
    })
    console.log(JSON.stringify({
      plainMs: Math.round(plain.ms), trimmedMs: Math.round(trimmed.ms),
      plainVerts: plain.mesh.pieceOf.length, trimmedVerts: trimmed.mesh.pieceOf.length,
      settled: trimmed.mesh.settled, seconds: trimmed.mesh.seconds,
      ring: t.pocketRing.length, sewn: t.pocketSewn.reduce((a, b) => a + b, 0), neck: t.neckLoop.length,
      sewnEdgeToNearestTeeVertexMm: Math.round(worst * 1000), topEdgeLiftMm: Math.round(lift * 1000),
    }))
    expect(t.neckLoop.length).toBeGreaterThan(10)
    expect(trimmed.mesh.settled).toBe(true)
  }, 120_000)
})
