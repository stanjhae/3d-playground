import { beforeEach, describe, expect, test } from 'vitest'

import { TEXT_OUTLINE_WIDTH, TEXT_TRACKING, validateCanonicalDocument } from './canonical-document'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { layerBox } from './layer-hit'

/** Letter spacing and outline on a word (1 Dec), on the tee's canonical stack. */

const store = () => useEditorStore.getState()
const word = () => {
  const layer = store().document.layers.find((entry) => entry.kind === 'text')
  if (!layer || layer.kind !== 'text') throw new Error('no word')
  return layer
}
const savedWord = () => {
  const layer = getCanonicalDocument().panels.front.layers.find((entry) => entry.kind === 'text')
  if (!layer || layer.kind !== 'text') throw new Error('no saved word')
  return layer
}

describe('text spacing and outline', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
    store().addText({ content: 'SPACE' })
  })

  test('spacing and an outline are saved, valid, and one undo step each', () => {
    const id = word().id
    const steps = store().undoCount
    store().updateLayer({ layerId: id, patch: { tracking: 0.2 } })
    store().updateLayer({ layerId: id, patch: { outline: { color: '#6b1d2a', width: 0.06 } } })
    expect(store().undoCount).toBe(steps + 2)
    expect(savedWord()).toMatchObject({ tracking: 0.2, outline: { color: '#6b1d2a', width: 0.06 } })
    expect(word()).toMatchObject({ tracking: 0.2, outline: { color: '#6b1d2a', width: 0.06 } })
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)

    store().undoLast()
    expect(savedWord().outline).toBeUndefined()
  })

  test('even spacing and no outline leave the fields out', () => {
    const id = word().id
    store().updateLayer({ layerId: id, patch: { tracking: 0.2, outline: { color: '#000000', width: 0.05 } } })
    store().updateLayer({ layerId: id, patch: { tracking: 0, outline: null } })
    expect('tracking' in savedWord()).toBe(false)
    expect('outline' in savedWord()).toBe(false)
  })

  test('values past the limits are held to them', () => {
    const id = word().id
    store().updateLayer({ layerId: id, patch: { tracking: 9, outline: { color: '#000000', width: 9 } } })
    expect(savedWord().tracking).toBe(TEXT_TRACKING.max)
    expect(savedWord().outline?.width).toBe(TEXT_OUTLINE_WIDTH.max)
  })

  test('the selection box grows with spacing and an outline', () => {
    const before = layerBox({ layer: word() })
    store().updateLayer({ layerId: word().id, patch: { tracking: 0.3, outline: { color: '#000000', width: 0.1 } } })
    const after = layerBox({ layer: word() })
    expect(after.width).toBeGreaterThan(before.width)
    expect(after.height).toBeGreaterThan(before.height)
  })

  test('a document with a bad outline is refused', () => {
    const document = structuredClone(getCanonicalDocument()) as unknown as {
      panels: { front: { layers: Record<string, unknown>[] } }
    }
    document.panels.front.layers[0]!.outline = { color: 'red', width: 0.05 }
    expect(validateCanonicalDocument({ value: document }).ok).toBe(false)
  })
})
