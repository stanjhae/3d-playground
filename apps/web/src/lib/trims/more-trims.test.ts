import { describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { garmentTrimRows } from '../export/tech-pack-spec'
import { compareVersions } from '../version-history'
import {
  ALL_EDGES,
  type GarmentTrims,
  METAL_FINISHES,
  type PanelScale,
  TRIM_LIMITS,
  buttonSizeLimits,
  describeGarmentTrim,
  editTrims,
  mapTrimPanels,
  newTrimId,
  placeTrimEdit,
  placedName,
  resizeTrimFromCorner,
  trimKindOf,
  trimName,
} from './garment-trims'
import { patchOutline } from './patch-shape'
import { splitInTwo } from './patch-art'

/**
 * More trims (client feedback, 15 Dec: "next in line"): sewn-on patches
 * (rectangle, circle, shield; words or a graphic), rivets and snaps in a
 * metal finish, and ribbed cuffs and hem band. Stored in the document's
 * trims block beside the pockets, buttons and collar, so they save,
 * publish and undo as those do.
 */

const scale: PanelScale = { mmX: 500, mmY: 700 }

const add = (trims: GarmentTrims | undefined, kind: 'patch' | 'rivet' | 'snap', x = 0.5, y = 0.6) => {
  const id = newTrimId({ trims, kind })
  const result = editTrims({ trims, edit: placeTrimEdit({ kind, id, panel: 'front', x, y, scale, garmentId: 'tee' }) })
  if (!result.ok) throw new Error(result.reason)
  return { trims: result.trims!, id }
}

const valid = (trims: unknown) => {
  const result = validateCanonicalDocument({ value: { ...structuredClone(GOLDEN_DOCUMENT), trims } })
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}`)
}

describe('a patch', () => {
  test('is added sewn all round in its own cloth with thread to show on it, and is named and counted apart from pockets', () => {
    const { trims, id } = add(undefined, 'patch')
    const patch = trims.pockets![0]!
    expect(patch).toMatchObject({ style: 'patch', sewn: [...ALL_EDGES], color: '#6e2028', ink: '#efe8d8', w: 80, h: 80 })
    expect(trimName({ trims, id })).toBe('Patch 1')
    expect(trimKindOf({ trims, id })).toBe('patch')
    expect(placedName({ kind: 'patch' })).toBe('Patch')
    // A pocket beside it is still "Pocket 1".
    const pocket = editTrims({ trims, edit: placeTrimEdit({ kind: 'pocket', id: 'pocket-1', panel: 'front', x: 0.3, y: 0.4, scale, garmentId: 'tee' }) })
    expect(pocket.ok && trimName({ trims: pocket.trims, id: 'pocket-1' })).toBe('Pocket 1')
    expect(valid(trims)).toEqual([])
  })

  test('takes a circle (as tall as wide) or a shield, and back to a rectangle', () => {
    const { trims, id } = add(undefined, 'patch')
    const wide = editTrims({ trims, edit: { type: 'pocket', id, patch: { w: 100, h: 60 }, scale } })
    expect(wide.ok).toBe(true)
    if (!wide.ok) return
    const round = editTrims({ trims: wide.trims, edit: { type: 'pocket', id, patch: { shape: 'circle' }, scale } })
    expect(round.ok && round.trims!.pockets![0]).toMatchObject({ shape: 'circle', w: 100, h: 100 })
    expect(round.ok && round.trims!.pockets![0]!.r).toBeUndefined()
    if (!round.ok) return
    // A round patch resized stays round, even from a free corner.
    const grown = resizeTrimFromCorner({ entry: round.trims!.pockets![0]!, corner: 2, ratio: 1.2, ratioY: 0.7, scale })
    const after = editTrims({ trims: round.trims, edit: grown })
    expect(after.ok && after.trims!.pockets![0]).toMatchObject({ w: 120, h: 120 })
    const shield = editTrims({ trims: round.trims, edit: { type: 'pocket', id, patch: { shape: 'shield', h: 120 }, scale } })
    expect(shield.ok && shield.trims!.pockets![0]).toMatchObject({ shape: 'shield', w: 100, h: 120 })
    if (!shield.ok) return
    const back = editTrims({ trims: shield.trims, edit: { type: 'pocket', id, patch: { shape: 'rect' }, scale } })
    expect(back.ok && 'shape' in back.trims!.pockets![0]!).toBe(false)
    expect(valid(round.trims)).toEqual([])
    expect(valid(shield.trims)).toEqual([])
  })

  test('carries words or a graphic, not both; the other is taken off', () => {
    const { trims, id } = add(undefined, 'patch')
    const words = editTrims({ trims, edit: { type: 'pocket', id, patch: { text: 'FLV CLUB' }, scale } })
    expect(words.ok && words.trims!.pockets![0]!.text).toBe('FLV CLUB')
    if (!words.ok) return
    expect(describeGarmentTrim({ trims: words.trims, id, panelLabel: () => 'the front' })).toBe('Patch 1 on the front, rectangle, 8.0 by 8.0 cm, stitched all round, with “FLV CLUB”')
    const graphic = editTrims({ trims: words.trims, edit: { type: 'pocket', id, patch: { graphic: 'star-five', ink: '#c99a2e' }, scale } })
    expect(graphic.ok && graphic.trims!.pockets![0]).toMatchObject({ graphic: 'star-five', ink: '#c99a2e' })
    expect(graphic.ok && 'text' in graphic.trims!.pockets![0]!).toBe(false)
    expect(valid(graphic.ok ? graphic.trims : null)).toEqual([])
    // Too long, blank, or a graphic the library hasn't got: refused, with the reason.
    expect(editTrims({ trims, edit: { type: 'pocket', id, patch: { text: 'x'.repeat(TRIM_LIMITS.patchText + 1) }, scale } }).ok).toBe(false)
    expect(editTrims({ trims, edit: { type: 'pocket', id, patch: { text: '   ' }, scale } }).ok).toBe(false)
    expect(editTrims({ trims, edit: { type: 'pocket', id, patch: { graphic: 'no-such-graphic' }, scale } }).ok).toBe(false)
  })

  test('a pocket or label takes no shape, words or graphic, and a patch no flap, pleat or open edge', () => {
    const pocket = editTrims({ trims: undefined, edit: placeTrimEdit({ kind: 'pocket', id: 'pocket-1', panel: 'front', x: 0.3, y: 0.4, scale, garmentId: 'tee' }) })
    expect(pocket.ok).toBe(true)
    if (!pocket.ok) return
    expect(editTrims({ trims: pocket.trims, edit: { type: 'pocket', id: 'pocket-1', patch: { shape: 'circle' }, scale } }).ok).toBe(false)
    expect(editTrims({ trims: pocket.trims, edit: { type: 'pocket', id: 'pocket-1', patch: { text: 'HI' }, scale } }).ok).toBe(false)
    const { trims, id } = add(undefined, 'patch')
    expect(editTrims({ trims, edit: { type: 'pocket', id, patch: { pleat: true }, scale } })).toMatchObject({ ok: false, reason: 'A patch has no pleat.' })
    expect(editTrims({ trims, edit: { type: 'pocket', id, patch: { sewn: ['left', 'bottom', 'right'] }, scale } })).toMatchObject({ ok: false, reason: 'A patch is sewn on all round.' })
  })

  test('sizes clamp to a patch’s range', () => {
    const { trims, id } = add(undefined, 'patch')
    const huge = editTrims({ trims, edit: { type: 'pocket', id, patch: { w: 900, h: 5 }, scale } })
    expect(huge.ok && huge.trims!.pockets![0]).toMatchObject({ w: TRIM_LIMITS.patchMm.max, h: TRIM_LIMITS.patchMm.min })
  })

  test('the validator refuses what a patch can’t be, with a path', () => {
    const { trims } = add(undefined, 'patch')
    const patch = trims.pockets![0]!
    const { r: _r, ...square } = patch
    expect(valid({ pockets: [{ ...square, shape: 'star' }] })).toEqual(['$.trims.pockets[0].shape'])
    expect(valid({ pockets: [{ ...square, shape: 'circle', w: 80, h: 60 }] })).toEqual(['$.trims.pockets[0].h'])
    // A circle or shield has no corners to round.
    expect(valid({ pockets: [{ ...patch, shape: 'shield' }] })).toEqual(['$.trims.pockets[0].r'])
    expect(valid({ pockets: [{ ...patch, text: 'A', graphic: 'heart' }] })).toEqual(['$.trims.pockets[0].graphic'])
    expect(valid({ pockets: [{ ...patch, graphic: 'no-such-graphic' }] })).toEqual(['$.trims.pockets[0].graphic'])
    expect(valid({ pockets: [{ ...patch, ink: 'gold' }] })).toEqual(['$.trims.pockets[0].ink'])
    expect(valid({ pockets: [{ ...patch, w: 200 }] })).toEqual(['$.trims.pockets[0].w'])
    // Not a patch, so its ink is refused too.
    expect(valid({ pockets: [{ ...patch, style: 'sticker' }] })).toContain('$.trims.pockets[0].style')
    // Words on a pocket, not a patch.
    const { style: _style, ink: _ink, ...pocket } = patch
    expect(valid({ pockets: [{ ...pocket, sewn: ['right', 'bottom', 'left'], text: 'HI' }] })).toEqual(['$.trims.pockets[0].text'])
  })

  test('its outline: a circle the width across, a shield coming to a point at the bottom, a rectangle in its box', () => {
    const circle = patchOutline({ shape: 'circle', w: 80, h: 80 })
    for (const [x, y] of circle) expect(Math.hypot(x, y)).toBeCloseTo(40, 6)
    const shield = patchOutline({ shape: 'shield', w: 70, h: 90 })
    expect(Math.min(...shield.map(([, y]) => y))).toBeCloseTo(-45, 6)
    expect(Math.max(...shield.map(([, y]) => y))).toBeCloseTo(45, 6)
    const tip = shield.find(([, y]) => y === Math.min(...shield.map(([, v]) => v)))!
    expect(tip[0]).toBeCloseTo(0, 6)
    expect(Math.max(...shield.map(([x]) => Math.abs(x)))).toBeCloseTo(35, 6)
    const rect = patchOutline({ shape: 'rect', w: 60, h: 40, r: 6 })
    for (const [x, y] of rect) {
      expect(Math.abs(x)).toBeLessThanOrEqual(30 + 1e-9)
      expect(Math.abs(y)).toBeLessThanOrEqual(20 + 1e-9)
    }
  })

  test('words split into two even lines on a squarish patch', () => {
    expect(splitInTwo('FASHION LEADER VOTE')).toEqual(['FASHION', 'LEADER VOTE'])
    expect(splitInTwo('FLV')).toEqual(['FLV'])
  })
})

describe('rivets and snaps', () => {
  test('are buttons of their own kind: nickel by default, named and counted apart', () => {
    let trims: GarmentTrims | undefined
    ;({ trims } = add(trims, 'rivet'))
    ;({ trims } = add(trims, 'snap', 0.5, 0.5))
    const button = editTrims({ trims, edit: placeTrimEdit({ kind: 'button', id: 'button-1', panel: 'front', x: 0.5, y: 0.4, scale, garmentId: 'tee' }) })
    expect(button.ok).toBe(true)
    if (!button.ok) return
    trims = button.trims!
    expect(trims.buttons!.map((entry) => [entry.style ?? 'button', entry.size, entry.color])).toEqual([
      ['rivet', 9, '#c4c6c9'],
      ['snap', 14, '#c4c6c9'],
      ['button', 20, '#2b2622'],
    ])
    expect(trimName({ trims, id: 'rivet-1' })).toBe('Rivet 1')
    expect(trimName({ trims, id: 'snap-1' })).toBe('Snap 1')
    expect(trimName({ trims, id: 'button-1' })).toBe('Button 1')
    expect(trimKindOf({ trims, id: 'snap-1' })).toBe('snap')
    expect(describeGarmentTrim({ trims, id: 'rivet-1', panelLabel: () => 'the front' })).toBe('Rivet 1 on the front, 0.9 cm across, nickel')
    expect(valid(trims)).toEqual([])
  })

  test('each keeps to its own size range, by the panel’s field, a key or a 3D corner', () => {
    const { trims } = add(undefined, 'rivet')
    expect(buttonSizeLimits({ style: 'rivet' })).toEqual(TRIM_LIMITS.rivetMm)
    expect(buttonSizeLimits({ style: 'snap' })).toEqual(TRIM_LIMITS.snapMm)
    const big = editTrims({ trims, edit: { type: 'button', id: 'rivet-1', patch: { size: 40 }, scale } })
    expect(big.ok && big.trims!.buttons![0]!.size).toBe(TRIM_LIMITS.rivetMm.max)
    const corner = resizeTrimFromCorner({ entry: trims.buttons![0]!, corner: 2, ratio: 0.1, scale })
    expect(corner.type === 'button' && corner.patch.size).toBe(TRIM_LIMITS.rivetMm.min)
    // A snap 20 mm across is fine; a rivet that size isn't.
    expect(valid({ buttons: [{ ...trims.buttons![0]!, style: 'snap', size: 20 }] })).toEqual([])
    expect(valid({ buttons: [{ ...trims.buttons![0]!, size: 20 }] })).toEqual(['$.trims.buttons[0].size'])
    expect(valid({ buttons: [{ ...trims.buttons![0]!, style: 'toggle' }] })).toEqual(['$.trims.buttons[0].style'])
  })

  test('take any metal finish, and the spec sheet names it with its parts', () => {
    let { trims } = add(undefined, 'snap')
    for (const color of METAL_FINISHES) {
      const result = editTrims({ trims, edit: { type: 'button', id: 'snap-1', patch: { color }, scale } })
      expect(result.ok).toBe(true)
      if (result.ok) trims = result.trims!
    }
    const brass = editTrims({ trims, edit: { type: 'button', id: 'snap-1', patch: { color: '#b08d3c' }, scale } })
    expect(brass.ok).toBe(true)
    if (!brass.ok) return
    const rows = garmentTrimRows({ trims: brass.trims!, panelLabel: () => 'Front', scaleOf: () => scale })
    expect(rows[0]).toMatchObject({ label: 'Snap 1', swatches: ['#b08d3c'] })
    expect(rows[0]!.value).toMatch(/^14 mm brass snap, cap, socket, stud and post on Front/)
  })

  test('duplicate and mirror keep the kind', () => {
    const { trims } = add(undefined, 'rivet', 0.3, 0.5)
    const mirrored = editTrims({ trims, edit: { type: 'mirror', id: 'rivet-1', newId: 'rivet-2', panel: null, scale } })
    expect(mirrored.ok && mirrored.trims!.buttons!.map((entry) => entry.style)).toEqual(['rivet', 'rivet'])
    expect(mirrored.ok && trimName({ trims: mirrored.trims, id: 'rivet-2' })).toBe('Rivet 2')
  })
})

describe('ribbed cuffs and hem band', () => {
  test('go on, deepen within range, take their own colour, and come off (also by Remove)', () => {
    const on = editTrims({ trims: undefined, edit: { type: 'band', band: 'cuffs', value: { height: 60 } } })
    expect(on.ok && on.trims).toEqual({ cuffs: { height: 60 } })
    if (!on.ok) return
    const both = editTrims({ trims: on.trims, edit: { type: 'band', band: 'hem', value: { height: 500, color: '#1f2a44' } } })
    expect(both.ok && both.trims).toEqual({ cuffs: { height: 60 }, hem: { height: TRIM_LIMITS.bandMm.max, color: '#1f2a44' } })
    if (!both.ok) return
    expect(trimName({ trims: both.trims, id: 'hem' })).toBe('Ribbed hem band')
    expect(describeGarmentTrim({ trims: both.trims, id: 'cuffs', panelLabel: () => '' })).toBe('Ribbed cuffs, 6.0 cm deep, in the garment’s colour')
    expect(valid(both.trims)).toEqual([])
    const removed = editTrims({ trims: both.trims, edit: { type: 'remove', id: 'cuffs' } })
    expect(removed.ok && removed.trims).toEqual({ hem: { height: TRIM_LIMITS.bandMm.max, color: '#1f2a44' } })
    const off = editTrims({ trims: on.trims, edit: { type: 'band', band: 'cuffs', value: null } })
    expect(off.ok && off.trims).toBeUndefined()
  })

  test('the validator refuses a band out of range or with a stray field', () => {
    expect(valid({ cuffs: { height: 5 } })).toEqual(['$.trims.cuffs.height'])
    expect(valid({ hem: { height: 40, color: 'navy' } })).toEqual(['$.trims.hem.color'])
    expect(valid({ hem: { height: 40, rib: '2x2' } })).toEqual(['$.trims.hem.rib'])
  })

  test('survive the render frame’s mirror, and show on the spec sheet and in version history', () => {
    const trims: GarmentTrims = { cuffs: { height: 50, color: '#b3262e' }, hem: { height: 70 } }
    expect(mapTrimPanels({ trims, panelOf: (panel) => panel, mirrored: () => true })).toEqual(trims)
    const rows = garmentTrimRows({ trims, panelLabel: () => 'Front', scaleOf: () => scale })
    expect(rows.map((row) => row.label)).toEqual(['Ribbed cuffs', 'Ribbed hem band'])
    expect(rows[0]!.value).toBe('1×1 rib, 50 mm deep, knitted on at the sleeve ends')
    const older = structuredClone(GOLDEN_DOCUMENT)
    const newer = { ...structuredClone(GOLDEN_DOCUMENT), trims }
    expect(compareVersions({ older, newer }).changes.map((change) => change.label)).toEqual(expect.arrayContaining(['Added ribbed cuffs', 'Added ribbed hem band']))
  })
})
