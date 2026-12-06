import type { SupabaseClient } from '@supabase/supabase-js'

import { validateImage } from '../image-validate.ts'
import { apiError, apiErrorFromDatabase } from './contract.ts'

/**
 * Draft thumbnails (5 Dec, collaborator point 13): a small 3D front still
 * of the owner's own design, for their My Studio card. Private to the
 * owner and never published, so it skips the asset pipeline and moderation
 * (`20261205090000_flp_design_thumbnails.sql`).
 *
 * - `GET /designs/:id/thumbnail`: the stored still's version and a URL
 *   signed as the owner, or nulls when there is none yet.
 * - `POST /designs/:id/thumbnail` `{ seq, data }`: stores a 240×260 WebP
 *   or PNG (base64) as version `seq`'s still. A still older than the one
 *   stored is accepted and dropped (`saved: false`).
 */

export const DRAFT_THUMBNAIL = {
  width: 240,
  height: 260,
  /** A 240×260 still is a few KB to a few tens of KB; this only stops abuse. */
  maxBytes: 262_144,
  /** Cards cache a still for a page session; an hour outlasts most. */
  readUrlSeconds: 3600,
} as const

export type DraftThumbnailResponse = {
  /** The version the still shows, or null when none is stored. */
  seq: number | null
  url: string | null
  expiresIn: number
}

export type SaveDraftThumbnailResponse = { seq: number; saved: boolean }

type ThumbnailMime = 'image/webp' | 'image/png'

const BUCKET = 'design-assets'

const u32le = (bytes: Uint8Array, at: number) =>
  (bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24)) >>> 0
const u24le = (bytes: Uint8Array, at: number) => bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16)
const fourCC = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

/**
 * A still WebP's size, read from its first chunk, or null when the bytes
 * are not a complete, single-frame WebP. Covers what browsers encode from
 * a canvas: lossy (`VP8 `), lossless (`VP8L`) and extended (`VP8X`).
 */
export function webpSize({ bytes }: { bytes: Uint8Array }): { width: number; height: number; length: number } | null {
  if (bytes.length < 30 || fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'WEBP') {
    return null
  }

  const length = u32le(bytes, 4) + 8

  if (length > bytes.length || length < 30) {
    return null
  }

  const chunk = fourCC(bytes, 12)

  if (chunk === 'VP8 ') {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
      return null
    }

    return { width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff, height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff, length }
  }

  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) {
      return null
    }

    const [b0, b1, b2, b3] = [bytes[21]!, bytes[22]!, bytes[23]!, bytes[24]!]
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
      length,
    }
  }

  if (chunk === 'VP8X') {
    // Bit 1 of the flags: an animation.
    if ((bytes[20]! & 0x02) !== 0) {
      return null
    }

    return { width: 1 + u24le(bytes, 24), height: 1 + u24le(bytes, 27), length }
  }

  return null
}

function decodeBase64({ value }: { value: string }) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

/**
 * The still's checked bytes and type, or the reason it was refused. Only a
 * 240×260 WebP or PNG, at most `DRAFT_THUMBNAIL.maxBytes`.
 */
export async function checkDraftThumbnail({
  data,
}: {
  data: string
}): Promise<{ ok: true; bytes: Uint8Array; mimeType: ThumbnailMime } | { ok: false; message: string }> {
  let bytes: Uint8Array

  try {
    bytes = decodeBase64({ value: data })
  } catch {
    return { ok: false, message: 'expected base64 image data' }
  }

  if (bytes.length === 0 || bytes.length > DRAFT_THUMBNAIL.maxBytes) {
    return { ok: false, message: 'The thumbnail is too large' }
  }

  const sized = ({ width, height }: { width: number; height: number }) =>
    width === DRAFT_THUMBNAIL.width && height === DRAFT_THUMBNAIL.height
  const webp = webpSize({ bytes })

  if (webp) {
    return sized(webp)
      ? { ok: true, bytes: bytes.slice(0, webp.length), mimeType: 'image/webp' }
      : { ok: false, message: `The thumbnail must be ${DRAFT_THUMBNAIL.width}×${DRAFT_THUMBNAIL.height} pixels` }
  }

  const checked = await validateImage({ bytes })

  if (!checked.ok || checked.image.mimeType !== 'image/png') {
    return { ok: false, message: 'The thumbnail must be a WebP or PNG image' }
  }

  return sized(checked.image)
    ? { ok: true, bytes: checked.image.bytes, mimeType: 'image/png' }
    : { ok: false, message: `The thumbnail must be ${DRAFT_THUMBNAIL.width}×${DRAFT_THUMBNAIL.height} pixels` }
}

/** Where version `seq`'s still lives: under the design's own folder, so it goes with the design. */
export function draftThumbnailPath({
  ownerId,
  designId,
  seq,
  mimeType,
}: {
  ownerId: string
  designId: string
  seq: number
  mimeType: ThumbnailMime
}) {
  return `${ownerId}/${designId}/thumbs/v${seq}.${mimeType === 'image/webp' ? 'webp' : 'png'}`
}

type Respond = ({ status, body }: { status: number; body?: unknown }) => Response

const internal = (respond: Respond) =>
  respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })

const failed = (respond: Respond, error: ReturnType<typeof apiError>) => respond({ status: error.status, body: error.body })

export async function handleDesignThumbnail({
  request,
  body,
  admin,
  asUser,
  userId,
  designId,
  respond,
}: {
  request: Request
  /** The parsed JSON body of a POST. */
  body: unknown
  admin: SupabaseClient
  asUser: SupabaseClient
  userId: string
  designId: string
  respond: Respond
}) {
  if (request.method === 'GET') {
    const [{ data: design, error: designError }, { data: row, error: rowError }] = await Promise.all([
      asUser.from('designs').select('id').eq('id', designId).maybeSingle<{ id: string }>(),
      asUser
        .from('design_thumbnails')
        .select('version_seq, storage_path')
        .eq('design_id', designId)
        .maybeSingle<{ version_seq: number; storage_path: string }>(),
    ])

    if (designError) {
      console.error('flp thumbnail read failed', { code: designError.code })
      return internal(respond)
    }

    if (!design) {
      return failed(respond, apiError({ code: 'not_found', message: 'Design not found' }))
    }

    const none: DraftThumbnailResponse = { seq: null, url: null, expiresIn: 0 }

    // No still is never an error to a card: it draws its flat one (and an
    // environment whose migration hasn't run yet still lists quickly).
    if (rowError) {
      console.error('flp thumbnail read failed', { code: rowError.code })
      return respond({ status: 200, body: none })
    }

    if (!row) {
      return respond({ status: 200, body: none })
    }

    // Signed as the owner, so the bucket's owner-prefix policy applies too.
    const { data: signed, error: signError } = await asUser.storage
      .from(BUCKET)
      .createSignedUrl(row.storage_path, DRAFT_THUMBNAIL.readUrlSeconds)

    if (signError || !signed) {
      // A missing file is no thumbnail: the card falls back to its flat still.
      console.error('flp thumbnail sign failed', { message: signError?.message })
      return respond({ status: 200, body: none })
    }

    const found: DraftThumbnailResponse = {
      seq: row.version_seq,
      url: signed.signedUrl,
      expiresIn: DRAFT_THUMBNAIL.readUrlSeconds,
    }
    return respond({ status: 200, body: found })
  }

  if (request.method !== 'POST') {
    return respond({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const value = body as { seq?: unknown; data?: unknown } | null

  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).some((key) => key !== 'seq' && key !== 'data') ||
    !Number.isInteger(value.seq) ||
    (value.seq as number) < 1 ||
    typeof value.data !== 'string'
  ) {
    return failed(respond, apiError({ code: 'invalid', message: 'Send { seq, data }' }))
  }

  const seq = value.seq as number
  const { data: design, error: designError } = await asUser
    .from('designs')
    .select('id, owner_id')
    .eq('id', designId)
    .maybeSingle<{ id: string; owner_id: string }>()

  if (designError) {
    console.error('flp thumbnail design read failed', { code: designError.code })
    return internal(respond)
  }

  // A stranger is refused before the image is read.
  if (!design || design.owner_id !== userId) {
    return failed(respond, apiError({ code: 'not_found', message: 'Design not found' }))
  }

  const checked = await checkDraftThumbnail({ data: value.data as string })

  if (!checked.ok) {
    return failed(
      respond,
      apiError({ code: 'invalid', message: checked.message, issues: [{ path: '$.data', message: checked.message }] }),
    )
  }

  const storagePath = draftThumbnailPath({ ownerId: userId, designId, seq, mimeType: checked.mimeType })
  const stored = await admin.storage.from(BUCKET).upload(storagePath, checked.bytes, {
    contentType: checked.mimeType,
    upsert: true,
  })

  if (stored.error) {
    console.error('flp thumbnail upload failed', { message: stored.error.message })
    return internal(respond)
  }

  const { data: saved, error } = await admin
    .rpc('flp_save_design_thumbnail', {
      p_owner_id: userId,
      p_design_id: designId,
      p_seq: seq,
      p_storage_path: storagePath,
    })
    .single<{ saved: boolean; previous_path: string | null }>()

  if (error) {
    // The file is not pointed at; remove it rather than leave it behind.
    await admin.storage.from(BUCKET).remove([storagePath])
    const mapped = apiErrorFromDatabase({ code: error.code, message: error.message, details: error.details })

    if (mapped) {
      return failed(respond, mapped)
    }

    console.error('flp write failed', { fn: 'flp_save_design_thumbnail', code: error.code })
    return internal(respond)
  }

  // A newer still stays; this one, and any file the row moved off, go.
  const stale = saved.saved ? saved.previous_path : storagePath

  if (stale) {
    const removed = await admin.storage.from(BUCKET).remove([stale])

    if (removed.error) {
      console.error('flp thumbnail cleanup failed', { designId })
    }
  }

  const response: SaveDraftThumbnailResponse = { seq, saved: saved.saved }
  return respond({ status: 200, body: response })
}
