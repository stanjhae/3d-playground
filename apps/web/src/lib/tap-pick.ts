import { groupMemberIds, useEditorStore } from './editor-store'

/**
 * With Draw on, a press always draws, over a placed item too (beginner audit
 * P1-6), but a tap that never moved on one picks it, with its whole group,
 * and leaves no dot: the studio opens on Draw, and clicking a word placed
 * earlier has to pick it. Called on lifting, while the tap's stroke is still
 * active. Returns the item when it was picked on its own, so a word can open
 * for typing.
 */
export function pickTappedLayer({ layerId }: { layerId: string }) {
  const state = useEditorStore.getState()
  const layer = state.document.layers.find((entry) => entry.id === layerId)

  state.discardStroke()

  if (!layer) {
    return null
  }

  const members = groupMemberIds({ document: state.document, layerId })

  if (members.length > 1) {
    state.selectLayers({ layerIds: [...members.filter((id) => id !== layerId), layerId] })
    return null
  }

  state.selectLayer({ selectedLayerId: layerId })
  return layer
}
