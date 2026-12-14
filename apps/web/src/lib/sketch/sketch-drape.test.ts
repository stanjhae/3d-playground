import { describe, expect, test } from 'vitest'

import { type DrapeShape, bodyColliders } from '../cloth/colliders'
import { simulateCloth } from '../cloth/solver'
import { flattenOutline } from '../pattern/bezier'
import { clothFromPattern } from '../pattern/build-cloth'
import { expandPieces } from '../pattern/mirror'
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
function insideBody(x: number, y: number, z: number, shape?: DrapeShape) {
  return bodyColliders({ shape }).some((c) => {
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

/** Front to back across the cloth between two heights, metres: how deep it reads from the side. */
function depthBetween(x: ArrayLike<number>, low: number, high: number) {
  let front = -Infinity
  let back = Infinity

  for (let i = 0; i < x.length; i += 3) {
    if (x[i + 1]! > low && x[i + 1]! < high) {
      front = Math.max(front, x[i + 2]!)
      back = Math.min(back, x[i + 2]!)
    }
  }

  return front - back
}

function drapeChecks(pattern: CanonicalPattern, shape?: DrapeShape) {
  const built = clothFromPattern({ pattern, colliders: bodyColliders({ shape }), ...(shape ? { shape } : {}) })
  const result = simulateCloth(built.input, { maxSeconds: 8 })
  const x = result.positions
  let inside = 0
  let finite = true
  let top = -Infinity
  let bottom = Infinity
  let reach = 0

  for (let i = 0; i < x.length; i += 3) {
    finite &&= Number.isFinite(x[i]!) && Number.isFinite(x[i + 1]!) && Number.isFinite(x[i + 2]!)
    inside += insideBody(x[i]!, x[i + 1]!, x[i + 2]!, shape) ? 1 : 0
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

  return {
    settled: result.settled,
    finite,
    inside,
    particles: x.length / 3,
    top,
    bottom,
    reach,
    gap,
    chestDepth: depthBetween(x, 1.15, 1.3),
    hipDepth: depthBetween(x, 0.85, 0.92),
  }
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

/**
 * The round drape body (client feedback, 11 Dec, clip 11: "no depth from
 * the side"; `DrapeShape`, behind VITE_FLP_ROUND_DRAPE). On the flat body
 * a sketched tee was 16 cm deep at the chest and a dress 13 cm; on the
 * round one every starter is about 21 cm deep, a dress form's, and still
 * drapes cleanly.
 */
describe('on the round drape body, sketched garments have depth from the side', () => {
  test.each(SKETCH_EXAMPLES.map((entry) => [entry.id, entry]))(
    '%s',
    (_, entry) => {
      const result = interpretSketch({ sketch: entry.sketch })

      if (!result.ok) {
        throw new Error(result.message)
      }

      const drape = drapeChecks(result.pattern, 'round')
      expect(drape.finite).toBe(true)
      expect(drape.settled).toBe(true)
      expect(drape.gap).toBeLessThan(1e-6)
      expect(drape.inside).toBe(0)
      expect(drape.top).toBeLessThan(1.6)
      expect(drape.reach).toBeLessThan(0.75)

      // Depth where the garment is: the chest for a top or dress, the hips for a skirt or trousers.
      const upper = result.family.startsWith('top') || result.family.startsWith('dress')
      expect(upper ? drape.chestDepth : drape.hipDepth).toBeGreaterThan(0.19)
    },
    30_000,
  )

  /**
   * The round body's hips once hung a 22 cm deep ball between the thighs,
   * below the crotch the sketch reader draws: the shorts were pulled up
   * round it and their legs splayed out like a skirt's, 20 cm from the
   * middle at the hem where the flat body's hang at 14 cm (14 Dec).
   */
  test('sketched shorts hang with their legs down, as on the flat body, not splayed round the seat', () => {
    const result = interpretSketch({ sketch: SKETCH_EXAMPLES.find((entry) => entry.id === 'shorts')!.sketch })

    if (!result.ok) {
      throw new Error(result.message)
    }

    // How far out the legs hang: the mean |x| of the lowest tenth of the cloth.
    const legsOut = (shape: DrapeShape) => {
      const built = clothFromPattern({ pattern: result.pattern, colliders: bodyColliders({ shape }), shape })
      const x = simulateCloth(built.input, { maxSeconds: 8 }).positions
      const heights = Array.from({ length: x.length / 3 }, (_, i) => x[i * 3 + 1]!).sort((a, b) => a - b)
      const low = heights[Math.floor(heights.length / 10)]!
      let sum = 0
      let count = 0

      for (let i = 0; i < x.length; i += 3) {
        if (x[i + 1]! <= low) {
          sum += Math.abs(x[i]!)
          count += 1
        }
      }

      return sum / count
    }

    expect(legsOut('round')).toBeLessThan(legsOut('flat') + 0.02)
  }, 30_000)

  test('the boxy tee is at least 4 cm deeper at the chest than on the flat body', () => {
    const result = interpretSketch({ sketch: SKETCH_EXAMPLES.find((entry) => entry.id === 'boxy-tee')!.sketch })

    if (!result.ok) {
      throw new Error(result.message)
    }

    const flat = drapeChecks(result.pattern, 'flat')
    const round = drapeChecks(result.pattern, 'round')
    expect(round.chestDepth - flat.chestDepth).toBeGreaterThan(0.04)
  }, 30_000)
})

/**
 * How far a hem's seam point hangs below the hem 5–12 cm either side of it,
 * metres, at the worst seam: the V a seam makes when the hem isn't trued.
 */
function hemDropAtSeams(pattern: CanonicalPattern, shape: DrapeShape) {
  const built = clothFromPattern({ pattern, colliders: bodyColliders({ shape }), shape })
  const x = simulateCloth(built.input, { maxSeconds: 8 }).positions
  // Each piece's hem, flattened: segments between its hem points, millimetres.
  const hems = expandPieces({ pattern }).map((piece) => {
    const flat = flattenOutline({ outline: piece.outline })
    const hem = new Set(piece.roles?.hem ?? [])
    const segments: [number, number, number, number][] = []

    piece.outline.forEach((point, index) => {
      const next = piece.outline[(index + 1) % piece.outline.length]!

      if (!hem.has(point.id) || !hem.has(next.id)) {
        return
      }

      const to = index + 1 === piece.outline.length ? flat.points.length : flat.corners[index + 1]!

      for (let k = flat.corners[index]!; k < to; k += 1) {
        const [a, b] = [flat.points[k]!, flat.points[(k + 1) % flat.points.length]!]
        segments.push([a[0], a[1], b[0], b[1]])
      }
    })

    return segments
  })
  const onHem = Array.from({ length: built.pieceOf.length }, (_, i) =>
    hems[built.pieceOf[i]!]!.some(([ax, ay, bx, by]) => {
      const [px, py] = [built.flat[i * 2]!, built.flat[i * 2 + 1]!]
      const [vx, vy] = [bx - ax, by - ay]
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)))
      return Math.hypot(px - ax - vx * t, py - ay - vy * t) < 1
    }),
  )
  const stitches = built.input.stitches
  let worst = -Infinity

  for (let k = 0; k < stitches.length; k += 2) {
    const seam = stitches[k]!

    if (!onHem[seam]) {
      continue
    }

    let sum = 0
    let count = 0

    for (let i = 0; i < onHem.length; i += 1) {
      const away = Math.hypot(x[i * 3]! - x[seam * 3]!, x[i * 3 + 2]! - x[seam * 3 + 2]!)

      if (onHem[i] && away > 0.05 && away < 0.12) {
        sum += x[i * 3 + 1]!
        count += 1
      }
    }

    if (count > 0) {
      worst = Math.max(worst, sum / count - x[seam * 3 + 1]!)
    }
  }

  return worst
}

describe('a sketched hem hangs level where it meets a seam', () => {
  // Before the hems were trued (14 Dec) the seam point hung 13–38 mm below
  // the hem beside it: a V at the flared skirt's sides, the dress's, the
  // shorts' and trousers' outseams.
  for (const id of ['flared-skirt', 'a-line-dress', 'shorts', 'straight-trousers']) {
    test(`${id}, on either drape body`, () => {
      const result = interpretSketch({ sketch: SKETCH_EXAMPLES.find((entry) => entry.id === id)!.sketch })

      if (!result.ok) {
        throw new Error(result.message)
      }

      for (const shape of ['flat', 'round'] as const) {
        expect(hemDropAtSeams(result.pattern, shape), shape).toBeLessThan(0.012)
      }
    }, 60_000)
  }
})
