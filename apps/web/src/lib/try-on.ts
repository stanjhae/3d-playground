/**
 * Preview & Publish shows a chosen avatar wearing the garment: the tee, or
 * any garment with a real model (its frame says where it sits on the body).
 * Shared by the studio scene and publishing, which photographs the figure
 * wearing it (published looks).
 *
 * Not a Pattern design (beta audit, 10 Dec): its drape is simulated once, on
 * the drape body (`cloth/colliders.ts`), and stored; on a figure it was never
 * draped on it read as a stiff shell, its hem torn where the figure's body
 * crossed it, the same on every figure. Until each figure gets its own drape
 * it is shown, shot and published on its own (`PATTERN_FIGURE_NOTE`).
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
  return createStep === 'share' && Boolean(avatarId) && !avatarHidden && !document.pattern && (garmentId === 'tee' || Boolean(document.modelFrame))
}

/** What the Avatar panel and the virtual shoot say for a Pattern design (`isTryOn`). */
export const PATTERN_FIGURE_NOTE = 'Pattern designs are shown on their own for now: their drape is simulated on one standard body, not on each figure.'
