import { beforeEach, describe, expect, test } from 'vitest'

import type { TextLayer } from './design-document'
import { bodyCentreX, getCanonicalDocument, useEditorStore } from './editor-store'
import { snapMove, snapTargets } from './panel-snap'
import { faceMiddle, printFace } from './print-face'

const store = () => useEditorStore.getState()

/**
 * Drag snapping pulls to the body's centre line, where a word is placed for
 * you (22 Dec): on the T-shirt from `@6` the front wraps to the side seams
 * and the body's middle is 0.6 across it, so snapping to the panel's middle
 * moved a nudged word 6 cm to the wearer's right of the chest.
 */
describe('drag snapping on a wrapped side: the body’s centre line', () => {
  beforeEach(() => {
    store().reset()
  })

  test('a new T-shirt is @8, and the centre line is each side’s face middle', () => {
    const template = getCanonicalDocument().template
    expect(template).toEqual({ id: 'tee-crew-short', version: 8 })

    expect(bodyCentreX({ panel: 'front' })).toBe(0.6)
    expect(bodyCentreX({ panel: 'front' })).toBe(faceMiddle({ face: printFace({ template, panel: 'front' })! }))
    expect(bodyCentreX({ panel: 'back' })).toBe(faceMiddle({ face: printFace({ template, panel: 'back' })! }))
    // Sleeves have no face: their middle.
    expect(bodyCentreX({ panel: 'left' })).toBe(0.5)
    expect(bodyCentreX({ panel: 'right' })).toBe(0.5)
  })

  test('a typed word nudged off the chest snaps back to where it was placed, not to the panel’s middle', () => {
    const id = store().typeText({ layerId: null, content: 'HEY', session: 'a' })
    const word = store().document.layers.find((layer): layer is TextLayer => layer.id === id)!
    const targets = snapTargets({ document: store().document, panel: 'front', layerId: word.id, centre: bodyCentreX({ panel: 'front' }) })

    expect(targets.xs).toEqual([word.x])
    expect(snapMove({ x: word.x + 0.012, y: 0.3, targets, withinX: 0.02, withinY: 0.001 }).x).toBe(word.x)
    // The panel's middle is no longer a pull.
    expect(snapMove({ x: 0.51, y: 0.3, targets, withinX: 0.02, withinY: 0.001 }).x).toBe(0.51)
  })
})
