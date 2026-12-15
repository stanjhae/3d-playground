import { create } from 'zustand'

import type { GarmentTrims, PanelScale, TrimKind, TrimPresetId } from './garment-trims.ts'

/**
 * The studio's live state for trims anywhere, beside the document: what
 * the 3D garment measured and drew (`GarmentTrims.tsx` fills it), what is
 * waiting to be placed, and a trim being dragged before it's let go.
 */
export type GarmentTrimView = {
  /** The model these were measured on. */
  src: string | null
  /** Millimetres across each render panel, as measured on the model. */
  scales: Record<string, PanelScale>
  /** What is drawn now (the e2e specs read these). */
  pockets: number
  buttons: number
  /** Drawstrings, zips and sets of belt loops drawn. */
  fittings: number
  stitches: number
  collar: boolean
  /** Why this garment takes no collar, in plain words; null when it can. */
  collarRefusal: string | null
  /** Patches, rivets and snaps drawn (patches are in `pockets` too, rivets and snaps in `buttons`). */
  patches: number
  rivets: number
  snaps: number
  /** Patches whose words or graphic are drawn on them. */
  patchArt: number
  /** Ribbed bands drawn: two cuffs, one hem band. */
  cuffs: number
  hem: boolean
  /** Why this garment takes no ribbed cuffs or hem band, in plain words; null when it can. */
  cuffsRefusal: string | null
  hemRefusal: string | null
  /** Trims whose middle isn't on the cloth here (a gap between pieces, past an edge), so not drawn. */
  offCloth: string[]
  /** Whether a panel point is on this garment's cloth; null until the model is measured. */
  onCloth: ((panel: string, x: number, y: number) => boolean) | null
}

export const EMPTY_GARMENT_TRIM_VIEW: GarmentTrimView = { src: null, scales: {}, pockets: 0, buttons: 0, fittings: 0, stitches: 0, collar: false, collarRefusal: null, patches: 0, rivets: 0, snaps: 0, patchArt: 0, cuffs: 0, hem: false, cuffsRefusal: null, hemRefusal: null, offCloth: [], onCloth: null }

export const useGarmentTrimView = create<GarmentTrimView>(() => ({ ...EMPTY_GARMENT_TRIM_VIEW }))

/**
 * A pocket or button waiting for a click on a side or the garment; null
 * when none. `preset` makes the pocket a ready-made one (`TRIM_PRESETS`).
 */
export const useTrimPlacing = create<{ kind: TrimKind | null; preset?: TrimPresetId | null }>(() => ({ kind: null }))

/** The trims mid-drag (render panels), drawn in place of the document's until let go. */
export const useTrimPreview = create<{ trims: GarmentTrims | null }>(() => ({ trims: null }))
