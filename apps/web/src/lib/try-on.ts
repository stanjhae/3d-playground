import { FIGURE_DRAPE } from './figure-drape-flag.ts'

/**
 * Preview & Publish shows a chosen avatar wearing the garment: the tee, or
 * any garment with a real model (its frame says where it sits on the body).
 * Shared by the studio scene and publishing, which photographs the figure
 * wearing it (published looks).
 *
 * A Pattern design only with `FIGURE_DRAPE`, which drapes it on the figure's
 * own body. Its stored drape is of the standard drape body
 * (`cloth/colliders.ts`): on a figure it was never draped on it read as a
 * stiff shell, its hem torn where the figure's body crossed it, the same on
 * every figure (beta audit, 10 Dec). Without the flag it is shown, shot and
 * published on its own (`PATTERN_FIGURE_NOTE`).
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
 * the tee, a garment with a real model, or (with `FIGURE_DRAPE`) a Pattern design. Where
 * it can't, the Avatar panel says so and offers no figure or size to pick
 * (client on a 392 px phone, 19 Dec: picks that changed nothing); a figure
 * already saved with the design is kept.
 */
export function isTryOnAvailable({ garmentId, document }: { garmentId: string; document: { modelFrame?: unknown; pattern?: unknown } }) {
  return document.pattern ? FIGURE_DRAPE : (garmentId === 'tee' || Boolean(document.modelFrame))
}

/** What the Avatar panel and the virtual shoot say for a Pattern design (`isTryOn`). */
export const PATTERN_FIGURE_NOTE = 'Pattern designs are shown on their own for now: their drape is simulated on one standard body, not on each figure.'

/** The Avatar panel's first line where `isTryOnAvailable` is false: why there's no figure, and what still works. */
export const TRY_ON_UNAVAILABLE_NOTE =
  "Figures and sizes aren't ready for this design yet, so it's shown on a standard form; you can still publish it as it is."
