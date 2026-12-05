import { call } from './client.ts'
import type { DraftThumbnailResponse, SaveDraftThumbnailResponse } from './thumbnail.ts'

/**
 * Browser calls for a design's private 3D card still. Kept apart from
 * `thumbnail.ts`, which the API server loads: `client.ts` reads the
 * browser's Supabase settings on import.
 */
const thumbnailPath = ({ designId }: { designId: string }) => `designs/${encodeURIComponent(designId)}/thumbnail`

export function getDraftThumbnail({ designId, fetchImpl }: { designId: string; fetchImpl?: typeof fetch }) {
  return call<DraftThumbnailResponse>({ path: thumbnailPath({ designId }), fetchImpl })
}

/** Stores `data` (base64 WebP or PNG, 240×260) as version `seq`'s still. */
export function saveDraftThumbnail({
  designId,
  seq,
  data,
  fetchImpl,
}: {
  designId: string
  seq: number
  data: string
  fetchImpl?: typeof fetch
}) {
  return call<SaveDraftThumbnailResponse>({ path: thumbnailPath({ designId }), method: 'POST', body: { seq, data }, fetchImpl })
}

const uploads = new Map<string, Promise<unknown>>()
const storedListeners = new Set<({ designId }: { designId: string }) => void>()

/**
 * Stores a still and tells My Studio once it lands. Leaving the studio
 * mid-upload is common (the still is taken as the save goes quiet), so a
 * card opened meanwhile waits for it (`thumbnailUploadSettled`) instead of
 * caching the older picture for the page session.
 */
export function uploadDraftThumbnail({ designId, seq, data }: { designId: string; seq: number; data: string }) {
  const upload = saveDraftThumbnail({ designId, seq, data }).then((result) => {
    if (result.ok && result.data.saved) {
      for (const listener of storedListeners) {
        listener({ designId })
      }
    }

    return result
  })
  const tracked: Promise<unknown> = upload.catch(() => undefined).finally(() => {
    if (uploads.get(designId) === tracked) {
      uploads.delete(designId)
    }
  })
  uploads.set(designId, tracked)
  return upload
}

/** Resolves once no upload of this design's still is under way. */
export async function thumbnailUploadSettled({ designId }: { designId: string }) {
  await uploads.get(designId)
}

/** Called each time a design's still is stored; returns a stop function. */
export function onDraftThumbnailStored(listener: ({ designId }: { designId: string }) => void) {
  storedListeners.add(listener)
  return () => {
    storedListeners.delete(listener)
  }
}
