import { describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { garmentTrimRows } from '../export/tech-pack-spec'
import { patternTemplateFor } from '../pattern/templates'
import {
  type GarmentFitting,
  type GarmentTrims,
  type PanelScale,
  TRIM_LIMITS,
  beltLoopOffsets,
  describeGarmentTrim,
  editTrims,
  fittingDefaults,
  fittingOffered,
  fittingSpot,
  hasTrims,
  mapTrimPanels,
  newTrimId,
  placeTrimEdit,
  resizeTrimFromCorner,
  scaleFitting,
  topOfCloth,
  trimBox,
  trimCornerPoints,
  trimKindOf,
  trimName,
} from './garment-trims'
import { patternWithGarmentTrims } from './trims-pattern'

/** Drawstrings, zips and belt loops (client feedback, 12 Dec): their defaults, edits, sizes and stored shape. */

const scale: PanelScale = { mmX: 500, mmY: 700 }

function add(trims: GarmentTrims | undefined, kind: GarmentFitting['kind'], garmentId: string, at = { x: 0.5, y: 0.5 }) {
  const id = newTrimId({ trims, kind })
  const result = editTrims({ trims, edit: placeTrimEdit({ kind, id, panel: 'front', ...at, scale, garmentId }) })
  expect(result.ok, kind).toBe(true)
  return { trims: result.ok ? result.trims : undefined, id }
}

const issues = (trims: unknown) => {
  const result = validateCanonicalDocument({ value: { ...structuredClone(GOLDEN_DOCUMENT), trims } })
  return result.ok ? [] : result.issues.map((issue) => issue.path)
}

const fitting = (trims: GarmentTrims | undefined, id: string) => trims!.fittings!.find((entry) => entry.id === id)!

describe('which garments take which', () => {
  test('a drawstring on a hoodie or trousers, belt loops on trousers, a zip on anything', () => {
    expect(fittingOffered({ kind: 'drawstring', garmentId: 'hoodie' })).toBe(true)
    expect(fittingOffered({ kind: 'drawstring', garmentId: 'trousers' })).toBe(true)
    expect(fittingOffered({ kind: 'drawstring', garmentId: 'tee' })).toBe(false)
    expect(fittingOffered({ kind: 'belt-loops', garmentId: 'trousers' })).toBe(true)
    expect(fittingOffered({ kind: 'belt-loops', garmentId: 'hoodie' })).toBe(false)
    expect(fittingOffered({ kind: 'belt-loops', garmentId: 'dress' })).toBe(false)
    // The shorts suit's waist is under its jacket.
    expect(fittingOffered({ kind: 'belt-loops', garmentId: 'suit' })).toBe(false)

    for (const garmentId of ['tee', 'hoodie', 'trousers', 'dress', 'coat']) {
      expect(fittingOffered({ kind: 'zip', garmentId }), garmentId).toBe(true)
    }
  })

  test('a hoodie’s zip runs down its front; a tee’s is a pocket zip across', () => {
    expect(fittingDefaults({ kind: 'zip', garmentId: 'hoodie' }).across).toBeUndefined()
    expect(fittingDefaults({ kind: 'zip', garmentId: 'tee' })).toMatchObject({ w: 160, across: true })
    expect(fittingDefaults({ kind: 'drawstring', garmentId: 'hoodie' }).w).toBeGreaterThan(fittingDefaults({ kind: 'drawstring', garmentId: 'trousers' }).w)
  })
})

describe('adding each, stored as a design keeps it', () => {
  test('each kind adds with its look and is valid in a stored design', () => {
    let trims: GarmentTrims | undefined
    const ids: string[] = []

    for (const kind of ['drawstring', 'zip', 'belt-loops'] as const) {
      const added = add(trims, kind, 'trousers')
      trims = added.trims
      ids.push(added.id)
    }

    expect(ids).toEqual(['drawstring-1', 'zip-1', 'belt-loops-1'])
    expect(fitting(trims, 'drawstring-1')).toMatchObject({ kind: 'drawstring', w: 40, h: 200, color: '#f4f1ea' })
    expect(fitting(trims, 'zip-1')).toMatchObject({ kind: 'zip', w: 160, across: true })
    expect(fitting(trims, 'zip-1').h).toBeUndefined()
    expect(fitting(trims, 'belt-loops-1')).toMatchObject({ kind: 'belt-loops', w: 300, h: 50, count: 4 })
    expect(hasTrims(trims)).toBe(true)
    expect(issues(trims)).toEqual([])
    // A stored design without fittings reads as it did.
    expect(issues({ buttons: [{ id: 'button-1', panel: 'front', x: 0.5, y: 0.5, size: 20, color: '#2b2622' }] })).toEqual([])
  })

  test('the validator refuses what no edit makes', () => {
    const base = { id: 'zip-1', kind: 'zip', panel: 'front', x: 0.5, y: 0.5, w: 200 }
    expect(issues({ fittings: [{ ...base, h: 50 }] })).toContain('$.trims.fittings[0].h')
    expect(issues({ fittings: [{ ...base, kind: 'toggle' }] })).toContain('$.trims.fittings[0].kind')
    expect(issues({ fittings: [{ ...base, w: 2000 }] })).toContain('$.trims.fittings[0].w')
    expect(issues({ fittings: [{ ...base, teeth: 'gold' }] })).toContain('$.trims.fittings[0].teeth')
    expect(issues({ fittings: [{ id: 'drawstring-1', kind: 'drawstring', panel: 'front', x: 0.5, y: 0.8, w: 60, h: 200 }] })).toContain('$.trims.fittings[0].color')
    expect(issues({ fittings: [{ id: 'belt-loops-1', kind: 'belt-loops', panel: 'front', x: 0.5, y: 0.9, w: 300, h: 50, count: 12 }] })).toContain('$.trims.fittings[0].count')
    expect(issues({ fittings: [{ ...base, panel: 'nowhere' }] })).toContain('$.trims.fittings[0].panel')
    expect(issues({ fittings: [] })).toContain('$.trims.fittings')
  })

  test('past the cap, another is refused with the reason', () => {
    let trims: GarmentTrims | undefined

    for (let n = 0; n < TRIM_LIMITS.fittings; n += 1) {
      trims = add(trims, 'zip', 'tee').trims
    }

    const result = editTrims({ trims, edit: placeTrimEdit({ kind: 'zip', id: 'zip-99', panel: 'front', x: 0.5, y: 0.5, scale, garmentId: 'tee' }) })
    expect(result.ok).toBe(false)
  })
})

describe('names and words', () => {
  test('counted by kind, and described with their sizes', () => {
    let { trims } = add(undefined, 'zip', 'hoodie')
    trims = add(trims, 'drawstring', 'hoodie').trims
    trims = add(trims, 'zip', 'hoodie').trims
    trims = add(trims, 'belt-loops', 'trousers').trims
    expect(trimName({ trims, id: 'zip-2' })).toBe('Zip 2')
    expect(trimName({ trims, id: 'drawstring-1' })).toBe('Drawstring 1')
    expect(trimName({ trims, id: 'belt-loops-1' })).toBe('Belt loops 1')
    expect(trimKindOf({ trims, id: 'belt-loops-1' })).toBe('belt-loops')
    const label = (id: string) => describeGarmentTrim({ trims, id, panelLabel: () => 'Front' })
    expect(label('drawstring-1')).toBe('Drawstring 1 on Front, metal eyelets 8.0 cm apart, cords hanging 24.0 cm')
    expect(label('zip-1')).toBe('Zip 1 on Front, 42.0 cm long, running down, metal teeth')
    expect(label('belt-loops-1')).toBe('Belt loops 1 on Front, 4 loops across 30.0 cm, 5.0 cm high, in the garment’s cloth')
  })
})

describe('moving and resizing', () => {
  test('a drawstring’s box hangs below its eyelets, and it stays on the panel', () => {
    const { trims } = add(undefined, 'drawstring', 'hoodie', { x: 0.5, y: 0.8 })
    const drawstring = fitting(trims, 'drawstring-1')
    const box = trimBox({ entry: drawstring, scale })
    expect(box.top - drawstring.y).toBeCloseTo(6 / scale.mmY, 6)
    expect(drawstring.y - box.bottom).toBeCloseTo(240 / scale.mmY, 6)
    // Dragged off the bottom: the cords stay on the panel.
    const moved = editTrims({ trims, edit: { type: 'move', id: 'drawstring-1', x: 0.5, y: 0.05, scale } })
    expect(moved.ok && fitting(moved.trims, 'drawstring-1').y).toBeCloseTo(240 / scale.mmY, 3)
  })

  test('a corner drag scales it about the opposite corner, kept in range; a zip by its length alone', () => {
    const { trims } = add(undefined, 'drawstring', 'hoodie', { x: 0.5, y: 0.8 })
    const before = fitting(trims, 'drawstring-1')
    // The bottom-right corner, half again: the top-left corner holds.
    const edit = resizeTrimFromCorner({ entry: before, corner: 2, ratio: 1.5, scale })
    const result = editTrims({ trims, edit })
    expect(result.ok).toBe(true)
    const after = fitting(result.ok ? result.trims : undefined, 'drawstring-1')
    expect(after.w).toBe(120)
    expect(after.h).toBe(360)
    const [beforeTopLeft] = trimCornerPoints({ entry: before, scale })
    const [afterTopLeft] = trimCornerPoints({ entry: after, scale })
    expect(afterTopLeft.x).toBeCloseTo(beforeTopLeft.x, 3)
    expect(afterTopLeft.y).toBeCloseTo(beforeTopLeft.y, 3)
    // Far past the range: stopped where the first size runs out (the cords at 400 mm).
    const huge = editTrims({ trims, edit: resizeTrimFromCorner({ entry: before, corner: 2, ratio: 9, scale }) })
    expect(huge.ok && fitting(huge.trims, 'drawstring-1').h).toBe(400)

    const zipped = add(undefined, 'zip', 'hoodie', { x: 0.5, y: 0.5 })
    const zip = fitting(zipped.trims, 'zip-1')
    const longer = scaleFitting({ fitting: zip, ratio: 1.1, scale })
    expect(longer).toEqual({ type: 'fitting', id: 'zip-1', patch: { w: 462 }, scale })
  })

  test('Smaller and Larger change size about its place; belt loops take a count', () => {
    const { trims } = add(undefined, 'belt-loops', 'trousers', { x: 0.5, y: 0.9 })
    const loops = fitting(trims, 'belt-loops-1')
    const smaller = editTrims({ trims, edit: scaleFitting({ fitting: loops, ratio: 1 / 1.1, scale }) })
    expect(smaller.ok && fitting(smaller.trims, 'belt-loops-1')).toMatchObject({ w: 273, h: 45, x: loops.x, y: loops.y })
    const more = editTrims({ trims, edit: { type: 'fitting', id: 'belt-loops-1', patch: { count: 6 }, scale } })
    expect(more.ok && fitting(more.trims, 'belt-loops-1').count).toBe(6)
    const many = editTrims({ trims, edit: { type: 'fitting', id: 'belt-loops-1', patch: { count: 40 }, scale } })
    expect(many.ok && fitting(many.trims, 'belt-loops-1').count).toBe(TRIM_LIMITS.loopCount.max)
    // A count is a belt loop's alone.
    const zip = add(trims, 'zip', 'tee')
    expect(editTrims({ trims: zip.trims, edit: { type: 'fitting', id: 'zip-1', patch: { count: 3 }, scale } }).ok).toBe(false)
    // Evenly spaced across the span, first to last.
    expect(beltLoopOffsets({ w: 300, count: 4 })).toEqual([-150, -50, 50, 150])
  })

  test('a zip turns across and back, and its teeth can match its tape; a drawstring keeps its cord colour', () => {
    const { trims } = add(undefined, 'zip', 'hoodie')
    const across = editTrims({ trims, edit: { type: 'fitting', id: 'zip-1', patch: { across: true, teeth: 'match', color: '#1f2a44' }, scale } })
    expect(across.ok && fitting(across.trims, 'zip-1')).toMatchObject({ across: true, teeth: 'match', color: '#1f2a44' })
    const down = editTrims({ trims: across.ok ? across.trims : undefined, edit: { type: 'fitting', id: 'zip-1', patch: { across: null, teeth: null, color: null }, scale } })
    const zip = fitting(down.ok ? down.trims : undefined, 'zip-1')
    expect(zip.across).toBeUndefined()
    expect(zip.teeth).toBeUndefined()
    expect(zip.color).toBeUndefined()

    const drawn = add(undefined, 'drawstring', 'hoodie')
    expect(editTrims({ trims: drawn.trims, edit: { type: 'fitting', id: 'drawstring-1', patch: { color: null }, scale } }).ok).toBe(false)
    expect(editTrims({ trims: drawn.trims, edit: { type: 'fitting', id: 'drawstring-1', patch: { across: true }, scale } }).ok).toBe(false)
  })

  test('duplicated, mirrored, removed; mirrored between frames with its place', () => {
    const { trims } = add(undefined, 'zip', 'tee', { x: 0.3, y: 0.5 })
    const copy = editTrims({ trims, edit: { type: 'duplicate', id: 'zip-1', newId: 'zip-2', dx: 0.05, dy: -0.05, scale } })
    expect(copy.ok && copy.trims!.fittings!.map((entry) => entry.id)).toEqual(['zip-1', 'zip-2'])
    const mirrored = editTrims({ trims, edit: { type: 'mirror', id: 'zip-1', newId: 'zip-2', panel: null, scale } })
    expect(mirrored.ok && fitting(mirrored.trims, 'zip-2').x).toBeCloseTo(0.7, 4)
    const removed = editTrims({ trims, edit: { type: 'remove', id: 'zip-1' } })
    expect(removed.ok && removed.trims).toBeUndefined()
    const flipped = mapTrimPanels({ trims: trims!, panelOf: (panel) => (panel === 'front' ? 'body-front' : panel), mirrored: () => true })
    expect(flipped.fittings![0]).toMatchObject({ panel: 'body-front', x: 0.7 })
  })
})

describe('where a drawstring or belt loops go', () => {
  // Cloth on the panel below 0.9 up, between 0.1 and 0.9 across: the top of the cloth is the waist.
  const onCloth = (_panel: string, x: number, y: number) => y <= 0.9 && x >= 0.1 && x <= 0.9

  test('the top of the cloth down the centre line', () => {
    expect(topOfCloth({ onCloth, panel: 'front', x: 0.5 })).toBeCloseTo(0.9, 2)
    expect(topOfCloth({ onCloth, panel: 'front', x: 0.02 })).toBeNull()
  })

  test('centred just under it, whatever the tap; a zip goes where it was put', () => {
    const drawstring = fittingSpot({ kind: 'drawstring', garmentId: 'trousers', panel: 'front', centreX: 0.48, scale, onCloth })!
    expect(drawstring.x).toBe(0.48)
    expect(drawstring.y).toBeCloseTo(0.9 - 22 / scale.mmY, 2)
    const loops = fittingSpot({ kind: 'belt-loops', garmentId: 'trousers', panel: 'front', centreX: 0.5, scale, onCloth })!
    expect(loops.y).toBeCloseTo(0.9 - 33 / scale.mmY, 2)
    expect(fittingSpot({ kind: 'zip', garmentId: 'trousers', panel: 'front', centreX: 0.5, scale, onCloth })).toBeNull()
    expect(fittingSpot({ kind: 'drawstring', garmentId: 'trousers', panel: 'front', centreX: 0.5, scale, onCloth: () => false })).toBeNull()
  })
})

describe('in the downloads', () => {
  const trims: GarmentTrims = {
    fittings: [
      { id: 'drawstring-1', kind: 'drawstring', panel: 'front', x: 0.5, y: 0.85, w: 60, h: 200, color: '#1d1b19' },
      { id: 'zip-1', kind: 'zip', panel: 'front', x: 0.3, y: 0.5, w: 160, across: true, color: '#1f2a44' },
      { id: 'belt-loops-1', kind: 'belt-loops', panel: 'front', x: 0.5, y: 0.92, w: 300, h: 50, count: 4 },
    ],
  }

  test('the spec sheet lists each with its sizes and colour', () => {
    const rows = garmentTrimRows({ trims, panelLabel: () => 'Front', scaleOf: () => scale })
    expect(rows.map((row) => row.label)).toEqual(['Drawstring 1', 'Zip 1', 'Belt loops 1'])
    expect(rows[0]!.value).toMatch(/^Drawstring through two metal eyelets 12 mm across, 60 mm apart, cords hanging 200 mm, metal tips on Front/)
    expect(rows[0]!.swatches).toEqual(['#1d1b19'])
    expect(rows[1]!.value).toMatch(/^Metal zip, 160 mm stop to stop, running across/)
    expect(rows[2]!.value).toMatch(/^4 belt loops 12 mm wide × 50 mm, evenly spaced over 300 mm, bar-tacked on Front/)
    expect(rows[2]!.swatches).toBeUndefined()
  })

  test('the pattern download marks a drawstring’s two eyelets', () => {
    const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
    const pattern = patternWithGarmentTrims({ template, pattern: template.pattern, trims })
    expect(pattern.trims?.buttons?.map((mark) => mark.id)).toEqual(['drawstring-1-eyelet-1', 'drawstring-1-eyelet-2'])
    const [left, right] = pattern.trims!.buttons!
    expect(right!.x - left!.x).toBeCloseTo(60, 0)
  })
})
