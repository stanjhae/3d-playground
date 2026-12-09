import { accountGuard } from './auth/session-store.ts'
import { type CanonicalDocument, layerAssetId, panelIdsOf } from './canonical-document.ts'
import { customFabricAssetReferences } from './fabric-import/custom-fabric.ts'
import { assetReadUrl, uploadAsset } from './flp-api/assets.ts'
import type { FlpResult } from './flp-api/client.ts'
import { isLibraryAssetId } from './library-assets.ts'

/**
 * Editor side of uploads (S01 #170). Documents hold only asset ids; the
 * renderer draws same-origin bytes, so each ready asset's short-lived
 * signed URL is fetched once and handed to the engine as an object URL
 * (it never expires mid-session and never taints the paint canvas).
 */

export type PlacedUpload = {
  assetId: string
  /** Natural width / height. */
  aspect: number
  src: string
}

async function objectUrl({
  readUrl,
  fetchImpl,
  createUrl,
}: {
  readUrl: string
  fetchImpl: typeof fetch
  createUrl: (blob: Blob) => string
}) {
  try {
    const response = await fetchImpl(readUrl)
    return response.ok ? createUrl(await response.blob()) : null
  } catch {
    return null
  }
}

/** Upload a file and return what the studio needs to place it. */
export async function uploadForStudio({
  file,
  fetchImpl = fetch,
  createUrl = (blob) => URL.createObjectURL(blob),
  revokeUrl = (url) => URL.revokeObjectURL(url),
}: {
  file: Blob
  fetchImpl?: typeof fetch
  createUrl?: (blob: Blob) => string
  revokeUrl?: (url: string) => void
}): Promise<FlpResult<PlacedUpload>> {
  const stillSameAccount = accountGuard()
  const uploaded = await uploadAsset({ file, fetchImpl })

  if (!uploaded.ok) {
    return uploaded
  }

  const src = await objectUrl({ readUrl: uploaded.data.readUrl, fetchImpl, createUrl })

  if (!stillSameAccount()) {
    // Nothing will draw it: let the bytes go.
    if (src) revokeUrl(src)
    return { ok: false, code: 'account-changed', message: 'Account changed' }
  }

  if (!src) {
    return { ok: false, code: 'network', message: 'The image uploaded but could not be shown. Try again.' }
  }

  return {
    ok: true,
    data: {
      assetId: uploaded.data.assetId,
      aspect: uploaded.data.width / Math.max(1, uploaded.data.height),
      src,
    },
  }
}

/**
 * An earlier upload made drawable again (the Uploads tray): its bytes are
 * fetched once from the signed URL, as for a fresh upload, without
 * uploading anything.
 */
export async function reuseUpload({
  upload,
  fetchImpl = fetch,
  createUrl = (blob) => URL.createObjectURL(blob),
  revokeUrl = (url) => URL.revokeObjectURL(url),
}: {
  upload: { assetId: string; width: number; height: number; readUrl: string }
  fetchImpl?: typeof fetch
  createUrl?: (blob: Blob) => string
  revokeUrl?: (url: string) => void
}): Promise<FlpResult<PlacedUpload>> {
  const stillSameAccount = accountGuard()
  const src = await objectUrl({ readUrl: upload.readUrl, fetchImpl, createUrl })

  if (!stillSameAccount()) {
    if (src) revokeUrl(src)
    return { ok: false, code: 'account-changed', message: 'Account changed' }
  }

  return src
    ? { ok: true, data: { assetId: upload.assetId, aspect: upload.width / Math.max(1, upload.height), src } }
    : { ok: false, code: 'network', message: 'That upload could not be loaded. Try again.' }
}

/**
 * Uploaded (non-library) asset ids a document draws: its images and, unless
 * `fabric` is false (a flat thumbnail never draws cloth), an imported
 * fabric's maps.
 */
export function uploadedAssetIds({ document, fabric = true }: { document: CanonicalDocument; fabric?: boolean }) {
  const ids = new Set<string>(fabric ? customFabricAssetReferences({ customFabric: document.base.customFabric }).map(({ assetId }) => assetId) : [])

  for (const panel of panelIdsOf({ document: document })) {
    for (const layer of document.panels[panel].layers) {
      const assetId = layerAssetId({ layer })

      if (assetId && !isLibraryAssetId({ assetId })) {
        ids.add(assetId)
      }
    }
  }

  return [...ids]
}

/** Resolve uploaded images of an opened cloud design to drawable sources. */
export async function resolveUploadedSources({
  document,
  known = {},
  fabric = true,
  fetchImpl = fetch,
  createUrl = (blob) => URL.createObjectURL(blob),
}: {
  document: CanonicalDocument
  known?: Record<string, string>
  /** Whether an imported fabric's maps are wanted too (`uploadedAssetIds`). */
  fabric?: boolean
  fetchImpl?: typeof fetch
  createUrl?: (blob: Blob) => string
}) {
  const sources: Record<string, string> = {}

  await Promise.all(
    uploadedAssetIds({ document, fabric })
      .filter((assetId) => !known[assetId])
      .map(async (assetId) => {
        const ready = await assetReadUrl({ assetId, fetchImpl })

        if (!ready.ok) {
          return
        }

        const src = await objectUrl({ readUrl: ready.data.readUrl, fetchImpl, createUrl })

        if (src) {
          sources[assetId] = src
        }
      }),
  )

  return sources
}
