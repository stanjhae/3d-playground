import { beforeEach, describe, expect, test } from 'vitest'

import { CANONICAL_LIMITS } from './canonical-document'
import type { PanelId, TextLayer } from './design-document'
import { parseDraft, serializeDraft } from './design-draft'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { currentGuestDraft, restoreGuestDraft } from './guest-draft'
import { NEW_WORD_PANEL_SHARE, layerBox } from './layer-hit'
import { faceMiddle, fitDocumentToPrintFaces, printFace } from './print-face'

const store = () => useEditorStore.getState()
const words = () => store().document.layers.filter((layer): layer is TextLayer => layer.kind === 'text')
const word = ({ id }: { id: string | null }) => words().find((layer) => layer.id === id)!

function type({ letters, session = 'a', layerId = null, panel }: { letters: string[]; session?: string; layerId?: string | null; panel?: PanelId }) {
  let id = layerId

  for (const content of letters) {
    id = store().typeText({ layerId: id, content, session, panel })
  }

  return id
}

describe('typeText: a word as it is typed (client review, 19 Dec)', () => {
  beforeEach(() => {
    store().reset()
  })

  test('lands on the centre chest, picked, at a readable size', () => {
    const id = type({ letters: ['H', 'HE', 'HEY'] })
    const typed = word({ id })

    expect(words()).toHaveLength(1)
    expect(typed).toMatchObject({ content: 'HEY', panel: 'front', rotation: 0 })
    expect(typed.x).toBe(faceMiddle({ face: printFace({ template: getCanonicalDocument().template, panel: 'front' })! }))
    expect(typed.y).toBeGreaterThan(0.5)
    expect(typed.scale).toBeGreaterThan(0.05)
    expect(store().selectedLayerId).toBe(id)
  })

  test('lands on top of, and in the same place as on a bare front, when graphics cover it', () => {
    const bare = word({ id: type({ letters: ['HEY'] }) })
    store().reset()
    store().addGraphic({ src: '/graphics/cross-simple.svg', panel: 'front', x: bare.x, y: bare.y })
    store().updateLayer({ layerId: store().selectedLayerId!, patch: { scale: 0.8 } })
    const typed = word({ id: type({ letters: ['HEY'] }) })

    expect({ x: typed.x, y: typed.y }).toEqual({ x: bare.x, y: bare.y })
    expect(getCanonicalDocument().panels.front!.layers.at(-1)!.id).toBe(typed.id)
  })

  test('a word goes to the side asked for', () => {
    expect(word({ id: type({ letters: ['BACK'], panel: 'back' }) }).panel).toBe('back')
    expect(store().paintPanel).toBe('back')
  })

  test('one undo takes the whole word off, and redo brings it back whole', () => {
    const steps = store().undoCount
    const id = type({ letters: ['H', 'HE', 'HEY'] })
    expect(store().undoCount).toBe(steps + 1)

    store().undoLast()
    expect(words()).toEqual([])
    store().redoLast()
    expect(word({ id }).content).toBe('HEY')
  })

  test('editing a word that was there is one step of its own', () => {
    const id = type({ letters: ['HEY'] })
    type({ letters: ['HE', 'H', 'HI'], layerId: id, session: 'b' })
    store().undoLast()
    expect(word({ id }).content).toBe('HEY')
    store().redoLast()
    expect(word({ id }).content).toBe('HI')
  })

  test('a change in between is never swallowed by the next letter', () => {
    const id = type({ letters: ['HE'] })
    store().updateLayer({ layerId: id!, patch: { x: 0.3 } })
    type({ letters: ['HEY'], layerId: id })

    store().undoLast()
    expect(word({ id })).toMatchObject({ content: 'HE', x: 0.3 })
    store().undoLast()
    expect(word({ id }).x).not.toBe(0.3)
  })

  test('emptied and typed again in one go is the same word, and leaves no empty undo step', () => {
    store().addGraphic({ src: '/graphics/cross-simple.svg', panel: 'front' })
    const steps = store().undoCount
    const id = type({ letters: ['HEY', ''] })
    expect(words()).toEqual([])
    expect(store().undoCount).toBe(steps)

    type({ letters: ['YO'], layerId: id })
    expect(words()).toHaveLength(1)
    expect(store().undoCount).toBe(steps + 1)
    store().undoLast()
    expect(store().document.layers.map((layer) => layer.kind)).toEqual(['graphic'])
  })

  test('clearing a word that was there can be undone', () => {
    const first = type({ letters: ['HEY'] })
    expect(type({ letters: ['HE', ''], layerId: first, session: 'b' })).toBeNull()
    expect(words()).toEqual([])
    store().undoLast()
    expect(word({ id: first }).content).toBe('HEY')
  })

  test('a long word shrinks to its side as it grows, and takes its size back', () => {
    const id = type({ letters: ['HEY'] })
    const size = word({ id }).scale
    type({ letters: ['HEY THERE ALL YOU PEOPLE'], layerId: id })
    const long = word({ id })
    expect(long.scale).toBeLessThan(size)
    expect(layerBox({ layer: long }).width).toBeLessThanOrEqual(NEW_WORD_PANEL_SHARE + 0.01)
    type({ letters: ['HEY'], layerId: id })
    expect(word({ id }).scale).toBeCloseTo(size, 5)
  })

  test('a word grown letter by letter keeps to the front that faces you, so a reload shows it the same', () => {
    const id = type({ letters: ['M', 'MOVES', 'MOVES ON', 'MOVES ON AND ON'] })
    const reopened = fitDocumentToPrintFaces({ document: getCanonicalDocument() }).panels.front!.layers[0] as unknown as TextLayer
    expect(reopened.scale).toBeCloseTo(word({ id }).scale, 6)
    expect(reopened.x).toBeCloseTo(word({ id }).x, 6)

    // As it would be typed in one go.
    const { scale, x } = word({ id })
    store().reset()
    const whole = word({ id: type({ letters: ['MOVES ON AND ON'] }) })
    expect(whole.scale).toBeCloseTo(scale, 6)
    expect(whole.x).toBeCloseTo(x, 6)
  })

  test('a locked word stays as it is', () => {
    const id = type({ letters: ['HEY'] })
    store().updateLayer({ layerId: id!, patch: { locked: true } })
    expect(store().typeText({ layerId: id, content: 'NO', session: 'b' })).toBeNull()
    expect(store().typeText({ layerId: id, content: '', session: 'b' })).toBeNull()
    expect(word({ id }).content).toBe('HEY')
  })

  test('a full side refuses the word and says so', () => {
    for (let index = 0; index < CANONICAL_LIMITS.layersPerPanel; index += 1) {
      store().addGraphic({ src: '/graphics/cross-simple.svg', panel: 'front', x: 0.5, y: 0.5 })
    }

    const steps = store().undoCount
    expect(type({ letters: ['HEY'] })).toBeNull()
    expect(words()).toEqual([])
    expect(store().undoCount).toBe(steps)
    expect(store().limitNotice).toMatch(/40/)
  })
})

describe('repeatText: a word over a side, or all of them (client review, 19 Dec)', () => {
  beforeEach(() => {
    store().reset()
  })

  const on = ({ panel }: { panel: PanelId }) => words().filter((layer) => layer.panel === panel)

  test('covers its side with the same word, the first one at the nearest place in the pattern', () => {
    const id = type({ letters: ['HEY'] })!
    const before = word({ id })
    const result = store().repeatText({ layerId: id, sides: 'this', spacing: 2, angle: 0.4 })!

    expect(result.placed).toBeGreaterThan(4)
    expect(on({ panel: 'front' })).toHaveLength(result.placed)
    expect(words()).toHaveLength(result.placed)
    expect(word({ id }).scale).toBe(before.scale)
    const far = (layer: { x: number; y: number }) => Math.hypot(layer.x - before.x, layer.y - before.y)
    expect(far(word({ id }))).toBeLessThan(0.25)
    expect(words().every((layer) => Math.min(layer.x, layer.y) >= 0 && Math.max(layer.x, layer.y) <= 1)).toBe(true)
    expect(new Set(words().map((layer) => `${layer.content} ${layer.face} ${layer.color} ${layer.scale.toFixed(6)} ${layer.rotation.toFixed(3)}`)).size).toBe(1)
    expect(new Set(words().map((layer) => layer.group)).size).toBe(1)
    expect(store().multiSelection).toHaveLength(result.placed)
  })

  test('over all sides: a group on each, none on one only', () => {
    const id = type({ letters: ['HEY'] })!
    const result = store().repeatText({ layerId: id, sides: 'all', spacing: 2, angle: 0 })!
    const panels = new Set(words().map((layer) => layer.panel))

    expect([...panels].sort()).toEqual(['back', 'front', 'left', 'right'])

    // Copies on one side are a group; a side with room for one has none.
    for (const panel of panels) {
      const here = on({ panel })
      expect(new Set(here.map((layer) => layer.group)).size).toBe(1)
      expect(Boolean(here[0]!.group)).toBe(here.length > 1)
    }

    expect(words()).toHaveLength(result.placed)
  })

  test.each(['this', 'all'] as const)('one undo takes the repeat (%s) off and one redo puts it back', (sides) => {
    const id = type({ letters: ['HEY'] })!
    const before = getCanonicalDocument()
    const steps = store().undoCount
    const { placed } = store().repeatText({ layerId: id, sides, spacing: 2, angle: 0.4 })!
    const after = getCanonicalDocument()
    expect(store().undoCount).toBe(steps + 1)

    store().undoLast()
    expect(getCanonicalDocument()).toEqual(before)
    store().redoLast()
    expect(words()).toHaveLength(placed)
    expect(getCanonicalDocument()).toEqual(after)
  })

  test('a side holds 40 layers: the repeat fills what is left, keeps the rest and says it was cut short', () => {
    for (let index = 0; index < 30; index += 1) {
      store().addGraphic({ src: '/graphics/cross-simple.svg', panel: 'front', x: 0.5, y: 0.5 })
    }

    const id = type({ letters: ['HI'] })!
    store().updateLayer({ layerId: id, patch: { scale: 0.05 } })
    const result = store().repeatText({ layerId: id, sides: 'this', spacing: 0.25, angle: 0 })!

    expect(result.placed).toBe(10)
    expect(result.wanted).toBeGreaterThan(10)
    expect(store().document.layers.filter((layer) => layer.kind === 'graphic')).toHaveLength(30)
    expect(getCanonicalDocument().panels.front!.layers).toHaveLength(CANONICAL_LIMITS.layersPerPanel)
  })

  test('over all sides, each side has its own room', () => {
    const id = type({ letters: ['HI'] })!
    store().updateLayer({ layerId: id, patch: { scale: 0.05 } })
    store().repeatText({ layerId: id, sides: 'all', spacing: 0.25, angle: 0 })

    for (const panel of Object.values(getCanonicalDocument().panels)) {
      expect(panel.layers.length).toBeLessThanOrEqual(CANONICAL_LIMITS.layersPerPanel)
      expect(panel.layers.length).toBeGreaterThan(1)
    }
  })

  test('a repeated set saves and reloads as ordinary words', () => {
    const id = type({ letters: ['HEY'] })!
    store().repeatText({ layerId: id, sides: 'all', spacing: 2, angle: 0.4 })
    const saved = getCanonicalDocument()
    const draft = parseDraft({ value: serializeDraft(currentGuestDraft()) })!
    store().reset()
    restoreGuestDraft({ draft })

    expect(getCanonicalDocument().panels).toEqual(saved.panels)
    expect(store().importNotes).toEqual([])
    // Nor do the share page and the exports draw it any other way.
    expect(fitDocumentToPrintFaces({ document: saved })).toBe(saved)
  })

  test('a long word goes on the sleeves smaller, not cut off', () => {
    const id = type({ letters: ['MAGNIFICENT'] })!
    store().repeatText({ layerId: id, sides: 'all', spacing: 2, angle: 0 })

    for (const layer of words()) {
      expect(layerBox({ layer }).width).toBeLessThanOrEqual(NEW_WORD_PANEL_SHARE + 0.01)
    }
  })

  test('a locked word is not repeated, nor is anything but a word', () => {
    const id = type({ letters: ['HEY'] })!
    store().updateLayer({ layerId: id, patch: { locked: true } })
    expect(store().repeatText({ layerId: id, sides: 'this', spacing: 1, angle: 0 })).toBeNull()
    expect(store().repeatText({ layerId: 'none', sides: 'this', spacing: 1, angle: 0 })).toBeNull()
    expect(words()).toHaveLength(1)
  })
})
