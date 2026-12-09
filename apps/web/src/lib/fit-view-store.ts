import { create } from 'zustand'

import { DEFAULT_FIT_SIZE, type FitSize } from './fit-estimate'
import type { StrainScale } from './pattern/strain-legend'

/**
 * The try-on's fit view: which size to estimate and whether the fit map
 * colours the garment. A view setting, like the camera: it isn't saved
 * with the design (the design has no size; the figure tries one on).
 *
 * A design with a pattern shows its strain map instead of the estimate
 * (`pattern/strain.ts`), on the same switch, at `strainScale`.
 */
export const useFitViewStore = create<{
  size: FitSize
  fitMap: boolean
  strainScale: StrainScale
  setSize: (size: FitSize) => void
  setFitMap: (on: boolean) => void
  setStrainScale: (scale: StrainScale) => void
}>((set) => ({
  size: DEFAULT_FIT_SIZE,
  fitMap: false,
  strainScale: 'global',
  setSize: (size) => set({ size }),
  setFitMap: (fitMap) => set({ fitMap }),
  setStrainScale: (strainScale) => set({ strainScale }),
}))
