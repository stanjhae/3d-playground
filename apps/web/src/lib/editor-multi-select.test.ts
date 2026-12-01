import { beforeEach, describe, expect, test } from 'vitest'

import { validateCanonicalDocument } from './canonical-document'
import { getCanonicalDocument, groupMemberIds, selectionIds, useEditorStore } from './editor-store'
import { shiftMoves } from './multi-select'

/** Several items picked together (multi-select, 1 Dec), on the tee's canonical stack. */

const store = () => useEditorStore.getState()
const placed = (layerId: string) => {
  const layer = store().document.layers.find((entry) => entry.id === layerId)
  return layer && 'x' in layer ? { x: layer.x, y: layer.y } : null
}

function threeWords() {
  const ids: string[] = []

  for (const [index, content] of ['ONE', 'TWO', 'THREE'].entries()) {
    store().addText({ content, x: 0.3 + index * 0.2, y: 0.4 + index * 0.1 })
    ids.push(store().selectedLayerId!)
  }

  return ids as [string, string, string]
}

describe('multi-select', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
  })

  test('Shift-click adds and takes out; the last added is the one the inspector shows', () => {
    const [one, two, three] = threeWords()
    store().selectLayer({ selectedLayerId: one })
    store().toggleInSelection({ layerId: two })
    store().toggleInSelection({ layerId: three })
    expect(selectionIds(store())).toEqual([one, two, three])
    expect(store().selectedLayerId).toBe(three)

    store().toggleInSelection({ layerId: three })
    expect(selectionIds(store())).toEqual([one, two])

    // Any plain pick ends the multi-selection.
    store().selectLayer({ selectedLayerId: one })
    expect(selectionIds(store())).toEqual([one])
  })

  test('a drag of several merges every move into one undo step', () => {
    const ids = threeWords()
    store().selectLayers({ layerIds: ids })
    const starts = ids.map((layerId) => ({ layerId, ...placed(layerId)! }))
    const steps = store().undoCount

    for (const dx of [0.01, 0.02, 0.05]) {
      store().placeLayers({ moves: shiftMoves({ starts, dx, dy: 0 }), session: 'drag-1' })
    }

    expect(store().undoCount).toBe(steps + 1)
    expect(placed(ids[0])!.x).toBeCloseTo(starts[0]!.x + 0.05)
    expect(placed(ids[2])!.x).toBeCloseTo(starts[2]!.x + 0.05)
    // The canonical document moved too, as one batch.
    expect(getCanonicalDocument().panels.front.layers.filter((layer) => layer.kind === 'text')).toHaveLength(3)

    store().undoLast()
    expect(placed(ids[0])).toEqual({ x: starts[0]!.x, y: starts[0]!.y })
    expect(placed(ids[2])).toEqual({ x: starts[2]!.x, y: starts[2]!.y })
  })

  test('remove, duplicate and recolour act on all of them as one step each', () => {
    const ids = threeWords()
    const steps = store().undoCount

    store().updateLayers({ layerIds: ids, patch: { color: '#6b1f2a' } })
    expect(store().undoCount).toBe(steps + 1)
    for (const id of ids) {
      expect(store().document.layers.find((layer) => layer.id === id)).toMatchObject({ color: '#6b1f2a' })
    }

    store().selectLayers({ layerIds: ids })
    store().duplicateLayers({ layerIds: ids })
    const copies = selectionIds(store())
    expect(copies).toHaveLength(3)
    expect(copies.some((id) => ids.includes(id))).toBe(false)
    expect(store().undoCount).toBe(steps + 2)

    store().removeLayers({ layerIds: copies })
    expect(store().document.layers.filter((layer) => layer.kind === 'text')).toHaveLength(3)
    expect(selectionIds(store())).toEqual([])
    store().undoLast()
    expect(store().document.layers.filter((layer) => layer.kind === 'text')).toHaveLength(6)
  })

  test('a locked item is left where it is when the rest move', () => {
    const [one, two] = threeWords()
    store().updateLayer({ layerId: one, patch: { locked: true } })
    const before = placed(one)!
    store().placeLayers({
      moves: [
        { layerId: one, x: 0.1, y: 0.1 },
        { layerId: two, x: 0.2, y: 0.2 },
      ],
    })
    expect(placed(one)).toEqual(before)
    expect(placed(two)).toEqual({ x: 0.2, y: 0.2 })
  })

  test('a removed item drops out of the selection', () => {
    const [one, two, three] = threeWords()
    store().selectLayers({ layerIds: [one, two, three] })
    store().removeLayer({ layerId: one })
    expect(selectionIds(store())).not.toContain(one)
  })
})

describe('grouping', () => {
  beforeEach(() => {
    store().reset()
    store().setPaintPanel({ paintPanel: 'front' })
  })

  const canonicalText = () => getCanonicalDocument().panels.front.layers.filter((layer) => layer.kind === 'text')

  test('a group is saved on each member, still a valid document, and undoes as one step', () => {
    const [one, two, three] = threeWords()
    const steps = store().undoCount
    store().groupLayers({ layerIds: [one, two] })
    expect(store().undoCount).toBe(steps + 1)
    expect(groupMemberIds({ document: store().document, layerId: one })).toEqual([one, two])
    expect(groupMemberIds({ document: store().document, layerId: three })).toEqual([three])

    const saved = canonicalText()
    const groups = saved.map((layer) => ('group' in layer ? layer.group : undefined))
    expect(groups[0]).toBeDefined()
    expect(groups[0]).toBe(groups[1])
    expect(groups[2]).toBeUndefined()
    expect(validateCanonicalDocument({ value: getCanonicalDocument() }).ok).toBe(true)

    store().undoLast()
    expect(groupMemberIds({ document: store().document, layerId: one })).toEqual([one])
  })

  test('Shift-click on a grouped item takes in, or out, the whole group', () => {
    const [one, two, three] = threeWords()
    store().groupLayers({ layerIds: [one, two] })
    store().selectLayer({ selectedLayerId: three })
    store().toggleInSelection({ layerId: one })
    expect(new Set(selectionIds(store()))).toEqual(new Set([one, two, three]))
    store().toggleInSelection({ layerId: two })
    expect(selectionIds(store())).toEqual([three])
  })

  test('copies of a whole group share a new group; a copy of one member joins none', () => {
    const [one, two] = threeWords()
    store().groupLayers({ layerIds: [one, two] })
    store().duplicateLayers({ layerIds: [one, two] })
    const copies = selectionIds(store())
    const copied = copies.map((id) => store().document.layers.find((layer) => layer.id === id))
    const original = store().document.layers.find((layer) => layer.id === one)
    const groupOf = (layer: unknown) => (layer as { group?: string } | undefined)?.group
    expect(groupOf(copied[0])).toBeDefined()
    expect(groupOf(copied[0])).toBe(groupOf(copied[1]))
    expect(groupOf(copied[0])).not.toBe(groupOf(original))

    store().duplicateLayer({ layerId: one })
    expect(groupOf(store().document.layers.find((layer) => layer.id === store().selectedLayerId))).toBeUndefined()
  })

  test('ungroup takes them out, and the saved document leaves the field out', () => {
    const [one, two] = threeWords()
    store().groupLayers({ layerIds: [one, two] })
    store().ungroupLayers({ layerIds: [one, two] })
    expect(canonicalText().every((layer) => !('group' in layer))).toBe(true)
  })
})
