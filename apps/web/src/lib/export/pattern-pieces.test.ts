import { describe, expect, test } from 'vitest'

import { signedArea } from '../pattern/bezier'
import { fixtureTeePattern } from '../pattern/pattern-fixtures'
import { pointInPolygon, type Point2 } from '../pattern/triangulate'
import { HEM_ALLOWANCE_MM, NECK_ALLOWANCE_MM, SEAM_ALLOWANCE_MM, boundsOf, exportPieces, formatMm, offsetRing, seamLabel } from './pattern-pieces'

const expectBounds = (actual: ReturnType<typeof boundsOf>, expected: ReturnType<typeof boundsOf>) => {
  for (const key of ['minX', 'minY', 'maxX', 'maxY'] as const) {
    expect(actual[key]).toBeCloseTo(expected[key], 9)
  }
}

const square = (size: number): Point2[] => [
  [0, 0],
  [size, 0],
  [size, size],
  [0, size],
]

/** The shortest distance from `point` to the ring's edges. */
function distanceToRing(point: Point2, ring: readonly Point2[]) {
  let best = Infinity

  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy))
  }

  return best
}

describe('offsetRing', () => {
  test('pushes a counter-clockwise square out by the allowance, corners mitred', () => {
    const out = offsetRing({ ring: square(100), distance: 10 })
    expect(out).toHaveLength(4)
    expectBounds(boundsOf([out]), { minX: -10, minY: -10, maxX: 110, maxY: 110 })
    expect(signedArea(out)).toBeCloseTo(120 * 120, 6)
  })

  test('pulls a clockwise ring (a hole) inwards', () => {
    const hole = [...square(100)].reverse()
    const out = offsetRing({ ring: hole, distance: 10 })
    expectBounds(boundsOf([out]), { minX: 10, minY: 10, maxX: 90, maxY: 90 })
  })

  test('squares off a sharp point instead of running far out', () => {
    const spike: Point2[] = [
      [0, 0],
      [100, 0],
      [50, 400],
    ]
    const out = offsetRing({ ring: spike, distance: 10 })
    // Each corner sharper than the mitre limit becomes two points.
    expect(out.length).toBeGreaterThan(3)
    const bounds = boundsOf([out])
    expect(bounds.maxY).toBeLessThanOrEqual(400 + 2 * 10 + 1e-9)
  })

  test('drops repeated points and leaves short rings alone', () => {
    expect(offsetRing({ ring: [[0, 0], [0, 0], [1, 1]], distance: 5 })).toEqual([
      [0, 0],
      [1, 1],
    ])
  })
})

describe('seamLabel', () => {
  test('runs A to Z, then AA', () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(seamLabel)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA'])
  })
})

describe('exportPieces', () => {
  const pattern = fixtureTeePattern()
  const pieces = exportPieces({ pattern })
  const byId = new Map(pieces.map((piece) => [piece.id, piece]))

  test('draws every piece, mirrors included, in millimetres as stored', () => {
    expect(pieces.map((piece) => piece.id)).toEqual(['front', 'back', 'sleeveR', 'sleeveL'])
    expect(byId.get('sleeveL')!.mirrored).toBe(true)
    // The front's hem runs from x −260 to 260 at y 0: the sew line keeps those points.
    const front = byId.get('front')!
    expect(front.sewLine).toContainEqual([-260, 0])
    expect(front.sewLine).toContainEqual([260, 0])
    expect(signedArea(front.sewLine)).toBeGreaterThan(0)
  })

  test('the cut line runs outside the sew line all round: a hem or cuff 25 mm, seams 10 mm, the neckline 6 mm', () => {
    for (const piece of pieces) {
      for (const point of piece.cutLine) {
        expect(pointInPolygon(point, piece.sewLine)).toBe(false)
        // A mitre may stand off further at a corner, but never inside the narrowest allowance.
        expect(distanceToRing(point, piece.sewLine)).toBeGreaterThanOrEqual(NECK_ALLOWANCE_MM - 1e-6)
      }

      // Hem and cuff are the lowest edge of every piece here.
      const sew = boundsOf([piece.sewLine])
      expect(piece.bounds.minY).toBeCloseTo(sew.minY - HEM_ALLOWANCE_MM, 6)
      expect(piece.widthMm).toBeGreaterThanOrEqual(sew.maxX - sew.minX + 2 * SEAM_ALLOWANCE_MM - 1e-6)
    }

    // Halfway along each edge, the cut line stands its allowance out.
    const at = (piece: string, x: number, y: number) => distanceToRing([x, y], byId.get(piece)!.cutLine)
    expect(at('front', 0, 0)).toBeCloseTo(HEM_ALLOWANCE_MM, 6)
    expect(at('front', 257.5, 220)).toBeCloseTo(SEAM_ALLOWANCE_MM, 1)
    expect(at('front', 0, 590)).toBeCloseTo(NECK_ALLOWANCE_MM, 1)
    expect(at('sleeveR', 0, 0)).toBeCloseTo(HEM_ALLOWANCE_MM, 6)
  })

  test('a piece is as big as its outline plus the allowance, in millimetres', () => {
    const front = byId.get('front')!
    expect(front.bounds.minX).toBeLessThanOrEqual(-270)
    expect(front.bounds.maxX).toBeGreaterThanOrEqual(270)
    // 680 mm hem to shoulder-neck point, the hem's allowance below and a seam's above; the neck corner's mitre stands off a little more.
    expect(front.heightMm).toBeGreaterThanOrEqual(680 + HEM_ALLOWANCE_MM + NECK_ALLOWANCE_MM - 1e-6)
    expect(front.heightMm).toBeLessThanOrEqual(680 + HEM_ALLOWANCE_MM + 2 * SEAM_ALLOWANCE_MM)
  })

  test('a slit opens as a vent: its free edge turns up with the hem, the seam above it stays 10 mm', () => {
    const slit = fixtureTeePattern()
    const front = slit.pieces[0]!
    const outline = [...front.outline!]
    outline.splice(2, 0, { id: 'slit', x: 259, y: 200 })
    slit.pieces[0] = { ...front, mirrorOf: undefined, outline }
    slit.seams = slit.seams.map((seam) => (seam.id === 'sideL' ? { ...seam, a: { ...seam.a, from: 'slit' } } : seam))
    const cut = exportPieces({ pattern: slit })[0]!
    expect(distanceToRing([259.5, 100], cut.cutLine)).toBeCloseTo(HEM_ALLOWANCE_MM, 0)
    expect(distanceToRing([257, 320], cut.cutLine)).toBeCloseTo(SEAM_ALLOWANCE_MM, 0)
    // The seam's end partway up the side is notched; the hem's corners aren't.
    expect(cut.notches.some((notch) => Math.hypot(notch.at[0] - 259, notch.at[1] - 200) < 1e-6)).toBe(true)
    expect(cut.notches.some((notch) => notch.at[1] === 0)).toBe(false)
  })

  test('balance notches: one on the front armhole, two on the back, matched on the sleeve cap a third of the armhole up', () => {
    const balance = (id: string) => byId.get(id)!.notches.filter((notch) => notch.balance)
    expect(balance('front')).toHaveLength(2)
    expect(balance('back')).toHaveLength(4)
    expect(balance('sleeveR')).toHaveLength(3)
    expect(balance('sleeveL')).toHaveLength(3)
    const frontArmhole = byId.get('front')!.seams.find((seam) => seam.seamId === 'capFrontL')!
    const capFront = byId.get('sleeveL')!.seams.find((seam) => seam.seamId === 'capFrontL')!
    // Measured from the underarm along each side, both notches sit at the same distance.
    const along = (run: Point2[], at: Point2) => {
      let walked = 0

      for (let i = 1; i < run.length; i += 1) {
        const [a, b] = [run[i - 1]!, run[i]!]
        const t = ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]) ** 2

        if (t >= -1e-6 && t <= 1 + 1e-6 && distanceToRing(at, [a, b]) < 1e-6) {
          return walked + t * Math.hypot(b[0] - a[0], b[1] - a[1])
        }

        walked += Math.hypot(b[0] - a[0], b[1] - a[1])
      }

      return NaN
    }
    const onArmhole = balance('front').find((notch) => notch.at[0] > 0)!
    const onCap = balance('sleeveL').find((notch) => Number.isFinite(along(capFront.run, notch.at)))!
    // The front armhole runs up from the underarm; the cap's front half runs down to it.
    const fromUnderarm = along(frontArmhole.run, onArmhole.at)
    expect(fromUnderarm).toBeCloseTo(frontArmhole.lengthMm / 3, 6)
    expect(capFront.lengthMm - along(capFront.run, onCap.at)).toBeCloseTo(fromUnderarm, 6)
  })

  test('each seam is on both pieces it joins, under one letter, the same length where both sides match', () => {
    const sides = pieces.flatMap((piece) => piece.seams.map((seam) => ({ piece: piece.id, ...seam })))
    expect(sides).toHaveLength(pattern.seams.length * 2)

    for (const [index, seam] of pattern.seams.entries()) {
      const pair = sides.filter((side) => side.seamId === seam.id)
      expect(pair.map((side) => side.label)).toEqual([seamLabel(index), seamLabel(index)])

      if (seam.kind === 'sew') {
        expect(pair[0]!.lengthMm).toBeCloseTo(pair[1]!.lengthMm, 1)
      }
    }

    // The side seam: hemR (260, 0) to armR (255, 440).
    const side = byId.get('front')!.seams.find((seam) => seam.seamId === 'sideL')!
    expect(side.lengthMm).toBeCloseTo(Math.hypot(5, 440), 6)
    expect(side.joins).toBe('Back')
    expect(formatMm(side.lengthMm)).toBe('440 mm')
  })

  test('a mirrored sleeve measures as its source', () => {
    const right = byId.get('sleeveR')!.seams.find((seam) => seam.seamId === 'underR')!
    const left = byId.get('sleeveL')!.seams.find((seam) => seam.seamId === 'underL')!
    expect(left.lengthMm).toBeCloseTo(right.lengthMm, 6)
    expect(byId.get('sleeveL')!.areaMm2).toBeCloseTo(byId.get('sleeveR')!.areaMm2, 3)
  })

  test('seam labels sit inside their piece and notches mark each seam end on the sew line', () => {
    for (const piece of pieces) {
      for (const seam of piece.seams) {
        expect(pointInPolygon(seam.labelAt, piece.sewLine)).toBe(true)
      }

      for (const notch of piece.notches) {
        expect(distanceToRing(notch.at, piece.sewLine)).toBeLessThan(1e-6)
        expect(Math.hypot(...notch.out)).toBeCloseTo(1, 6)
        // Pointing out of the piece.
        expect(pointInPolygon([notch.at[0] + notch.out[0], notch.at[1] + notch.out[1]], piece.sewLine)).toBe(false)
      }
    }
  })

  test('holes are cut an allowance inside, and come off the area', () => {
    const withHole = fixtureTeePattern()
    const front = withHole.pieces[0]!
    const ring = [
      { id: 'h1', x: -50, y: 300 },
      { id: 'h2', x: -50, y: 400 },
      { id: 'h3', x: 50, y: 400 },
      { id: 'h4', x: 50, y: 300 },
    ]
    withHole.pieces[0] = { ...front, mirrorOf: undefined, outline: front.outline!, holes: [ring] }
    const [cut] = exportPieces({ pattern: withHole })
    const plain = byId.get('front')!
    expect(cut!.holes).toHaveLength(1)
    expectBounds(boundsOf([cut!.holes[0]!.cutLine]), { minX: -40, minY: 310, maxX: 40, maxY: 390 })
    expect(plain.areaMm2 - cut!.areaMm2).toBeCloseTo(100 * 100, 3)
  })
})
