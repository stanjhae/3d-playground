import { beforeEach, describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from './canonical-document'
import type { GraphicLayer, TextLayer } from './design-document'
import { getCanonicalDocument, groupMemberIds, selectionIds, useEditorStore } from './editor-store'
import { faceMiddle, layerExtent, layerReach, printFace, printSpot } from './print-face'
import { renderPanelSurface } from './render-projection'
import { STARTER_DESIGNS } from './starter-designs'

/** Starter layouts (1 Dec) on the tee's canonical stack. */

const store = () => useEditorStore.getState()
const placed = () => store().document.layers.filter((layer) => layer.kind === 'text' || layer.kind === 'graphic')

describe('applyStarter', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
  })

  test.each(STARTER_DESIGNS.map((starter) => [starter.id, starter] as const))('%s adds its items as one undo step, as a valid document', (_id, starter) => {
    const steps = store().undoCount
    store().applyStarter({ starterId: starter.id })
    expect(placed()).toHaveLength(starter.items.length)
    expect(store().undoCount).toBe(steps + 1)
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)

    store().undoLast()
    expect(placed()).toHaveLength(0)
  })

  test('a logo and its words come as one group, and are selected', () => {
    store().applyStarter({ starterId: 'chest-logo' })
    const ids = placed().map((layer) => layer.id)
    expect(groupMemberIds({ document: store().document, layerId: ids[0]! })).toEqual(ids)
    expect(new Set(selectionIds(store()))).toEqual(new Set(ids))
  })

  /** Where a placed layer reaches across its panel. */
  const edges = (layer: TextLayer | GraphicLayer) => ({ left: layer.x - layerReach({ layer }) / 2, right: layer.x + layerReach({ layer }) / 2 })

  test('the Statement word lands on the front of the shirt, not round its sides (beta, Dec 2026)', () => {
    const face = printFace({ template: getCanonicalDocument().template, panel: 'front' })!
    expect(face).toBeDefined()

    store().applyStarter({ starterId: 'statement' })
    const [word] = placed() as TextLayer[]
    const { left, right } = edges(word!)

    expect(word!.scale).toBeLessThan(0.2)
    // Across the body's centre line, which on the real tee is not the panel's middle.
    expect(word!.x).toBeCloseTo(faceMiddle({ face }), 2)
    expect(left).toBeGreaterThanOrEqual(face.x0 - 1e-6)
    expect(right).toBeLessThanOrEqual(face.x1 + 1e-6)
  })

  test('a starter group is kept to the face as one piece', () => {
    const face = printFace({ template: getCanonicalDocument().template, panel: 'front' })!
    store().applyStarter({ starterId: 'chest-logo' })
    const [crest, name] = placed() as [GraphicLayer, TextLayer]

    // The crest and its name still share a centre line, inside the face.
    expect(crest.x).toBeCloseTo(name.x, 9)
    expect(edges(crest).right).toBeLessThanOrEqual(face.x1 + 1e-6)
  })

  test('a word typed in without a place starts on the face; one put at a point stays there', () => {
    const face = printFace({ template: getCanonicalDocument().template, panel: 'front' })!
    store().addText({ content: 'WIDE WORDS HERE', panel: 'front' })
    const typed = placed().at(-1) as TextLayer
    expect(typed.x).toBeCloseTo(faceMiddle({ face }), 2)
    expect(edges(typed).left).toBeGreaterThanOrEqual(face.x0 - 1e-6)
    expect(edges(typed).right).toBeLessThanOrEqual(face.x1 + 1e-6)

    store().addText({ content: 'NUM', panel: 'front' })
    expect((placed().at(-1) as TextLayer).x).toBe(faceMiddle({ face }))

    store().addText({ content: 'HERE', panel: 'front', x: 0.4, y: 0.5 })
    expect((placed().at(-1) as TextLayer).x).toBe(0.4)
  })

  test('a mark or an image placed for you starts on the face too, the back’s as drawn from behind', () => {
    const template = getCanonicalDocument().template
    const front = printFace({ template, panel: 'front' })!
    store().addGraphic({ src: '/graphics/cross-simple.svg', panel: 'front' })
    const mark = placed().at(-1) as GraphicLayer
    expect(mark.x).toBeCloseTo(faceMiddle({ face: front }), 2)
    expect(edges(mark).left).toBeGreaterThanOrEqual(front.x0 - 1e-6)
    expect(edges(mark).right).toBeLessThanOrEqual(front.x1 + 1e-6)

    const back = printFace({ template, panel: 'back' })!
    store().setPaintPanel({ paintPanel: 'back' })
    store().addUploadedImage({ assetId: 'asset_0123456789abcdef', aspect: 2, src: 'blob:wide', panel: 'back' })
    const image = placed().find((layer) => layer.panel === 'back') as GraphicLayer
    expect(image.panel).toBe('back')
    expect(image.x).toBeCloseTo(faceMiddle({ face: back }), 2)
    expect(edges(image).left).toBeGreaterThanOrEqual(back.x0 - 1e-6)
    expect(edges(image).right).toBeLessThanOrEqual(back.x1 + 1e-6)
  })

  test('an unknown starter changes nothing', () => {
    const steps = store().undoCount
    store().applyStarter({ starterId: 'nope' })
    expect(store().undoCount).toBe(steps)
  })
})

describe('placed for you: the chest, the next free slot, a readable word (beginner audit, 10 Dec)', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
  })

  const template = () => getCanonicalDocument().template
  /** A placed layer's box, measured on its panel's surface as drawn. */
  const box = (layer: TextLayer | GraphicLayer) => layerExtent({ layer: { ...layer, surface: renderPanelSurface({ panel: layer.panel, template: template() }) } })

  test('a graphic and a word each land on the chest, not the belly', () => {
    const spot = printSpot({ template: template(), panel: 'front' })!
    store().addGraphic({ src: '/graphics/crown.svg', panel: 'front' })
    const crown = placed()[0] as GraphicLayer
    // As near the chest as its size lets it be without starting across the collar.
    expect(crown.y).toBeCloseTo(Math.min(spot.y, spot.top - (box(crown).top - box(crown).bottom) / 2), 6)
    expect(crown.y).toBeGreaterThan(0.6)

    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
    store().addText({ content: 'QUEEN', panel: 'front' })
    expect((placed()[0] as TextLayer).y).toBeCloseTo(spot.y, 6)
  })

  test('the back takes the upper back, a sleeve its middle', () => {
    store().addGraphic({ src: '/graphics/crown.svg', panel: 'back' })
    store().addText({ content: 'HI', panel: 'left' })
    const [mark, word] = placed() as [GraphicLayer, TextLayer]
    expect(mark.y).toBeCloseTo(printSpot({ template: template(), panel: 'back' })!.y, 6)
    expect(word.y).toBeCloseTo(0.5, 6)
  })

  test('a word added after a crown goes under it, clear of it, instead of on top of it', () => {
    store().addGraphic({ src: '/graphics/crown.svg', panel: 'front' })
    store().addText({ content: 'QUEEN', panel: 'front' })
    const [crown, queen] = placed() as [GraphicLayer, TextLayer]
    expect(box(queen).top).toBeLessThan(box(crown).bottom)
    // In its column: the crown's own fit to the face may nudge it a hair.
    expect(queen.x).toBeCloseTo(crown.x, 2)

    // A third goes under both.
    store().addText({ content: 'ERA', panel: 'front' })
    expect(box(placed().at(-1) as TextLayer).top).toBeLessThan(box(queen).bottom)
  })

  test('new words are set in the bold sans, not the thin Serif', () => {
    expect(store().textFace).toBe('condensed')
  })

  test('a phrase that would only fit as a hairline wraps onto two lines, grouped, in one undo step', () => {
    const steps = store().undoCount
    store().addText({ content: 'MAIN CHARACTER', panel: 'front' })
    const lines = placed() as TextLayer[]

    expect(lines.map((line) => line.content)).toEqual(['MAIN', 'CHARACTER'])
    expect(lines[0]!.group).toBeDefined()
    expect(lines[0]!.group).toBe(lines[1]!.group)
    expect(lines[0]!.scale).toBe(lines[1]!.scale)
    expect(lines[0]!.y).toBeGreaterThan(lines[1]!.y)
    expect(box(lines[0]!).bottom).toBeGreaterThanOrEqual(box(lines[1]!).top - 1e-9)
    expect(store().undoCount).toBe(steps + 1)
    expect(new Set(selectionIds(store()))).toEqual(new Set(lines.map((line) => line.id)))
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)

    // One line, it would have been far smaller.
    store().undoLast()
    store().addText({ content: 'MAINCHARACTER', panel: 'front' })
    expect((placed()[0] as TextLayer).scale).toBeLessThan(lines[0]!.scale / 1.15)
  })
})
