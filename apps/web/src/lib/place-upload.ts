import { useEditorStore } from './editor-store'
import { isSafeLayerSrc } from './look-thumbnail'
import { CLOUD_UPLOAD_LIMITS, GUEST_UPLOAD_LIMITS, UPLOAD_MESSAGES, blobDataUrl, prepareUpload } from './prepare-upload'
import { uploadablePng } from './uploadable-png'
import { uploadForStudio } from './uploaded-images'

export type PlacedUpload =
  /** Placed on the open side. `note` says when it was made smaller to fit. */
  | { ok: true; note: string | null }
  /** Not placed; `message` is null when there is nothing to say (the account changed). */
  | { ok: false; message: string | null }

/**
 * One path for every picked, dropped or pasted image, wherever it arrives
 * (the Upload tool, a file dropped anywhere on the studio, the clipboard):
 * SVGs drawn to PNG, anything too big or of a type the store won't keep
 * redrawn to fit (prepare-upload), then a cloud design uploads it and a
 * guest's draft keeps it inline. The rights question is the caller's.
 */
export async function placeUpload({ file }: { file: File }): Promise<PlacedUpload> {
  const cloudDesign = useEditorStore.getState().cloud !== null
  // Worded like every other refusal on a cloud design.
  const refusal = (message: string) => ({ ok: false as const, message: cloudDesign ? `Upload failed: ${message}` : message })
  const drawn = await uploadablePng({ file })

  if (!drawn.ok) {
    return refusal(drawn.message)
  }

  const prepared = await prepareUpload({
    file: drawn.file,
    name: file.name,
    limits: cloudDesign ? CLOUD_UPLOAD_LIMITS : GUEST_UPLOAD_LIMITS,
  })

  if (!prepared.ok) {
    return refusal(prepared.message)
  }

  const note = prepared.resized ? `Made smaller to fit: ${prepared.width} × ${prepared.height} px.` : null

  // A cloud design stores only finalized uploads (S01 #170): upload first,
  // then place the ready asset.
  if (cloudDesign) {
    const result = await uploadForStudio({ file: prepared.file })

    if (result.ok) {
      useEditorStore.getState().addUploadedImage(result.data)
      return { ok: true, note }
    }

    return { ok: false, message: result.code === 'account-changed' ? null : `Upload failed: ${result.message}` }
  }

  const src = await blobDataUrl({ blob: prepared.file })

  if (!src || !isSafeLayerSrc({ src })) {
    return { ok: false, message: UPLOAD_MESSAGES.tooBig }
  }

  useEditorStore.getState().addGraphic({ src, aspect: prepared.width / Math.max(1, prepared.height) })
  return { ok: true, note }
}
