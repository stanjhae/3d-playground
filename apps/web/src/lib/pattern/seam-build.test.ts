import { describe, expect, test } from 'vitest'

import { bodyColliders } from '../cloth/colliders'
import { simulateCloth } from '../cloth/solver'
import { BODY_LANDMARKS } from '../cloth/colliders'
import { clothFromPattern, shareSamples } from './build-cloth'
import { nudgePlacement } from './body-zones'
import { addPenPiece } from './freehand'
import { checkPattern, type CanonicalPattern, type PatternPiece } from './pattern-document'
import { fixtureTeePattern } from './pattern-fixtures'
import { type EdgePick, buildSeam, measureSeam, orderChain, removeSeam, setSeamEase, sidesFromPicks, suggestedEase } from './seam-build'
import { validateGeometry } from './validate-geometry'

/** Front hem, as the editor names edges: the one after outline point 0 (hemL → hemR). */
const FRONT_HEM: EdgePick = { pieceId: 'front', index: 0 }
/** The two edges of each neckline, neckR → neckC → neckL. */
const FRONT_NECK: EdgePick[] = [
  { pieceId: 'front', index: 5 },
  { pieceId: 'front', index: 6 },
]
const BACK_NECK: EdgePick[] = [
  { pieceId: 'back', index: 5 },
  { pieceId: 'back', index: 6 },
]

/** The fixture tee with a 70 × 20 cm peplum drawn on the pen pad, unsewn. */
function withPeplum() {
  const added = addPenPiece({
    pattern: fixtureTeePattern(),
    points: [
      { x: 0, y: 0 },
      { x: 700, y: 0 },
      { x: 700, y: 200 },
      { x: 0, y: 200 },
    ],
  })

  if (!added.ok) {
    throw new Error(added.messages.join(' '))
  }

  return added.pattern
}

const rectangle = (w: number, h: number) => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
]
const square = (size: number) => rectangle(size, size)

/** The peplum's top edge: p3 → p4 on its counter-clockwise outline. */
const PEPLUM_TOP: EdgePick = { pieceId: 'piece1', index: 2 }

function readerIssues(pattern: CanonicalPattern) {
  const issues: string[] = []
  checkPattern({ value: pattern, path: 'p', panels: ['front', 'back', 'left', 'right'], templateId: pattern.basis.templateId, report: (path, message) => issues.push(`${path}: ${message}`) })
  return issues
}

/** Length of a run of particles, as draped, metres. */
function pathLength(positions: Float64Array, indices: readonly number[]) {
  let total = 0

  for (let k = 1; k < indices.length; k += 1) {
    const a = indices[k - 1]! * 3
    const b = indices[k]! * 3
    total += Math.hypot(positions[a]! - positions[b]!, positions[a + 1]! - positions[b + 1]!, positions[a + 2]! - positions[b + 2]!)
  }

  return total
}

/** A piece's particles on the line y = `y` of its flat frame (within 1 mm), left to right. */
function rowAt(built: ReturnType<typeof clothFromPattern>, pieceId: string, y: number) {
  const piece = built.pieceIds.indexOf(pieceId)
  const row: number[] = []

  for (let i = 0; i < built.pieceOf.length; i += 1) {
    if (built.pieceOf[i] === piece && Math.abs(built.flat[i * 2 + 1]! - y) < 1) {
      row.push(i)
    }
  }

  return row.sort((p, q) => built.flat[p * 2]! - built.flat[q * 2]!)
}

describe('picking edges', () => {
  test('edges picked side by side on one piece join into one run, whichever way they were picked', () => {
    const pattern = fixtureTeePattern()

    expect(sidesFromPicks({ pattern, picks: FRONT_NECK })).toEqual([{ piece: 'front', from: 'neckR', to: 'neckL' }])
    expect(sidesFromPicks({ pattern, picks: [...FRONT_NECK].reverse() })).toEqual([{ piece: 'front', from: 'neckR', to: 'neckL' }])
    expect(sidesFromPicks({ pattern, picks: [...FRONT_NECK, ...BACK_NECK] })).toEqual([
      { piece: 'front', from: 'neckR', to: 'neckL' },
      { piece: 'back', from: 'neckR', to: 'neckL' },
    ])
  })

  test('the editor shows both lengths and offers the difference as ease', () => {
    const pattern = withPeplum()
    const measure = measureSeam({ pattern, first: sidesFromPicks({ pattern, picks: [PEPLUM_TOP] }), second: sidesFromPicks({ pattern, picks: [FRONT_HEM] }) })

    expect(measure).toEqual({ firstMm: 700, secondMm: 520, differenceMm: 180, toleranceMm: 14 })
    expect(suggestedEase(measure)).toBe(180)
    expect(suggestedEase({ ...measure, differenceMm: 10 })).toBe(0)
  })

  test('a chain’s stitches are shared out by length, at least one per part', () => {
    expect(shareSamples([100, 300], 8)).toEqual([2, 6])
    expect(shareSamples([1, 1000], 3)).toEqual([1, 2])
    expect(shareSamples([100, 100, 100], 10).reduce((sum, count) => sum + count, 0)).toBe(10)
  })
})

describe('sewing a drawn piece on', () => {
  test('without ease a much longer edge is refused; with it the seam gathers and the pattern sews', () => {
    const pattern = withPeplum()
    const plain = buildSeam({ pattern, first: [PEPLUM_TOP], second: [FRONT_HEM] })

    expect(plain.ok).toBe(true)
    expect(plain.ok && validateGeometry({ pattern: plain.pattern }).map((issue) => issue.code)).toEqual(['seam-length'])

    const eased = buildSeam({ pattern, first: [PEPLUM_TOP], second: [FRONT_HEM], easeMm: 180 })

    expect(eased.ok).toBe(true)

    if (!eased.ok) {
      return
    }

    expect(eased.pattern.seams.at(-1)).toEqual({
      id: 'seam1',
      kind: 'ease',
      ease: 180,
      a: { piece: 'piece1', from: 'p3', to: 'p4' },
      b: { piece: 'front', from: 'hemL', to: 'hemR' },
    })
    expect(validateGeometry({ pattern: eased.pattern })).toEqual([])
    expect(readerIssues(eased.pattern)).toEqual([])
    // A first seam slides the new piece so its top starts on the hem: the front's −640, less its 200 mm height.
    expect(eased.pattern.pieces.find((piece) => piece.id === 'piece1')!.place.offset).toEqual([0, -840, 120])
  })

  test('an edge already sewn, or the same edge twice, is refused; the first side must be one run', () => {
    const pattern = withPeplum()

    expect(buildSeam({ pattern, first: [PEPLUM_TOP], second: [{ pieceId: 'front', index: 1 }] })).toEqual({ ok: false, message: 'That edge is sewn already. Remove its seam first.' })
    expect(buildSeam({ pattern, first: [PEPLUM_TOP], second: [PEPLUM_TOP] })).toEqual({ ok: false, message: 'An edge can’t be sewn to itself.' })
    expect(buildSeam({ pattern, first: [PEPLUM_TOP, FRONT_HEM], second: [{ pieceId: 'piece1', index: 0 }] })).toMatchObject({ ok: false, message: 'The first side must be one run of edges on one piece.' })
  })

  test('ease can be changed or taken off, and a seam removed leaves the rest as they were', () => {
    const pattern = withPeplum()
    const eased = buildSeam({ pattern, first: [PEPLUM_TOP], second: [FRONT_HEM], easeMm: 180 })

    if (!eased.ok) {
      throw new Error(eased.message)
    }

    const less = setSeamEase({ pattern: eased.pattern, seamId: 'seam1', easeMm: 60 })
    expect(less.seams.at(-1)).toMatchObject({ kind: 'ease', ease: 60 })
    expect(validateGeometry({ pattern: less }).map((issue) => issue.code)).toEqual(['seam-length'])

    const none = setSeamEase({ pattern: eased.pattern, seamId: 'seam1', easeMm: 0 })
    expect(none.seams.at(-1)).not.toHaveProperty('ease')
    expect(none.seams.at(-1)!.kind).toBe('sew')

    expect(removeSeam({ pattern: eased.pattern, seamId: 'seam1' }).seams).toEqual(pattern.seams)
  })

  test('the reader takes a chain and an ease, and only on an ease seam', () => {
    const pattern = fixtureTeePattern()
    const seam = { id: 's', kind: 'sew' as const, a: { piece: 'front', from: 'hemL', to: 'hemR' }, b: { piece: 'back', from: 'hemL', to: 'hemR' } }

    expect(readerIssues({ ...pattern, seams: [...pattern.seams, { ...seam, ease: 20 }] })).toEqual(['p.seams[10].ease: only an ease seam gathers'])
    expect(readerIssues({ ...pattern, seams: [...pattern.seams, { ...seam, kind: 'ease', ease: 20, chain: [{ piece: 'sleeveR', from: 'cuffL', to: 'cuffR' }] }] })).toEqual([])
    expect(readerIssues({ ...pattern, seams: [...pattern.seams, { ...seam, chain: [{ piece: 'nope', from: 'a', to: 'b' }] }] })).toEqual(['p.seams[10].chain[0].piece: not a piece in this pattern'])
    expect(readerIssues({ ...pattern, seams: [...pattern.seams, { ...seam, chain: [seam.b] }] })).toEqual(['p.seams[10]: a seam joins two different edges'])
  })
})

describe('the drape honours ease', () => {
  test('the peplum gathers onto the hem; the hem keeps its length instead of stretching to meet it', () => {
    const eased = buildSeam({ pattern: withPeplum(), first: [PEPLUM_TOP], second: [FRONT_HEM], easeMm: 180 })

    if (!eased.ok) {
      throw new Error(eased.message)
    }

    const built = clothFromPattern({ pattern: eased.pattern, colliders: bodyColliders() })
    expect(built.input.slack?.length).toBeGreaterThan(20)

    const hem = rowAt(built, 'front', 0)
    const top = rowAt(built, 'piece1', 200)
    const flatHem = (built.flat[hem.at(-1)! * 2]! - built.flat[hem[0]! * 2]!) / 1000
    const withEase = simulateCloth(built.input, { maxSeconds: 8 })
    // The same cloth with every link resisting squeeze: the old behaviour.
    const withoutEase = simulateCloth({ ...built.input, slack: undefined }, { maxSeconds: 8 })
    const stretch = (positions: Float64Array) => pathLength(positions, hem) / flatHem

    expect(withEase.stitchGap).toBeLessThan(0.01)
    expect(stretch(withEase.positions)).toBeLessThan(1.06)
    expect(stretch(withEase.positions)).toBeLessThan(stretch(withoutEase.positions) - 0.03)
    // The peplum's top is gathered in to about the hem's length.
    expect(pathLength(withEase.positions, top)).toBeLessThan(0.8 * 0.7)
  }, 60_000)

  test('a plain ease seam without a stated ease drapes exactly as before (no slack links)', () => {
    const built = clothFromPattern({ pattern: fixtureTeePattern(), colliders: bodyColliders() })
    expect(built.input.slack).toBeUndefined()
  })
})

describe('one edge sewn to a chain of edges', () => {
  /** A band collar, as long as both necklines, round the neck. */
  function collared(order: 'front-first' | 'back-first') {
    const base = fixtureTeePattern()
    const necks = measureSeam({ pattern: base, first: [], second: sidesFromPicks({ pattern: base, picks: [...FRONT_NECK, ...BACK_NECK] }) })
    const half = Math.round(necks.secondMm / 2)
    const collar: PatternPiece = {
      id: 'collar',
      panel: 'front',
      label: 'Collar',
      panelOrigin: [0, 0],
      // Its foot just above the neckline's sides (shoulder + 40 mm), rolled round the neck.
      place: { anchor: 'neck', wrap: 'cylinder', offset: [0, Math.round((BODY_LANDMARKS.shoulderY - BODY_LANDMARKS.neckY) * 1000) + 40, 15], rot: 0 },
      outline: [
        { id: 'c1', x: -half, y: 0 },
        { id: 'c2', x: half, y: 0 },
        { id: 'c3', x: half, y: 45 },
        { id: 'c4', x: -half, y: 45 },
      ],
    }
    const pattern = { ...base, pieces: [...base.pieces, collar] }
    const chain = order === 'front-first' ? [...FRONT_NECK, ...BACK_NECK] : [...BACK_NECK, ...FRONT_NECK]
    const built = buildSeam({ pattern, first: [{ pieceId: 'collar', index: 0 }], second: chain })

    if (!built.ok) {
      throw new Error(built.message)
    }

    return built.pattern
  }

  test('round a neckline the chain keeps the order it was picked in (both ways close the loop alike)', () => {
    const seam = collared('front-first').seams.at(-1)!

    expect(seam.b).toEqual({ piece: 'front', from: 'neckR', to: 'neckL' })
    expect(seam.chain).toEqual([{ piece: 'back', from: 'neckR', to: 'neckL' }])
  })

  test('across two panels side by side, the chain is stored in the order that sews cleanly, however it was picked', () => {
    // Two 30 cm panels side by side on the front, and a band to sew along both their feet.
    let pattern = fixtureTeePattern()

    for (const points of [square(300), square(300), rectangle(600, 60)]) {
      const added = addPenPiece({ pattern, points })

      if (!added.ok) {
        throw new Error(added.messages.join(' '))
      }

      pattern = added.pattern
    }

    pattern = nudgePlacement({ pattern: nudgePlacement({ pattern, pieceId: 'piece1', dx: -150 }), pieceId: 'piece2', dx: 150 })
    const feet: EdgePick[] = [
      { pieceId: 'piece1', index: 0 },
      { pieceId: 'piece2', index: 0 },
    ]
    const band: EdgePick = { pieceId: 'piece3', index: 2 }
    const leftFirst = buildSeam({ pattern, first: [band], second: feet })
    const rightFirst = buildSeam({ pattern, first: [band], second: [...feet].reverse() })

    expect(leftFirst.ok && rightFirst.ok).toBe(true)

    if (!leftFirst.ok || !rightFirst.ok) {
      return
    }

    const seam = leftFirst.pattern.seams.at(-1)!
    expect(rightFirst.pattern.seams.at(-1)).toEqual(seam)
    // The band runs right to left along its top, so it meets the left panel first.
    expect(seam.b.piece).toBe('piece1')
    expect(seam.chain).toEqual([{ piece: 'piece2', from: 'p1', to: 'p2' }])
    expect(orderChain({ pattern, first: seam.a, chain: [seam.chain![0]!, seam.b] })).toEqual([seam.b, ...seam.chain!])
    expect(validateGeometry({ pattern: leftFirst.pattern })).toEqual([])
  })

  test('it sews and drapes: one stitch per sample, one more where the parts meet, the collar round the neck', () => {
    const pattern = collared('front-first')

    expect(validateGeometry({ pattern })).toEqual([])
    expect(readerIssues(pattern)).toEqual([])

    const built = clothFromPattern({ pattern, colliders: bodyColliders() })
    const plain = clothFromPattern({ pattern: fixtureTeePattern(), colliders: bodyColliders() })
    const collarSamples = rowAt(built, 'collar', 0).length
    // Every collar sample once, plus the shared one where the front's and back's parts meet.
    expect((built.input.stitches.length - plain.input.stitches.length) / 2).toBe(collarSamples + 1)

    const result = simulateCloth(built.input, { maxSeconds: 8 })
    expect(result.stitchGap).toBeLessThan(0.01)

    const collar = built.pieceIds.indexOf('collar')
    let lowest = Infinity
    let highest = -Infinity
    let widest = 0

    for (let i = 0; i < built.pieceOf.length; i += 1) {
      if (built.pieceOf[i] === collar) {
        const [x, y, z] = [result.positions[i * 3]!, result.positions[i * 3 + 1]!, result.positions[i * 3 + 2]!]
        lowest = Math.min(lowest, y)
        highest = Math.max(highest, y)
        widest = Math.max(widest, Math.hypot(x, z))
      }
    }

    // Round the neck, between the collarbone and the chin.
    expect(lowest).toBeGreaterThan(1.3)
    expect(highest).toBeLessThan(1.6)
    expect(widest).toBeLessThan(0.16)
  }, 60_000)
})
