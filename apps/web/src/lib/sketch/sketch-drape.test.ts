import { describe, expect, test } from 'vitest'

import { bodyColliders } from '../cloth/colliders'
import { simulateCloth } from '../cloth/solver'
import { clothFromPattern } from '../pattern/build-cloth'
import type { CanonicalPattern } from '../pattern/pattern-document'
import { SKETCH_EXAMPLES } from './examples'
import { fuzzSketch, mulberry32 } from './fuzz-sketches'
import { interpretSketch } from './interpret'

/**
 * Sketched garments on the drape body: they settle, their seams close, no
 * cloth ends up inside the body, and nothing flies off. The same checks as
 * the template tee's (`cloth/drape.test.ts`), on the starter sketches and
 * on a handful of random ones.
 */

/** Inside a capsule, allowing a stitch weld just under the skin. */
function insideBody(x: number, y: number, z: number) {
  return bodyColliders().some((c) => {
    const [sx, sy, sz] = c.s
    const m = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, (c.a[2] + c.b[2]) / 2]
    const l = [(x - m[0]!) / sx, (y - m[1]!) / sy, (z - m[2]!) / sz]
    const a = [(c.a[0] - m[0]!) / sx, (c.a[1] - m[1]!) / sy, (c.a[2] - m[2]!) / sz]
    const b = [(c.b[0] - m[0]!) / sx, (c.b[1] - m[1]!) / sy, (c.b[2] - m[2]!) / sz]
    const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!]
    const len2 = u[0]! ** 2 + u[1]! ** 2 + u[2]! ** 2
    let t = len2 > 0 ? ((l[0]! - a[0]!) * u[0]! + (l[1]! - a[1]!) * u[1]! + (l[2]! - a[2]!) * u[2]!) / len2 : 0
    t = Math.max(0, Math.min(1, t))
    const d = Math.hypot(l[0]! - a[0]! - u[0]! * t, l[1]! - a[1]! - u[1]! * t, l[2]! - a[2]! - u[2]! * t)
    return d < c.r * 0.85
  })
}

function drapeChecks(pattern: CanonicalPattern) {
  const built = clothFromPattern({ pattern, colliders: bodyColliders() })
  const result = simulateCloth(built.input, { maxSeconds: 8 })
  const x = result.positions
  let inside = 0
  let finite = true
  let top = -Infinity
  let bottom = Infinity
  let reach = 0

  for (let i = 0; i < x.length; i += 3) {
    finite &&= Number.isFinite(x[i]!) && Number.isFinite(x[i + 1]!) && Number.isFinite(x[i + 2]!)
    inside += insideBody(x[i]!, x[i + 1]!, x[i + 2]!) ? 1 : 0
    top = Math.max(top, x[i + 1]!)
    bottom = Math.min(bottom, x[i + 1]!)
    reach = Math.max(reach, Math.hypot(x[i]!, x[i + 2]!))
  }

  let gap = 0
  const stitches = built.input.stitches

  for (let k = 0; k < stitches.length; k += 2) {
    const a = stitches[k]! * 3
    const b = stitches[k + 1]! * 3
    gap = Math.max(gap, Math.hypot(x[a]! - x[b]!, x[a + 1]! - x[b + 1]!, x[a + 2]! - x[b + 2]!))
  }

  return { settled: result.settled, finite, inside, particles: x.length / 3, top, bottom, reach, gap }
}

describe('the starter sketches drape cleanly', () => {
  test.each(SKETCH_EXAMPLES.map((entry) => [entry.id, entry]))(
    '%s',
    (_, entry) => {
      const result = interpretSketch({ sketch: entry.sketch })

      if (!result.ok) {
        throw new Error(result.message)
      }

      const drape = drapeChecks(result.pattern)
      expect(drape.finite).toBe(true)
      expect(drape.settled).toBe(true)
      expect(drape.gap).toBeLessThan(1e-6)
      expect(drape.inside).toBe(0)
      // It hangs on the body: nothing above the head, nothing flung wide.
      expect(drape.top).toBeLessThan(1.6)
      expect(drape.reach).toBeLessThan(0.75)

      if (result.family === 'skirt') {
        // The waistband holds it at the waist.
        expect(drape.top).toBeGreaterThan(0.95)
      }
    },
    30_000,
  )
})

describe('random plausible sketches drape without blowing up', () => {
  const random = mulberry32(20251206)
  const drafts = Array.from({ length: 40 }, () => fuzzSketch(random))
    .map((sketch) => interpretSketch({ sketch }))
    .filter((result) => result.ok)
    .slice(0, 6)

  test('enough of them are read to try', () => {
    expect(drafts.length).toBe(6)
  })

  test.each(drafts.map((draft, index) => [index, draft]))(
    'sketch %i',
    (_, draft) => {
      if (!draft.ok) {
        return
      }

      const drape = drapeChecks(draft.pattern)
      expect(drape.finite).toBe(true)
      expect(drape.gap).toBeLessThan(1e-6)
      // A few particles may graze a capsule where a seam welds; none fall through.
      expect(drape.inside).toBeLessThanOrEqual(Math.ceil(drape.particles * 0.002))
      expect(drape.top).toBeLessThan(1.65)
      expect(drape.reach).toBeLessThan(0.9)
    },
    30_000,
  )
})
