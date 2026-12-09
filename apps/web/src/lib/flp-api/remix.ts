import type { SupabaseClient } from '@supabase/supabase-js'

import {
  type ApiError,
  type PublicationLicence,
  type RemixInfo,
  type VersionResponse,
  apiError,
  apiErrorFromDatabase,
  isPublicationLicence,
  parseRemixRequest,
  prepareContent,
} from './contract.ts'
import { withCopiedFabricMaps } from '../fabric-import/custom-fabric.ts'
import { findPublication } from './publication.ts'
import { publishedContent } from './public-scene.ts'

/**
 * Remixing: a signed-in visitor copies a published design into their own
 * studio as a new private draft that keeps credit to the original
 * (`20261203100000_flp_remix.sql`).
 *
 * - `GET /public/:slug/remix` — anonymous: whether the designer allows
 *   remixes, what this design was remixed from (while that is public) and
 *   its published remixes.
 * - `POST /public/:slug/remix` `{ mutationKey, seq }` — signed in: copies
 *   published version `seq`, and only that. What is copied is exactly what
 *   the share page's 3D view already shows a stranger (`publicSceneDocument`):
 *   visible layers, without the designer's layer names and locks. Never a
 *   draft, the history or hidden layers.
 *
 * Uploaded images are private to their owner (RLS and the bucket's owner
 * prefix), so a reference to the original's image would not draw for the
 * remixer. Each one the copy draws is copied byte for byte under the
 * remixer's own prefix as their own ready upload, with an id derived from
 * the request's key, so a retry reuses the same copies. The database
 * re-checks that each source is the designer's own ready upload and counts
 * the copies against the remixer's 100 MB quota; their designs count
 * against the 20-design limit.
 */

const ASSET_BUCKET = 'design-assets'

type Respond = (args: { status: number; body?: unknown }) => Response

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

function refuse({ respond, error }: { respond: Respond; error: ApiError }) {
  return respond({ status: error.status, body: error.body })
}

const unavailable = () => apiError({ code: 'not_found', message: 'This design is not available' })
const internal = () => ({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })

async function sha256Hex({ text }: { text: string }) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The copy's id for one of the original's images: the same for a retry of
 * the same remix, different for anyone else's. Hex never spells the
 * `asset_lib_` library prefix.
 */
export async function remixAssetId({
  ownerId,
  mutationKey,
  sourceId,
}: {
  ownerId: string
  mutationKey: string
  sourceId: string
}) {
  return `asset_${(await sha256Hex({ text: `remix:${ownerId}:${mutationKey}:${sourceId}` })).slice(0, 32)}`
}

/** The document with each uploaded image (and imported fabric map) id swapped for its copy's; library art is kept. */
export function withCopiedAssets({ document, copies }: { document: Json; copies: ReadonlyMap<string, string> }): Json {
  const panels = isRecord(document.panels) ? document.panels : {}

  return {
    ...document,
    // An imported fabric's maps are copied like the images.
    ...(isRecord(document.base) ? { base: withCopiedFabricMaps({ base: document.base, copies }) } : {}),
    panels: Object.fromEntries(
      Object.entries(panels).map(([panelId, panel]) => {
        if (!isRecord(panel) || !Array.isArray(panel.layers)) {
          return [panelId, panel]
        }

        const layers = panel.layers.map((layer: unknown) => {
          if (!isRecord(layer)) {
            return layer
          }

          if (layer.kind === 'image' && typeof layer.assetId === 'string' && copies.has(layer.assetId)) {
            return { ...layer, assetId: copies.get(layer.assetId) }
          }

          if (
            layer.kind === 'fill' &&
            isRecord(layer.source) &&
            typeof layer.source.assetId === 'string' &&
            copies.has(layer.source.assetId)
          ) {
            return { ...layer, source: { ...layer.source, assetId: copies.get(layer.source.assetId) } }
          }

          return layer
        })

        return [panelId, { ...panel, layers }]
      }),
    ),
  }
}

/** GET /public/:slug/remix — anonymous. */
export async function readRemixInfo({
  admin,
  slug,
  respond,
}: {
  admin: SupabaseClient
  slug: string
  respond: Respond
}) {
  const { data, error } = await admin.rpc('flp_publication_remixes', { p_slug: slug })

  if (error) {
    console.error('flp remix info failed', { code: error.code })
    return respond(internal())
  }

  if (!isRecord(data)) {
    return refuse({ respond, error: unavailable() })
  }

  const body: RemixInfo = {
    allowRemix: data.allowRemix === true,
    remixOf: (data.remixOf as RemixInfo['remixOf']) ?? null,
    count: Number(data.count) || 0,
    remixes: Array.isArray(data.remixes) ? (data.remixes as RemixInfo['remixes']) : [],
  }
  return respond({ status: 200, body })
}

/** POST /public/:slug/remix — the caller's new draft (201, as a create). */
export async function remixPublication({
  admin,
  userId,
  slug,
  value,
  respond,
}: {
  admin: SupabaseClient
  userId: string
  slug: string
  value: unknown
  respond: Respond
}) {
  const parsed = parseRemixRequest({ value })

  if (!parsed.ok) {
    return refuse({ respond, error: parsed.error })
  }

  const { mutationKey, seq } = parsed.request
  const published = await findPublication({ admin, slug })

  if (!published) {
    return refuse({ respond, error: unavailable() })
  }

  // The page was open on a version the designer has since replaced: the
  // visitor gets what they saw or nothing, never a version they didn't see.
  if (published.seq !== seq) {
    return refuse({
      respond,
      error: apiError({ code: 'conflict', message: 'The designer has updated this design. Reload the page to remix the latest version.' }),
    })
  }

  const { data: publication, error: publicationError } = await admin
    .from('publications')
    .select('allow_remix, owner_id')
    .eq('slug', slug)
    .maybeSingle<{ allow_remix: boolean; owner_id: string }>()

  if (publicationError || !publication) {
    console.error('flp remix read failed', { code: publicationError?.code })
    return respond(internal())
  }

  if (!publication.allow_remix) {
    return refuse({ respond, error: apiError({ code: 'remix_off', message: 'The designer hasn’t allowed remixes of this design.' }) })
  }

  const scene = await publishedContent({ admin, published })

  if (!scene) {
    return refuse({ respond, error: unavailable() })
  }

  const copies = new Map<string, string>()

  for (const sourceId of scene.assetIds) {
    copies.set(sourceId, await remixAssetId({ ownerId: userId, mutationKey, sourceId }))
  }

  const prepared = await prepareContent({ value: withCopiedAssets({ document: scene.document, copies }) })

  if (!prepared.ok) {
    // A published version the current app can't store again (an old template).
    console.error('flp remix content invalid', { slug })
    return refuse({
      respond,
      error: apiError({ code: 'invalid', message: 'This design can’t be remixed with this version of the app.' }),
    })
  }

  const bucket = admin.storage.from(ASSET_BUCKET)
  const copied: string[] = []

  if (copies.size > 0) {
    const { data: sources, error } = await admin
      .from('assets')
      .select('id, storage_path')
      .eq('owner_id', publication.owner_id)
      .eq('status', 'ready')
      .in('id', [...copies.keys()])

    if (error) {
      console.error('flp remix asset read failed', { code: error.code })
      return respond(internal())
    }

    const paths = new Map((sources ?? []).map((row) => [row.id as string, row.storage_path as string | null]))

    for (const [sourceId, copyId] of copies) {
      const from = paths.get(sourceId)

      if (!from) {
        return refuse({ respond, error: apiError({ code: 'not_found', message: 'An image in this design is no longer available' }) })
      }

      const to = `${userId}/${copyId}/normalized`
      const { error: copyError } = await bucket.copy(from, to)

      // A retry of the same remix finds its copy already there.
      if (copyError && !/exist/i.test(copyError.message)) {
        console.error('flp remix asset copy failed', { message: copyError.message })
        await removeCopies({ admin, paths: copied })
        return respond(internal())
      }

      if (!copyError) {
        copied.push(to)
      }
    }
  }

  const { data, error } = await admin
    .rpc('flp_remix_publication', {
      p_owner_id: userId,
      p_slug: slug,
      p_seq: seq,
      p_mutation_key: mutationKey,
      p_content: prepared.prepared.content,
      p_content_hash: prepared.prepared.contentHash,
      p_assets: [...copies].map(([from, to]) => ({ from, to })),
    })
    .single<{
      design_id: string
      seq: number
      kind: VersionResponse['kind']
      content_hash: VersionResponse['contentHash']
      restored_from_seq: number | null
      created_at: string
    }>()

  if (error) {
    // Nothing points at the copies now; they are not kept.
    await removeCopies({ admin, paths: copied })
    const mapped = apiErrorFromDatabase({ code: error.code, message: error.message, details: error.details })

    if (!mapped) {
      console.error('flp remix failed', { code: error.code, message: error.message })
      return respond(internal())
    }

    return refuse({ respond, error: mapped })
  }

  const body: VersionResponse = {
    designId: data.design_id,
    seq: data.seq,
    kind: data.kind,
    contentHash: data.content_hash,
    restoredFromSeq: data.restored_from_seq,
    createdAt: data.created_at,
  }
  return respond({ status: 201, body })
}

async function removeCopies({ admin, paths }: { admin: SupabaseClient; paths: string[] }) {
  if (paths.length > 0) {
    await admin.storage.from(ASSET_BUCKET).remove(paths).then(
      () => undefined,
      () => undefined,
    )
  }
}

/**
 * The freest licence a remix may be published under: its source's licence
 * while that is live, else all rights reserved (`flp_remix_licence_cap`).
 * A failed read answers all rights reserved: the review then offers less,
 * never more, and the database checks again on publish.
 */
export async function remixLicenceCap({ admin, designId }: { admin: SupabaseClient; designId: string }): Promise<PublicationLicence> {
  const { data, error } = await admin.rpc('flp_remix_licence_cap', { p_design_id: designId })

  if (error) {
    console.error('flp remix licence cap failed', { code: error.code })
  }

  return isPublicationLicence(data) ? data : 'all_rights_reserved'
}

/**
 * The credit a remix shows in its owner's studio: the original while it is
 * public, else null (`GET /designs/:id`).
 */
export async function remixCredit({ admin, slug }: { admin: SupabaseClient; slug: string | null }) {
  if (!slug) {
    return null
  }

  const { data, error } = await admin.rpc('flp_remix_credit', { p_slug: slug }).maybeSingle<{
    slug: string
    title: string
    display_name: string | null
  }>()

  if (error) {
    console.error('flp remix credit failed', { code: error.code })
    return null
  }

  return data ? { slug: data.slug, title: data.title, displayName: data.display_name } : null
}
