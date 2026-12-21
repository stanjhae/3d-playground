import { FIGURE_DRAPE } from './figure-drape-flag.ts'

/**
 * Preview & Publish shows a chosen avatar wearing the garment: the tee, or
 * any garment with a real model (its frame says where it sits on the body).
 * Shared by the studio scene and publishing, which photographs the figure
 * wearing it (published looks).
 *
 * A Pattern design is draped on the figure's own body (`FIGURE_DRAPE`): the
 * standard drape (`cloth/colliders.ts`) on a figure it was never draped on
 * read as a stiff shell, its hem torn where the figure's body crossed it, the
 * same on every figure (beta audit, 10 Dec). With the flag off it is shown,
 * shot and published on its own.
 */
export function isTryOn({
  createStep,
  avatarId,
  avatarHidden,
  garmentId,
  document,
}: {
  createStep: string
  avatarId: string | null
  avatarHidden: boolean
  garmentId: string
  document: { modelFrame?: unknown; pattern?: unknown }
}) {
  return createStep === 'share' && Boolean(avatarId) && !avatarHidden && isTryOnAvailable({ garmentId, document })
}

/**
 * Whether this design can be worn on a figure at all, whatever is picked:
 * the tee, a garment with a real model, or (unless `FIGURE_DRAPE` is off) a Pattern
 * design. Where it can't, the Avatar panel says so and offers no figure or size to pick
 * (client on a 392 px phone, 19 Dec: picks that changed nothing); a figure
 * already saved with the design is kept.
 */
export function isTryOnAvailable({ garmentId, document }: { garmentId: string; document: { modelFrame?: unknown; pattern?: unknown } }) {
  return document.pattern ? FIGURE_DRAPE : (garmentId === 'tee' || Boolean(document.modelFrame))
}

/** The Avatar panel's line for a Pattern design: what trying it on shows. */
export const PATTERN_FIGURE_NOTE = 'Your pattern is draped on the figure you pick, at the size its pieces are cut.'

/** The Avatar panel's first line where `isTryOnAvailable` is false: why there's no figure, and what still works. */
export const TRY_ON_UNAVAILABLE_NOTE =
  "Figures and sizes aren't ready for this design yet, so it's shown on a standard form; you can still publish it as it is."
