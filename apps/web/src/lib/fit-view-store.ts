import { create } from 'zustand'

import { DEFAULT_FIT_SIZE, type FitSize } from './fit-estimate'

/**
 * The try-on's fit view: which size to estimate and whether the fit map
 * colours the garment. A view setting, like the camera: it isn't saved
 * with the design (the design has no size; the figure tries one on).
 */
export const useFitViewStore = create<{
  size: FitSize
  fitMap: boolean
  setSize: (size: FitSize) => void
  setFitMap: (on: boolean) => void
}>((set) => ({
  size: DEFAULT_FIT_SIZE,
  fitMap: false,
  setSize: (size) => set({ size }),
  setFitMap: (fitMap) => set({ fitMap }),
}))
