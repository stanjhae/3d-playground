import { beforeEach, describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from './canonical-document'
import { getCanonicalDocument, groupMemberIds, selectionIds, useEditorStore } from './editor-store'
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

  test('an unknown starter changes nothing', () => {
    const steps = store().undoCount
    store().applyStarter({ starterId: 'nope' })
    expect(store().undoCount).toBe(steps)
  })
})
