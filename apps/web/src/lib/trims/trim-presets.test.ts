import { describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { flapButtonAt, flapShape } from '../pattern/trims'
import {
  DEFAULT_BUTTON,
  type GarmentTrims,
  type PanelScale,
  TRIM_LIMITS,
  TRIM_PRESETS,
  type TrimPresetId,
  describeGarmentTrim,
  editTrims,
  pocketSizeLimits,
  placePocketEdit,
  placedName,
  trimName,
} from './garment-trims'

/** Ready-made trims (client feedback 6.2 / 6.3): the chest and cargo pockets, the woven label, and the bigger button. */

const scale: PanelScale = { mmX: 500, mmY: 700 }

function place(trims: GarmentTrims | undefined, id: string, preset: TrimPresetId | null, panel = 'front') {
  const result = editTrims({ trims, edit: placePocketEdit({ id, panel, x: 0.5, y: 0.5, scale, preset }) })
  expect(result.ok, `${preset}`).toBe(true)
  return result.ok ? result.trims : undefined
}

const bad = (trims: unknown) => {
  const result = validateCanonicalDocument({ value: { ...structuredClone(GOLDEN_DOCUMENT), trims } })
  return result.ok ? [] : result.issues.map((issue) => issue.path)
}

describe('presets', () => {
  test('each places as a pocket with its look, valid in a stored design', () => {
    const chest = place(undefined, 'pocket-1', 'chest-pocket')!.pockets![0]!
    expect(chest).toMatchObject({ w: 100, h: 115, r: 10, sewn: ['right', 'bottom', 'left'] })
    expect(chest.flap).toBeUndefined()

    const cargo = place(undefined, 'pocket-1', 'cargo-pocket')!.pockets![0]!
    expect(cargo).toMatchObject({ w: 170, h: 190, flap: { h: 55, button: true }, pleat: true })
    expect('r' in cargo).toBe(false)

    const label = place(undefined, 'pocket-1', 'woven-label')!.pockets![0]!
    expect(label).toMatchObject({ w: 50, h: 22, sewn: ['top', 'right', 'bottom', 'left'], color: '#1f2a44', style: 'label' })

    for (const pocket of [chest, cargo, label]) {
      expect(bad({ pockets: [pocket] }), pocket.id).toEqual([])
    }
  })

  test('a plain Add pocket is unchanged by the presets', () => {
    expect(place(undefined, 'pocket-1', null)!.pockets![0]).toMatchObject({ w: 120, h: 140, r: 15, sewn: ['right', 'bottom', 'left'] })
    expect(placedName({ kind: 'pocket', preset: null })).toBe('Pocket')
    expect(placedName({ kind: 'button' })).toBe('Button')
    expect(placedName({ kind: 'pocket', preset: 'cargo-pocket' })).toBe(TRIM_PRESETS['cargo-pocket'].label)
  })

  test('labels are counted apart from pockets and say what they are', () => {
    let trims = place(undefined, 'pocket-1', 'chest-pocket')
    trims = place(trims, 'pocket-2', 'woven-label', 'left')
    trims = place(trims, 'pocket-3', 'cargo-pocket')
    expect(trimName({ trims, id: 'pocket-1' })).toBe('Pocket 1')
    expect(trimName({ trims, id: 'pocket-2' })).toBe('Label 1')
    expect(trimName({ trims, id: 'pocket-3' })).toBe('Pocket 2')
    expect(describeGarmentTrim({ trims, id: 'pocket-2', panelLabel: () => 'Left sleeve' })).toMatch(/^Label 1 on Left sleeve, 5\.0 by 2\.2 cm/)
    expect(describeGarmentTrim({ trims, id: 'pocket-3', panelLabel: () => 'Front' })).toMatch(/5\.5 cm flap and button and a box pleat$/)
  })
})

describe('a pocket’s look', () => {
  const base = place(undefined, 'pocket-1', 'chest-pocket')

  test('its own colour, a flap and a pleat go on and come off in one edit each', () => {
    let trims = base
    const edit = (patch: Extract<Parameters<typeof editTrims>[0]['edit'], { type: 'pocket' }>['patch']) => {
      const result = editTrims({ trims, edit: { type: 'pocket', id: 'pocket-1', patch, scale } })
      if (result.ok) trims = result.trims
      return result
    }

    edit({ color: '#5b6340', flap: { h: 40, button: true }, pleat: true })
    expect(trims!.pockets![0]).toMatchObject({ color: '#5b6340', flap: { h: 40, button: true }, pleat: true })
    expect(bad(trims)).toEqual([])
    edit({ color: null, flap: null, pleat: null })
    const pocket = trims!.pockets![0]!
    expect(['color', 'flap', 'pleat'].filter((key) => key in pocket)).toEqual([])
  })

  test('a flap needs an open top, and is no taller than the pocket', () => {
    const closed = editTrims({ trims: base, edit: { type: 'pocket', id: 'pocket-1', patch: { sewn: ['top', 'right', 'bottom'] }, scale } })
    expect(closed.ok).toBe(true)
    if (!closed.ok) return
    expect(editTrims({ trims: closed.trims, edit: { type: 'pocket', id: 'pocket-1', patch: { flap: { h: 40 } }, scale } }).ok).toBe(false)
    const tall = editTrims({ trims: base, edit: { type: 'pocket', id: 'pocket-1', patch: { flap: { h: TRIM_LIMITS.flapMm.max } }, scale } })
    expect(tall.ok && tall.trims!.pockets![0]!.flap!.h).toBeLessThanOrEqual(115)
  })

  test('the validator refuses a bad colour, flap, pleat or style, and a label not sewn all round', () => {
    const pocket = base!.pockets![0]!
    expect(bad({ pockets: [{ ...pocket, color: 'navy' }] })).toEqual(['$.trims.pockets[0].color'])
    expect(bad({ pockets: [{ ...pocket, flap: { h: 5 } }] })).toEqual(['$.trims.pockets[0].flap.h'])
    expect(bad({ pockets: [{ ...pocket, pleat: false }] })).toEqual(['$.trims.pockets[0].pleat'])
    // (A patch is a style now, 15 Dec: an unknown one is still refused.)
    expect(bad({ pockets: [{ ...pocket, style: 'sticker' }] })).toEqual(['$.trims.pockets[0].style'])
    const label = place(undefined, 'pocket-1', 'woven-label')!.pockets![0]!
    expect(bad({ pockets: [{ ...label, sewn: ['right', 'bottom', 'left'] }] })).toEqual(['$.trims.pockets[0].sewn'])
    // A label is small: its own range, which a pocket's doesn't allow.
    expect(pocketSizeLimits(label)).toEqual(TRIM_LIMITS.labelMm)
    expect(bad({ pockets: [{ ...label, w: 15, h: 15 }] })).toEqual([])
    expect(bad({ pockets: [{ ...pocket, w: 15, h: 15 }] }).length).toBeGreaterThan(0)
  })
})

describe('a cargo flap in the pattern frame', () => {
  test('sits just over the mouth, a little wider than the pocket, its button near its bottom edge', () => {
    const cargo = { id: 'p', piece: 'front', x: 0, y: 0, w: 170, h: 190, sewn: ['right', 'bottom', 'left'] as const, flap: { h: 55, button: true as const } }
    const flap = flapShape({ ...cargo, sewn: [...cargo.sewn] })!
    expect(flap.w).toBeGreaterThan(170)
    expect(flap.h).toBe(55)
    // Its top is above the pocket's mouth; it covers the mouth.
    expect(flap.y + flap.h / 2).toBeGreaterThan(95)
    expect(flap.y - flap.h / 2).toBeLessThan(95)
    const button = flapButtonAt({ ...cargo, sewn: [...cargo.sewn] })!
    expect(button[0]).toBe(0)
    expect(button[1]).toBeGreaterThan(flap.y - flap.h / 2)
    expect(button[1]).toBeLessThan(flap.y)
    expect(flapShape({ ...cargo, sewn: [...cargo.sewn], flap: undefined })).toBeNull()
  })
})

describe('buttons', () => {
  test('are bigger by default and go bigger', () => {
    expect(DEFAULT_BUTTON.size).toBe(20)
    expect(TRIM_LIMITS.buttonMm).toEqual({ min: 8, max: 50 })
  })
})
