import { describe, expect, test } from 'vitest'

import { applyCanonicalCommand, createCanonicalStack, redoCanonical as redo, undoCanonical as undo } from '../canonical-commands'
import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { hashCanonicalDocument } from '../canonical-hash'
import { toRenderDocument } from '../render-projection'
import {
  type GarmentTrims,
  type PanelScale,
  TRIM_LIMITS,
  describeGarmentTrim,
  editTrims,
  mapTrimPanels,
  mirrorSewn,
  newTrimId,
  normalizeTrims,
  trimName,
} from './garment-trims'

const scale: PanelScale = { mmX: 500, mmY: 700 }

const pocketTee: GarmentTrims = {
  pockets: [{ id: 'pocket-1', panel: 'front', x: 0.3, y: 0.7, w: 120, h: 140, r: 15, sewn: ['right', 'bottom', 'left'] }],
  buttons: [{ id: 'button-1', panel: 'front', x: 0.5, y: 0.6, size: 15, color: '#2b2622' }],
  collar: { style: 'rib', height: 22 },
}

describe('the stored block', () => {
  test('a design without trims reads and hashes exactly as before', async () => {
    const before = await hashCanonicalDocument({ document: GOLDEN_DOCUMENT })
    const stack = createCanonicalStack({ document: GOLDEN_DOCUMENT })
    // Setting none, or an empty block, stores nothing.
    for (const trims of [null, {}, { pockets: [], buttons: [] }]) {
      const result = applyCanonicalCommand({ stack, command: { type: 'setTrims', trims } })
      expect(result.ok && result.changed).toBe(false)
    }
    expect(await hashCanonicalDocument({ document: stack.document })).toBe(before)
    expect('trims' in stack.document).toBe(false)
  })

  test('trims are stored, change the hash, and undo takes them away again', async () => {
    const stack = createCanonicalStack({ document: GOLDEN_DOCUMENT })
    const result = applyCanonicalCommand({ stack, command: { type: 'setTrims', trims: pocketTee } })
    expect(result.ok && result.changed).toBe(true)
    if (!result.ok) return
    expect(result.stack.document.trims).toEqual(pocketTee)
    expect(await hashCanonicalDocument({ document: result.stack.document })).not.toBe(await hashCanonicalDocument({ document: GOLDEN_DOCUMENT }))
    const undone = undo({ stack: result.stack })
    expect(undone.document.trims).toBeUndefined()
    expect(redo({ stack: undone }).document.trims).toEqual(pocketTee)
  })

  test('the validator refuses what isn’t a trim, with a path', () => {
    const bad = (trims: unknown) => {
      const result = validateCanonicalDocument({ value: { ...structuredClone(GOLDEN_DOCUMENT), trims } })
      return result.ok ? [] : result.issues.map((issue) => issue.path)
    }

    expect(bad(pocketTee)).toEqual([])
    expect(bad({})).toEqual(['$.trims'])
    expect(bad({ pockets: [{ ...pocketTee.pockets![0]!, panel: 'hood' }] })).toEqual(['$.trims.pockets[0].panel'])
    expect(bad({ pockets: [{ ...pocketTee.pockets![0]!, w: 500 }] })).toEqual(['$.trims.pockets[0].w'])
    expect(bad({ pockets: [{ ...pocketTee.pockets![0]!, sewn: ['left'] }] })).toEqual(['$.trims.pockets[0].sewn'])
    expect(bad({ pockets: [{ ...pocketTee.pockets![0]!, sewn: ['left', 'right'] }] })).toEqual(['$.trims.pockets[0].sewn'])
    expect(bad({ pockets: [{ ...pocketTee.pockets![0]!, r: 70 }] })).toEqual(['$.trims.pockets[0].r'])
    expect(bad({ buttons: [{ ...pocketTee.buttons![0]!, color: 'red' }] })).toEqual(['$.trims.buttons[0].color'])
    expect(bad({ buttons: [pocketTee.buttons![0]!, pocketTee.buttons![0]!] })).toEqual(['$.trims.buttons[1].id'])
    expect(bad({ collar: { style: 'mandarin', height: 20 } })).toEqual(['$.trims.collar.style'])
    expect(bad({ collar: { style: 'rib', height: 20, extra: true } })).toEqual(['$.trims.collar.extra'])
    const many = Array.from({ length: TRIM_LIMITS.buttons + 1 }, (_, n) => ({ ...pocketTee.buttons![0]!, id: `button-${n}` }))
    expect(bad({ buttons: many })).toEqual(['$.trims.buttons'])
  })
})

describe('render panels', () => {
  test('a template that draws a panel reversed reverses its trims there, and back again', () => {
    const trims: GarmentTrims = { pockets: [{ ...pocketTee.pockets![0]!, panel: 'back', sewn: ['top', 'right', 'bottom'] }] }
    const there = mapTrimPanels({ trims, panelOf: (panel) => panel, mirrored: (panel) => panel === 'back' })
    expect(there.pockets![0]).toMatchObject({ x: 0.7, sewn: ['top', 'bottom', 'left'] })
    expect(mapTrimPanels({ trims: there, panelOf: (panel) => panel, mirrored: (panel) => panel === 'back' })).toEqual(trims)
    expect(mirrorSewn(['right', 'bottom', 'left'])).toEqual(['right', 'bottom', 'left'])
  })

  test('the render document carries them; one without trims has no field', () => {
    const document = { ...createEmptyCanonicalDocument(), trims: pocketTee }
    expect(toRenderDocument({ document }).document.trims?.pockets).toHaveLength(1)
    expect('trims' in toRenderDocument({ document: createEmptyCanonicalDocument() }).document).toBe(false)
  })
})

describe('editTrims', () => {
  test('a new pocket takes the defaults, is kept on its panel, and is named by its place', () => {
    const result = editTrims({ trims: undefined, edit: { type: 'addPocket', id: 'pocket-1', panel: 'front', x: 0.99, y: 0.01, scale } })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const pocket = result.trims!.pockets![0]!
    expect(pocket).toMatchObject({ w: 120, h: 140, r: 15, sewn: ['right', 'bottom', 'left'] })
    // Half of 120 mm on a 500 mm panel is 0.12; half of 140 mm on 700 mm is 0.1.
    expect(pocket.x).toBeCloseTo(0.88, 4)
    expect(pocket.y).toBeCloseTo(0.1, 4)
    expect(trimName({ trims: result.trims, id: 'pocket-1' })).toBe('Pocket 1')
    expect(describeGarmentTrim({ trims: result.trims, id: 'pocket-1', panelLabel: () => 'Front' })).toBe('Pocket 1 on Front, 12.0 by 14.0 cm, sewn on the right side, bottom and left side')
  })

  test('sizes clamp, a corner can’t be more than half the pocket, and sewn edges stay two or three', () => {
    let trims: GarmentTrims | undefined = pocketTee
    const edit = (patch: Parameters<typeof editTrims>[0]['edit']) => {
      const result = editTrims({ trims, edit: patch })
      if (result.ok) trims = result.trims
      return result
    }

    edit({ type: 'pocket', id: 'pocket-1', patch: { w: 9000, h: 50 }, scale })
    expect(trims!.pockets![0]).toMatchObject({ w: 300, h: 50, r: 15 })
    edit({ type: 'pocket', id: 'pocket-1', patch: { r: 60 }, scale })
    expect(trims!.pockets![0]!.r).toBe(25)
    edit({ type: 'pocket', id: 'pocket-1', patch: { r: 0 }, scale })
    expect('r' in trims!.pockets![0]!).toBe(false)
    expect(edit({ type: 'pocket', id: 'pocket-1', patch: { sewn: ['left'] }, scale })).toEqual({ ok: false, reason: 'A pocket is sewn on at least two edges.' })
    expect(edit({ type: 'pocket', id: 'pocket-1', patch: { sewn: ['top', 'right', 'bottom', 'left'] }, scale }).ok).toBe(false)
    edit({ type: 'pocket', id: 'pocket-1', patch: { sewn: ['left', 'top'] }, scale })
    expect(trims!.pockets![0]!.sewn).toEqual(['top', 'left'])
    edit({ type: 'button', id: 'button-1', patch: { size: 2, color: '#b3261e' }, scale })
    expect(trims!.buttons![0]).toMatchObject({ size: 8, color: '#b3261e' })
  })

  test('duplicate sits beside it; mirror goes to the other side with its sewn edges reversed', () => {
    const lopsided: GarmentTrims = { pockets: [{ ...pocketTee.pockets![0]!, sewn: ['top', 'right', 'bottom'] }] }
    const copied = editTrims({ trims: lopsided, edit: { type: 'duplicate', id: 'pocket-1', newId: 'pocket-2', dx: 0.03, dy: -0.03, scale } })
    expect(copied.ok && copied.trims!.pockets!.map((pocket) => [pocket.id, pocket.x, pocket.y])).toEqual([
      ['pocket-1', 0.3, 0.7],
      ['pocket-2', 0.33, 0.67],
    ])
    const mirrored = editTrims({ trims: lopsided, edit: { type: 'mirror', id: 'pocket-1', newId: 'pocket-2', panel: null, scale } })
    expect(mirrored.ok && mirrored.trims!.pockets![1]).toMatchObject({ panel: 'front', x: 0.7, y: 0.7, sewn: ['top', 'bottom', 'left'] })
    const sleeve = editTrims({ trims: pocketTee, edit: { type: 'mirror', id: 'button-1', newId: 'button-2', panel: 'right', scale } })
    expect(sleeve.ok && sleeve.trims!.buttons![1]).toMatchObject({ panel: 'right', x: 0.5 })
  })

  test('the caps refuse with the reason; removing the last leaves no block', () => {
    const full: GarmentTrims = { pockets: Array.from({ length: TRIM_LIMITS.pockets }, (_, n) => ({ ...pocketTee.pockets![0]!, id: `pocket-${n + 1}` })) }
    expect(editTrims({ trims: full, edit: { type: 'addPocket', id: newTrimId({ trims: full, kind: 'pocket' }), panel: 'front', x: 0.5, y: 0.5, scale } })).toEqual({
      ok: false,
      reason: '6 pockets is the most a garment takes.',
    })
    expect(newTrimId({ trims: full, kind: 'pocket' })).toBe('pocket-7')
    const removed = editTrims({ trims: { buttons: pocketTee.buttons }, edit: { type: 'remove', id: 'button-1' } })
    expect(removed).toEqual({ ok: true, trims: undefined, id: null })
    expect(normalizeTrims({ pockets: [], collar: undefined })).toBeUndefined()
  })

  test('a collar is set, clamped, and taken off', () => {
    const on = editTrims({ trims: undefined, edit: { type: 'collar', collar: { style: 'shirt', height: 400 } } })
    expect(on).toEqual({ ok: true, trims: { collar: { style: 'shirt', height: TRIM_LIMITS.collarMm.max } }, id: 'collar' })
    expect(editTrims({ trims: on.ok ? on.trims : undefined, edit: { type: 'collar', collar: null } })).toEqual({ ok: true, trims: undefined, id: null })
  })
})
