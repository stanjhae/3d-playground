import { create } from 'zustand'

/**
 * The Garment step's two buttons under the garment (client mockup, 15 Dec):
 * Edit sketch and Pattern. Each asks for what its own entry point already
 * does (`SketchRailEntry` opens the sketch; `PatternSwitch` turns Pattern on
 * and shows the editor). The ask waits until that entry point is mounted:
 * folded away for a guest (`AdvancedShape`), it opens first.
 */
export type GarmentAction = 'sketch' | 'pattern'

export const useGarmentAction = create<{ pending: GarmentAction | null }>(() => ({ pending: null }))

export function requestGarmentAction({ action }: { action: GarmentAction }) {
  useGarmentAction.setState({ pending: action })
}

/** True once, for the entry point that handles `action`, which then does it. */
export function takeGarmentAction({ action }: { action: GarmentAction }) {
  if (useGarmentAction.getState().pending !== action) {
    return false
  }

  useGarmentAction.setState({ pending: null })
  return true
}
