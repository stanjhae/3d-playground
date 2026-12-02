/**
 * Preview & Publish shows a chosen avatar wearing the garment: the tee, or
 * any garment with a real model (its frame says where it sits on the body).
 * Shared by the studio scene and publishing, which photographs the figure
 * wearing it (published looks).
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
  document: { modelFrame?: unknown }
}) {
  return createStep === 'share' && Boolean(avatarId) && !avatarHidden && (garmentId === 'tee' || Boolean(document.modelFrame))
}
