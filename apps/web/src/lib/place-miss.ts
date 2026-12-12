import { create } from 'zustand'

import { useEditorStore } from './editor-store'
import { announce } from './studio-announcer'
import { placementMissNote, type PlacementMiss } from './surface-gesture'

/**
 * Why the last press on the 3D garment placed no word while Tap to place
 * was on (review of #556: a sloppy tap on a phone placed nothing and said
 * nothing). The prompt on the stage and under the text buttons says it
 * (`placeTextPrompt`); it clears on the next press or placement, or when
 * Tap to place is left.
 */
export const usePlaceMiss = create<{ miss: PlacementMiss | null }>()(() => ({ miss: null }))

export function notePlacementMiss({ miss, pointerType }: { miss: PlacementMiss; pointerType: string }) {
  usePlaceMiss.setState({ miss })
  announce({ message: placementMissNote({ miss, touch: pointerType !== 'mouse' }) })
}

export function clearPlacementMiss() {
  if (usePlaceMiss.getState().miss !== null) {
    usePlaceMiss.setState({ miss: null })
  }
}

// Leaving Tap to place, or emptying the word, forgets the last miss.
useEditorStore.subscribe((state) => {
  if (state.designTool !== 'text' || state.paintTool !== 'type' || !state.typeDraft.trim()) {
    clearPlacementMiss()
  }
})
