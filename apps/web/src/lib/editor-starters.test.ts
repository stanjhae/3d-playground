import { beforeEach, describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from './canonical-document'
import type { GraphicLayer, TextLayer } from './design-document'
import { getCanonicalDocument, groupMemberIds, selectionIds, useEditorStore } from './editor-store'
import { faceMiddle, layerReach, printFace } from './print-face'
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
