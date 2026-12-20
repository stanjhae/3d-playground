import { create } from 'zustand'

import { DEFAULT_FIT_SIZE, type FitSize } from './fit-estimate'
import type { StrainScale } from './pattern/strain-legend'

/**
 * The try-on's fit view: which size a ready garment is worn in and whether
 * the fit map colours it. A view setting, like the camera: it isn't saved
 * with the design (the design has no size; the figure tries one on).
 *
 * The pattern editor's strain map (`pattern/strain.ts`) shares the switch,
 * at `strainScale`.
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
