import { create } from 'zustand'

import type { WornFit } from './worn-fit'

/**
 * The fit last measured on the stage (`WornFitMap`), for the panel's words
 * and colours beside it. Null while nothing is worn, or a garment is still
 * settling and hasn't been measured.
 */
export const useWornFit = create<{ zones: WornFit['zones'] | null }>()(() => ({ zones: null }))
