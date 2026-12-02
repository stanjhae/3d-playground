import { beforeEach, describe, expect, test } from 'vitest'

import { getCanonicalDocument, useEditorStore } from './editor-store'

const store = () => useEditorStore.getState()
const body = () => store().document.overrides.findLast((override) => override.meshName === 'body')?.color

describe('colourways in the studio (2 Dec)', () => {
  beforeEach(() => {
    store().reset()
    store().applyBaseColor({ color: '#f4ead4' })
  })

  test('the first one added also names the design as drawn, and is shown', () => {
    const id = store().addColourway()

    expect(store().colourways?.map((entry) => entry.name)).toEqual(['Original', 'Colourway 2'])
    expect(store().colourwayShown).toBe(id)
    // Shown in the views, while the design itself keeps its cloth.
    expect(body()).toBe(store().colourways![1]!.cloth)
    expect(getCanonicalDocument().base).toMatchObject({ kind: 'solid', color: '#f4ead4' })
  })

  test('rename, recolour and remove are one undo step each', () => {
    const id = store().addColourway()!
    store().updateColourway({ colourwayId: id, name: ' Midnight ', cloth: '#1f2a44' })

    expect(store().colourways![1]).toMatchObject({ name: 'Midnight', cloth: '#1f2a44' })
    expect(body()).toBe('#1f2a44')

    store().undoLast()
    expect(store().colourways![1]!.name).toBe('Colourway 2')

    store().redoLast()
    store().removeColourway({ colourwayId: id })
    expect(store().colourways).toBeNull()
    expect(store().colourwayShown).toBeNull()
    expect(body()).toBe('#f4ead4')
  })

  test('moving one to the front redraws the design in it', () => {
    const id = store().addColourway()!
    store().updateColourway({ colourwayId: id, cloth: '#1f2a44' })
    store().moveColourway({ colourwayId: id, toIndex: 0 })

    expect(store().colourways!.map((entry) => entry.id)[0]).toBe(id)
    expect(getCanonicalDocument().base).toMatchObject({ color: '#1f2a44' })
    expect(store().colourways![1]).toMatchObject({ name: 'Original', cloth: '#f4ead4' })
  })

  test('four at most', () => {
    for (let count = 0; count < 5; count += 1) {
      store().addColourway()
    }

    expect(store().colourways).toHaveLength(4)
  })
})
