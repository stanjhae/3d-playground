import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { hashCanonicalDocument, serializeCanonicalDocument } from '../canonical-hash'
import { prepareContent } from '../flp-api/contract'
import { signedArea } from './bezier'
import type { CanonicalPattern, PatternTrims } from './pattern-document'
import { fixtureTeePattern } from './pattern-fixtures'
import { hashPattern } from './pattern-hash'
import { patternTemplateFor } from './templates'
import {
  DEFAULT_COLLAR,
  addButton,
  addButtonSomewhere,
  addPocket,
  defaultTrimPiece,
  describeTrim,
  moveTrim,
  neckRuns,
  pocketEdgesAt,
  pocketOutline,
  pocketStitchRuns,
  removeTrim,
  resizePocket,
  setCollar,
  setPocketSewn,
  trimIssues,
  withoutTrims,
} from './trims'
import { checkEdit } from './editor-model'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests write invalid trims on purpose
type Loose = any

/**
 * The first tee pattern (pattern version 1), as a design saved on tee @7
 * before the drafted block has it: these pockets were placed on its wider
 * chest. A pocket added to the block finds its own place (`addPocket`).
 */
function tee(): CanonicalPattern {
  const first = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 6 })!.pattern
  return { ...first, basis: { ...first.basis, templateVersion: 7 } }
}

const TRIMS: PatternTrims = {
  pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
  buttons: [{ id: 'button1', piece: 'front', x: 112, y: 500, size: 15 }],
  collar: { style: 'rib', height: 20 },
}

function document(pattern: CanonicalPattern) {
  return { ...createEmptyCanonicalDocument(), pattern }
}

function issues(value: unknown) {
  const result = validateCanonicalDocument({ value })
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`)
}

describe('trims in the pattern document', () => {
  test('a pattern with trims is valid, and a save keeps them exactly', async () => {
    const pattern = { ...tee(), trims: TRIMS }
    const saved = document(pattern)
    expect(issues(saved)).toEqual([])
    expect(validateGeometry(pattern)).toEqual([])

    const reloaded = JSON.parse(serializeCanonicalDocument({ document: saved }))
    expect(issues(reloaded)).toEqual([])
    expect(reloaded.pattern.trims).toEqual(TRIMS)

    // The server takes it as content like any other.
    const prepared = await prepareContent({ value: saved })
    expect(prepared.ok).toBe(true)
  })

  test('a pattern without trims is stored and hashed exactly as before', async () => {
    // `pattern-document.test.ts` pins this hash from before trims could be read.
    expect(await hashPattern({ pattern: fixtureTeePattern() })).toBe('sha256:cf77cb4d89ab22f48f225b1d91568330fa881799c7a026f7c726bbe347bfe4c3')
    const plain = document(tee())
    expect(serializeCanonicalDocument({ document: plain })).not.toContain('trims')
    // Adding and removing a trim leaves no trace.
    const added = addPocket({ pattern: tee(), pieceId: 'front' })
    expect(added.ok).toBe(true)
    const removed = removeTrim({ pattern: added.ok ? added.pattern : tee(), id: 'pocket1' })
    expect(removed).toEqual(tee())
    expect(await hashCanonicalDocument({ document: document(removed) })).toBe(await hashCanonicalDocument({ document: plain }))
  })

  test('on the drafted tee block, an added chest pocket and its button find room clear of the deeper front armhole', () => {
    const block = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern
    const pocket = addPocket({ pattern: block, pieceId: 'front' })
    expect(pocket.ok).toBe(true)
    expect(trimIssues({ pattern: pocket.ok ? pocket.pattern : block })).toEqual([])
  })

  test('trims change the pattern hash, so the drape cache and stored meshes follow them', async () => {
    const plain = await hashPattern({ pattern: tee() })
    const trimmed = await hashPattern({ pattern: { ...tee(), trims: TRIMS } })
    const moved = await hashPattern({ pattern: moveTrim({ pattern: { ...tee(), trims: TRIMS }, id: 'pocket1', dx: 5, dy: 0 }) })
    expect(new Set([plain, trimmed, moved]).size).toBe(3)
    expect(await hashPattern({ pattern: withoutTrims({ ...tee(), trims: TRIMS }) })).toBe(plain)
  })

  test('the reader reports bad shapes, references and limits', () => {
    const bad = (trims: Loose) => issues(document({ ...tee(), trims } as Loose))
    const pocket = TRIMS.pockets![0]!

    expect(bad({})).toEqual(['$.pattern.trims: no trims; leave it out'])
    expect(bad({ pockets: [] })).toEqual(['$.pattern.trims.pockets: fewer than 1 items'])
    expect(bad({ pockets: [pocket, { ...pocket, id: 'p2' }, { ...pocket, id: 'p3' }] })).toEqual(['$.pattern.trims.pockets: more than 2 items'])
    expect(bad({ buttons: Array.from({ length: 9 }, (_, k) => ({ id: `b${k}`, piece: 'front', x: 0, y: 300 + k * 20, size: 15 })) })).toEqual([
      '$.pattern.trims.buttons: more than 8 items',
    ])
    expect(bad({ pockets: [{ ...pocket, piece: 'pocket' }] })).toEqual(['$.pattern.trims.pockets[0].piece: not a piece in this pattern'])
    expect(bad({ pockets: [{ ...pocket, sewn: ['top', 'right', 'bottom', 'left'] }] })).toEqual(['$.pattern.trims.pockets[0].sewn: more than 3 items'])
    expect(bad({ pockets: [{ ...pocket, sewn: ['left'] }] })).toEqual(['$.pattern.trims.pockets[0].sewn: fewer than 2 items'])
    expect(bad({ pockets: [{ ...pocket, sewn: ['left', 'right'] }] })).toEqual([
      '$.pattern.trims.pockets[0].sewn: expected distinct edges in the order top, right, bottom, left',
    ])
    expect(bad({ pockets: [{ ...pocket, w: 30 }] })).toEqual(['$.pattern.trims.pockets[0].w: out of range [60, 300]'])
    expect(bad({ pockets: [{ ...pocket, r: 60, w: 100 }] })).toEqual(['$.pattern.trims.pockets[0].r: more than half the pocket'])
    expect(bad({ pockets: [{ ...pocket, x: 1.5 }] })).toEqual(['$.pattern.trims.pockets[0].x: expected an integer'])
    expect(bad({ pockets: [pocket], buttons: [{ ...TRIMS.buttons![0]!, id: 'pocket1' }] })).toEqual(['$.pattern.trims.buttons[0].id: duplicate id pocket1'])
    expect(bad({ buttons: [{ ...TRIMS.buttons![0]!, size: 40 }] })).toEqual(['$.pattern.trims.buttons[0].size: out of range [10, 30]'])
    expect(bad({ collar: { style: 'mandarin', height: 20 } })).toEqual(['$.pattern.trims.collar.style: expected one of rib'])
    expect(bad({ collar: { style: 'rib', height: 80 } })).toEqual(['$.pattern.trims.collar.height: out of range [10, 40]'])
    expect(bad({ glitter: true })).toEqual(['$.pattern.trims.glitter: unknown field'])
  })
})

function validateGeometry(pattern: CanonicalPattern) {
  const check = checkEdit({ pattern })
  return check.ok ? [] : check.messages
}

describe('whether trims fit their piece', () => {
  const pocket = TRIMS.pockets![0]!
  const withPocket = (change: Partial<typeof pocket>) => ({ ...tee(), trims: { pockets: [{ ...pocket, ...change }] } })

  test('a pocket lies inside its piece and clear of its seams, cut-outs and the other pocket', () => {
    expect(trimIssues({ pattern: withPocket({}) })).toEqual([])
    expect(trimIssues({ pattern: withPocket({ x: 600 }) })).toMatchObject([{ code: 'trim-outside', trim: 'pocket1', piece: 'front' }])
    // The front's side seam runs at x = ±255 below the armhole: 10 mm from it is too close.
    expect(trimIssues({ pattern: withPocket({ x: 255 - 60 - 10, y: 200 }) })).toMatchObject([{ code: 'trim-near-edge', distanceMm: 10 }])
    expect(validateGeometry(withPocket({ x: 600 }))).toEqual(['Pocket 1 reaches past the edge of Front.'])

    const holed = withPocket({})
    holed.pieces.find((piece) => piece.id === 'front')!.holes = [
      [
        { id: 'h0', x: 112, y: 470 },
        { id: 'h1', x: 90, y: 440 },
        { id: 'h2', x: 134, y: 440 },
      ],
    ]
    expect(trimIssues({ pattern: holed })).toMatchObject([{ code: 'trim-over-hole' }])

    const two = { ...tee(), trims: { pockets: [pocket, { ...pocket, id: 'pocket2', x: pocket.x - 60 }] } }
    expect(trimIssues({ pattern: two })).toMatchObject([{ code: 'trims-overlap', trim: 'pocket2', other: 'pocket1' }])
    expect(validateGeometry(two)).toEqual(['Pocket 2 overlaps Pocket 1.'])
  })

  test('a button sits inside its piece, off a pocket’s edge and other buttons; on a pocket is fine', () => {
    const at = (x: number, y: number, more: Partial<PatternTrims> = {}) => trimIssues({ pattern: { ...tee(), trims: { ...more, buttons: [{ id: 'button1', piece: 'front', x, y, size: 15 }] } } })
    expect(at(0, 300)).toEqual([])
    expect(at(0, 2)).toMatchObject([{ code: 'trim-near-edge' }])
    expect(at(900, 300)).toMatchObject([{ code: 'trim-outside' }])
    expect(at(112, 452, { pockets: [pocket] })).toEqual([])
    expect(at(112 - 60, 452, { pockets: [pocket] })).toMatchObject([{ code: 'trims-overlap', other: 'pocket1' }])
  })

  test('a rib collar needs a free neckline: the tee has one, the hoodie’s neck is sewn to its hood', () => {
    expect(neckRuns({ pattern: tee() })).toEqual({ front: { piece: 'front', from: 'neckR', to: 'neckL' }, back: { piece: 'back', from: 'neckR', to: 'neckL' } })
    const hoodie = patternTemplateFor({ templateId: 'hoodie', templateVersion: 1 })!.pattern
    expect(neckRuns({ pattern: hoodie })).toBeNull()
    expect(validateGeometry(setCollar({ pattern: hoodie, collar: DEFAULT_COLLAR }))).toEqual(['A rib collar needs an open neckline on the front and back.'])
    expect(validateGeometry(setCollar({ pattern: tee(), collar: DEFAULT_COLLAR }))).toEqual([])
  })
})

describe('the pocket’s shape', () => {
  const pocket = TRIMS.pockets![0]!

  test('its outline runs counter-clockwise from the top-left, with rounded bottom corners', () => {
    const outline = pocketOutline(pocket)
    expect(outline[0]).toEqual([52, 519.5])
    expect(outline[outline.length - 1]).toEqual([172, 519.5])
    expect(signedArea(outline)).toBeGreaterThan(0)
    // A square-cornered pocket is a rectangle.
    expect(pocketOutline({ ...pocket, r: 0 })).toEqual([
      [52, 519.5],
      [52, 384.5],
      [172, 384.5],
      [172, 519.5],
    ])
  })

  test('the edges a point lies on, and the stitch line inside the sewn ones', () => {
    expect(pocketEdgesAt(pocket, [52, 519.5])).toEqual(['top', 'left'])
    expect(pocketEdgesAt(pocket, [112, 384.5])).toEqual(['bottom'])
    // On the bottom-left curve: both sides it turns between.
    expect(pocketEdgesAt(pocket, pocketOutline(pocket)[3]!)).toEqual(['bottom', 'left'])

    const [run] = pocketStitchRuns(pocket, 5)
    expect(pocketStitchRuns(pocket, 5)).toHaveLength(1)
    // From the top of the left side round to the top of the right: the open top isn't stitched.
    expect(run![0]).toEqual([57, 514.5])
    expect(run![run!.length - 1]).toEqual([167, 514.5])

    // A kangaroo pocket: sewn top and bottom, open at the sides.
    expect(pocketStitchRuns({ ...pocket, sewn: ['top', 'bottom'] }, 5)).toHaveLength(2)
  })
})

describe('editing trims', () => {
  test('a pocket goes on the left chest of the front first, then wherever the next fits; two at most', () => {
    expect(defaultTrimPiece({ pattern: tee() })).toBe('front')
    const first = addPocket({ pattern: tee(), pieceId: 'front' })
    expect(first).toMatchObject({ ok: true, id: 'pocket1' })
    const one = first.ok ? first.pattern : tee()
    expect(one.trims!.pockets![0]!.x).toBeGreaterThan(0)
    expect(trimIssues({ pattern: one })).toEqual([])

    const second = addPocket({ pattern: one, pieceId: 'front' })
    expect(second).toMatchObject({ ok: true, id: 'pocket2' })
    const two = second.ok ? second.pattern : one
    expect(trimIssues({ pattern: two })).toEqual([])

    expect(addPocket({ pattern: two, pieceId: 'back' })).toEqual({ ok: false, message: 'A garment can have 2 pockets at most.' })
  })

  test('buttons: placed at a point, or down the middle from the keyboard; eight at most', () => {
    let pattern = tee()

    for (let k = 0; k < 8; k += 1) {
      const added = addButtonSomewhere({ pattern, pieceId: 'front' })
      expect(added.ok, `button ${k + 1}`).toBe(true)
      pattern = added.ok ? added.pattern : pattern
    }

    expect(trimIssues({ pattern })).toEqual([])
    expect(new Set(pattern.trims!.buttons!.map((button) => button.x))).toEqual(new Set([0]))
    expect(addButton({ pattern, pieceId: 'front', x: 0, y: 100 })).toEqual({ ok: false, message: 'A garment can have 8 buttons at most.' })
    expect(addButton({ pattern: tee(), pieceId: 'front', x: 10.4, y: 300.6 })).toMatchObject({ ok: true, pattern: { trims: { buttons: [{ x: 10, y: 301, size: 15 }] } } })
  })

  test('move, resize (by a corner or the middle), sewn edges and the collar', () => {
    const pattern = { ...tee(), trims: TRIMS }
    expect(moveTrim({ pattern, id: 'button1', dx: 3, dy: -2 }).trims!.buttons![0]).toMatchObject({ x: 115, y: 498 })
    expect(moveTrim({ pattern, id: 'nope', dx: 3, dy: -2 })).toBe(pattern)

    // Dragging the bottom-right corner keeps the top-left where it is.
    const corner = resizePocket({ pattern, id: 'pocket1', w: 140, h: 155, anchor: 'top-left' }).trims!.pockets![0]!
    expect(corner).toMatchObject({ w: 140, h: 155 })
    expect(corner.x - corner.w / 2).toBe(52)
    expect(Math.abs(corner.y + corner.h / 2 - 519.5)).toBeLessThanOrEqual(0.5)
    expect(resizePocket({ pattern, id: 'pocket1', w: 10, h: 999 }).trims!.pockets![0]).toMatchObject({ x: 112, y: 452, w: 60, h: 300 })

    expect(setPocketSewn({ pattern, id: 'pocket1', sewn: ['bottom', 'top'] }).trims!.pockets![0]!.sewn).toEqual(['top', 'bottom'])
    expect(setCollar({ pattern, collar: null }).trims!.collar).toBeUndefined()
    expect(setCollar({ pattern, collar: { style: 'rib', height: 99 } }).trims!.collar).toEqual({ style: 'rib', height: 40 })
    expect(describeTrim({ pattern, id: 'pocket1' })).toBe('Pocket 1 on Front, 12.0 by 13.5 cm, sewn on the right side, bottom and left side')
    expect(describeTrim({ pattern, id: 'button1' })).toBe('Button 1 on Front, 1.5 cm across')
  })
})
