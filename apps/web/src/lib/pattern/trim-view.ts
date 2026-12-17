import { create } from 'zustand'

/**
 * What the 3D garment is showing of its trims right now, set by
 * `PatternTrims` once it has dressed a drape. The Pattern editor reads it
 * (and so do the browser tests: WebGL pixels aren't stable enough to
 * check, but these counts come from the meshes actually built).
 */
export type TrimView = {
  /** Pockets dressed on the drape (their cloth is in the drape itself). */
  pockets: number
  /** Pocket flaps dressed (their cloth is in the drape too). */
  flaps: number
  buttons: number
  collar: boolean
  /** Thread dashes in the one instanced topstitch mesh. */
  stitches: number
  /** Ribbed cuffs (two) and a ribbed hem band dressed on the drape. */
  cuffs: number
  hem: boolean
  /** Why this pattern takes no cuffs or hem band here; null when it does. */
  cuffsRefusal: string | null
  hemRefusal: string | null
}

export const EMPTY_TRIM_VIEW: TrimView = { pockets: 0, flaps: 0, buttons: 0, collar: false, stitches: 0, cuffs: 0, hem: false, cuffsRefusal: null, hemRefusal: null }

export const useTrimView = create<TrimView>(() => EMPTY_TRIM_VIEW)
