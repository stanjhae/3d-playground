import { DRAPE_ENGINE_LATEST, SOLVER_VERSION } from '../cloth/solver.ts'
import type { CanonicalPattern } from '../pattern/pattern-document.ts'
import { hashPattern } from '../pattern/pattern-hash.ts'
import { hasReadyMesh } from './pattern-meshes.ts'
import { publicImageEdgeHeaders } from './edge-cache.ts'
import type { SupabaseClient } from '@supabase/supabase-js'

import { validateImage } from '../image-validate.ts'
import {
  SHARE_CARD,
  SHARE_CARD_KIND,
  isShareCardFingerprint,
  shareCardFileName,
  shareCardFingerprint,
  shareCardOfPath,
} from '../share-card.ts'
import { publicColourways } from '../colourways.ts'
import { garmentOfTemplate, READABLE_TEMPLATE_IDS, templateForGarment } from '../template-manifest.ts'
import { type MatchupRecord, orderedPair, pickComparison } from './compare.ts'
import { BOARD_WINDOWS, type BoardWindow, handleFromPath } from './contract.ts'
import {
  BASE_PUBLIC_RENDER_KINDS,
  COLOURWAY_BACK_RENDER_KINDS,
  COLOURWAY_RENDER_KINDS,
  EXTRA_RENDER_KINDS,
  LOOK_RENDER_KINDS,
  PUBLIC_RENDER_KINDS,
  colourwayBackRenderKind,
  colourwayRenderKind,
} from './render-kinds.mjs'
import { isPublicationSlug } from '../publication-slug.ts'
import { STILL_RENDERER_VERSION, isStillVersion, picturesOutdated, stillSupersedes } from '../still-version.ts'
import {
  type ApiError,
  type PublicationLicence,
  type PublicationResponse,
  type PublicationStatus,
  type PublishResponse,
  apiError,
  apiErrorFromDatabase,
  isLivePublication,
  isPublicationLicence,
  parsePublishVersionRequest,
} from './contract.ts'

/**
 * Publication (FLP P01–P05, #179–#183).
 *
 * - Renders: the studio captures the exact saved version (front, three-
 *   quarter, back and both sleeves); the server validates the bytes and
 *   stores them privately under `<owner>/<design>/v<seq>/<kind>.jpg`.
 * - Publish: only a version whose five views are ready; the pointer moves
 *   atomically in `flp_publish_version`, and the slug survives republish.
 * - Published looks: a design with a figure or colourways adds pictures of
 *   them (`EXTRA_RENDER_KINDS`), each optional and only for what the saved
 *   version offers; older publications have none and are unchanged.
 * - Share card: after publishing, the studio stores a 1200×630 link-preview
 *   card for the live publication (`share-card.ts`), as the version's `og`
 *   render. Unlike the views it is replaced on every publish.
 * - Public read: anonymous, returns only title, display name and our own
 *   seq-pinned image URLs, and only while published. Never the stored
 *   document, history or owner (signed storage URLs would leak the owner
 *   ID in the path). The share page's 3D view reads a pared-down document
 *   through its own route (`public-scene.ts`). Unpublish makes it 404 at once, and nothing public is cached
 *   (#183), so no copy outlives the publication.
 * - Link-only: status `unlisted` is live at its share link exactly like
 *   `published`, but every listing (Vote, Ranking, profile, matchups,
 *   remix) reads only `published`, so it appears in none of them.
 */

// The view lists live in render-kinds.mjs, shared with the backup scripts.
export {
  BASE_PUBLIC_RENDER_KINDS,
  COLOURWAY_BACK_RENDER_KINDS,
  COLOURWAY_RENDER_KINDS,
  EXTRA_RENDER_KINDS,
  LOOK_RENDER_KINDS,
  PUBLIC_RENDER_KINDS,
  colourwayBackRenderKind,
  colourwayRenderKind,
}

export type PublicRenderKind = (typeof PUBLIC_RENDER_KINDS)[number]
export type BasePublicRenderKind = (typeof BASE_PUBLIC_RENDER_KINDS)[number]
export type SleeveRenderKind = Exclude<PublicRenderKind, BasePublicRenderKind>
/** The on-figure and colourway pictures a version has only when its design does. */
export type ExtraRenderKind = (typeof EXTRA_RENDER_KINDS)[number]
/** Every picture an upload may carry: the five views, then any extras. */
export type UploadRenderKind = PublicRenderKind | ExtraRenderKind

/** The most pictures one upload carries: the five views and every extra. */
export const MAX_RENDER_UPLOAD = PUBLIC_RENDER_KINDS.length + EXTRA_RENDER_KINDS.length

/** Public views and pages are never cached, so unpublishing is instant (#183). */
export const PUBLIC_CACHE_CONTROL = 'no-store'
/** Public-by-link isn't a directory (PRD section 10). */
export const PUBLIC_ROBOTS = 'noindex'

export type PublicColourway = { id: string; name: string; cloth: `#${string}` }

const BUCKET = 'design-assets'

export type PublicDesign = {
  slug: string
  title: string
  displayName: string | null
  seq: number
  publishedAt: string
  /** The garment the published version was made on (`garments.ts`). */
  garmentId: string
  /**
   * Our image URLs; the sleeves only when that version has them, and the
   * on-figure and colourway pictures only when it was published with them.
   */
  renders: Record<BasePublicRenderKind, string> & Partial<Record<SleeveRenderKind | ExtraRenderKind, string>>
  /** The colourways the version offers, first the design as drawn; left out when it has none. */
  colourways?: PublicColourway[]
  /** The designer's handle while their profile is public (`/u/:handle`); left out otherwise. */
  ownerHandle?: string
  /** Shared by link only: listed nowhere, so no voting, comments or remix. Left out when public. */
  linkOnly?: true
  /** What the designer lets others do with it; the page credits them with it (`licence-credit.ts`). */
  licence: PublicationLicence
}

export type OwnerPublication = PublicationResponse & {
  displayName: string | null
  /** Whether signed-in visitors may remix it (chosen when publishing). */
  allowRemix: boolean
  /** What others may do with it (chosen when publishing); exports credit it. */
  licence: PublicationLicence
  rendersReadyForHead: boolean
  /** The title it was published under, which its share card must show. */
  title?: string | null
  /**
   * Whether the live publication's pictures were drawn by an older studio
   * than this one (`still-version.ts`), so its owner is offered a refresh.
   * Left out by a server from before it was recorded.
   */
  picturesOutdated?: boolean
}

type Respond = (args: { status: number; body?: unknown }) => Response

function decodeBase64({ value }: { value: string }) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

const UPLOAD_RENDER_KINDS: readonly string[] = [...PUBLIC_RENDER_KINDS, ...EXTRA_RENDER_KINDS]

function isRenderKind(value: unknown): value is UploadRenderKind {
  return typeof value === 'string' && UPLOAD_RENDER_KINDS.includes(value)
}

/** What drew a set of views (C2): the garment template and the atlas compiler. */
export type RenderBuildStamp = {
  templateId: string | null
  templateVersion: number | null
  compilerVersion: number | null
}

const STAMP_FIELDS = ['templateVersion', 'compilerVersion'] as const
const STAMP_KEYS: readonly string[] = [...STAMP_FIELDS, 'templateId', 'stillVersion']

function isStampVersion(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1000
}

/**
 * Parse `{ seq, renders: [{ kind, data }], templateVersion?, compilerVersion? }`
 * strictly. The stamp is optional so a studio tab opened before C2 can still
 * publish; its views are stored unstamped. The five views are required; the
 * on-figure and colourway pictures are optional (a tab opened before them
 * sends none), so an upload carries 5 to `MAX_RENDER_UPLOAD` pictures.
 * `stillVersion` is the studio look that drew them (`still-version.ts`); one
 * newer than this server knows is refused, so a picture can't claim to be
 * from a studio that doesn't exist yet and dodge the next refresh.
 */
export function parseRenderUpload({ value }: { value: unknown }):
  | {
      ok: true
      seq: number
      renders: Array<{ kind: UploadRenderKind; data: string }>
      stamp: RenderBuildStamp
      stillVersion: number | null
    }
  | { ok: false; error: ApiError } {
  const invalid = (path: string, message: string) => ({
    ok: false as const,
    error: apiError({ code: 'invalid', message: 'Request is invalid', issues: [{ path, message }] }),
  })

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid('$', 'expected an object')
  }

  const record = value as Record<string, unknown>

  for (const key of Object.keys(record)) {
    if (key !== 'seq' && key !== 'renders' && !STAMP_KEYS.includes(key)) {
      return invalid(`$.${key}`, 'unknown field')
    }
  }

  for (const key of STAMP_FIELDS) {
    if (record[key] !== undefined && !isStampVersion(record[key])) {
      return invalid(`$.${key}`, 'expected a version number')
    }
  }

  if (
    record.stillVersion !== undefined &&
    !(isStillVersion(record.stillVersion) && record.stillVersion <= STILL_RENDERER_VERSION)
  ) {
    return invalid('$.stillVersion', `expected a studio version up to ${STILL_RENDERER_VERSION}`)
  }

  if (record.templateId !== undefined && !(typeof record.templateId === 'string' && READABLE_TEMPLATE_IDS.includes(record.templateId))) {
    return invalid('$.templateId', 'expected a known garment template')
  }

  if (!Number.isInteger(record.seq) || (record.seq as number) < 1) {
    return invalid('$.seq', 'expected a version number')
  }

  if (
    !Array.isArray(record.renders) ||
    record.renders.length < PUBLIC_RENDER_KINDS.length ||
    record.renders.length > MAX_RENDER_UPLOAD
  ) {
    return invalid('$.renders', `expected ${PUBLIC_RENDER_KINDS.length} to ${MAX_RENDER_UPLOAD} renders`)
  }

  const renders: Array<{ kind: UploadRenderKind; data: string }> = []

  for (const [index, render] of record.renders.entries()) {
    const entry = render as Record<string, unknown> | null

    if (!entry || !isRenderKind(entry.kind) || typeof entry.data !== 'string' || entry.data.length === 0) {
      return invalid(`$.renders[${index}]`, 'expected { kind, data }')
    }

    if (renders.some((existing) => existing.kind === entry.kind)) {
      return invalid(`$.renders[${index}].kind`, 'duplicate kind')
    }

    renders.push({ kind: entry.kind, data: entry.data })
  }

  const missing = PUBLIC_RENDER_KINDS.find((kind) => !renders.some((render) => render.kind === kind))

  if (missing) {
    return invalid('$.renders', `expected ${missing}`)
  }

  return {
    ok: true,
    seq: record.seq as number,
    renders,
    stamp: {
      templateId: (record.templateId as string | undefined) ?? null,
      templateVersion: (record.templateVersion as number | undefined) ?? null,
      compilerVersion: (record.compilerVersion as number | undefined) ?? null,
    },
    stillVersion: (record.stillVersion as number | undefined) ?? null,
  }
}

/** The 500 every route here answers when the database can't. */
const internalBody = { error: { code: 'internal', message: 'Something went wrong' } } as const

/**
 * The caller's design, null when they have none with this id, or `'failed'`
 * when the database didn't answer: a failed read isn't "not found".
 */
async function ownedDesign({ asUser, designId }: { asUser: SupabaseClient; designId: string }) {
  const { data, error } = await asUser
    .from('designs')
    .select('id, owner_id, head_seq, title')
    .eq('id', designId)
    .maybeSingle()

  if (error) {
    console.error('flp owned design read failed', { code: error.code })
    return 'failed' as const
  }

  return data as { id: string; owner_id: string; head_seq: number | null; title: string } | null
}

/**
 * The ready views of one version: where each is stored, and the hash
 * recorded for it at upload (P02 #180), from one read. Throws when the
 * database can't answer.
 */
async function readyRenders({
  client,
  designId,
  seq,
}: {
  client: SupabaseClient
  designId: string
  seq: number
}) {
  const { data, error } = await client
    .from('render_artifacts')
    .select('kind, storage_path, sha256')
    .eq('design_id', designId)
    .eq('version_seq', seq)
    .eq('status', 'ready')

  if (error) {
    throw new Error('render read failed', { cause: error })
  }

  const rows = data ?? []
  return {
    paths: new Map(rows.map((row) => [row.kind as string, row.storage_path as string])),
    hashes: new Map(rows.map((row) => [row.kind as string, row.sha256 as string])),
  }
}

async function readyRenderKinds(args: { client: SupabaseClient; designId: string; seq: number }) {
  return (await readyRenders(args)).paths
}

async function sha256Hex({ bytes }: { bytes: ArrayBuffer }) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The ready views of one version whose stored bytes still hash to the hash
 * recorded at upload, with where each is stored and the studio that drew
 * it. A view whose file is missing or changed isn't intact, so an upload
 * repairs it instead of keeping it (docs/backup-restore.md).
 */
async function intactRenders({ admin, designId, seq }: { admin: SupabaseClient; designId: string; seq: number }) {
  const { data, error } = await admin
    .from('render_artifacts')
    .select('kind, storage_path, sha256, still_version')
    .eq('design_id', designId)
    .eq('version_seq', seq)
    .eq('status', 'ready')

  if (error) {
    throw new Error('render read failed', { cause: error })
  }

  const intact = new Map<string, { storagePath: string; stillVersion: number | null }>()

  for (const row of data ?? []) {
    const stored = await admin.storage.from(BUCKET).download(row.storage_path as string)

    if (!stored.error && stored.data && (await sha256Hex({ bytes: await stored.data.arrayBuffer() })) === row.sha256) {
      intact.set(row.kind as string, {
        storagePath: row.storage_path as string,
        stillVersion: (row.still_version as number | null | undefined) ?? null,
      })
    }
  }

  return intact
}

const notFound = () => apiError({ code: 'not_found', message: 'Design not found' })

/**
 * The first extra picture the version doesn't offer, as an issue, or null:
 * a look without a figure, or a colourway past the version's last one.
 */
export function unofferedRender({
  renders,
  hasFigure,
  colourwayCount,
}: {
  renders: ReadonlyArray<{ kind: UploadRenderKind }>
  hasFigure: boolean
  colourwayCount: number
}) {
  for (const [index, render] of renders.entries()) {
    if ((LOOK_RENDER_KINDS as readonly string[]).includes(render.kind) && !hasFigure) {
      return { path: `$.renders[${index}].kind`, message: 'this version has no figure' }
    }

    const colourwayAt =
      Math.max(
        (COLOURWAY_RENDER_KINDS as readonly string[]).indexOf(render.kind),
        (COLOURWAY_BACK_RENDER_KINDS as readonly string[]).indexOf(render.kind),
      ) + 1

    if (colourwayAt > 0 && colourwayAt >= colourwayCount) {
      return { path: `$.renders[${index}].kind`, message: 'this version has no such colourway' }
    }
  }

  return null
}

/**
 * POST /designs/:id/renders — store validated views of one saved version.
 *
 * A version's views are write-once (C2): a view that is already ready is
 * kept as it is, bytes, hash and stamp, and never replaced by a later
 * upload. Republishing a version (a new display name, or after unpublishing)
 * re-sends its views; overwriting them would swap what an earlier publish
 * showed, and the swap itself left a moment where the stored file and its
 * recorded hash disagreed, so the public view 404'd. Missing views (the
 * sleeves of a version published before #179) are still added, and a view
 * whose stored file no longer matches its hash is replaced, so republishing
 * still repairs a broken view.
 *
 * One exception, "Refresh pictures": a view drawn by a strictly newer
 * studio (`stillVersion`, `still-version.ts`) replaces one drawn by an older
 * one. The new file goes to its own path, the row moves to it (path and
 * hash in one write, so they never disagree), and only then is the old
 * file removed, as a republished share card's is.
 */
export async function uploadRenders({
  value,
  admin,
  asUser,
  designId,
  respond,
}: {
  value: unknown
  admin: SupabaseClient
  asUser: SupabaseClient
  designId: string
  respond: Respond
}) {
  const parsed = parseRenderUpload({ value })

  if (!parsed.ok) {
    return respond({ status: parsed.error.status, body: parsed.error.body })
  }

  const design = await ownedDesign({ asUser, designId })

  if (design === 'failed') {
    return respond({ status: 500, body: internalBody })
  }

  const { data: version, error: versionError } = design
    ? await asUser
        .from('design_versions')
        .select(
          'seq, template_id:content->template->>id, template_version:content->template->>version, avatar_id:content->avatar->>id, colourways:content->colourways',
        )
        .eq('design_id', designId)
        .eq('seq', parsed.seq)
        .maybeSingle()
    : { data: null, error: null }

  if (versionError) {
    console.error('flp render version read failed', { code: versionError.code })
    return respond({ status: 500, body: internalBody })
  }

  if (!design || !version) {
    const error = notFound()
    return respond({ status: error.status, body: error.body })
  }

  // Views drawn on another garment, or another version of it, than the
  // saved version's own template would mislabel it. A stamp without the id
  // (a tab opened before it was sent) is still held to the version number.
  const pinned = version as { template_id?: string | null; template_version?: string | null }
  const versionTemplate = pinned.template_id ?? null
  const versionTemplateVersion = pinned.template_version ? Number(pinned.template_version) : null
  const wrongTemplate = parsed.stamp.templateId !== null && parsed.stamp.templateId !== versionTemplate
  const wrongVersion =
    versionTemplateVersion !== null &&
    parsed.stamp.templateVersion !== null &&
    parsed.stamp.templateVersion !== versionTemplateVersion

  if (wrongTemplate || wrongVersion) {
    const error = apiError({
      code: 'invalid',
      message: 'These views were drawn on a different garment than this version',
      issues: [
        wrongTemplate
          ? { path: '$.templateId', message: `expected ${versionTemplate ?? 'the version template'}` }
          : { path: '$.templateVersion', message: `expected ${versionTemplateVersion}` },
      ],
    })
    return respond({ status: error.status, body: error.body })
  }

  // On-figure pictures only for a version saved with a figure, and a
  // colourway's only for a colourway the version has: never a picture the
  // share page would show for something the design doesn't offer.
  const extras = version as { avatar_id?: string | null; colourways?: unknown }
  const unoffered = unofferedRender({
    renders: parsed.renders,
    hasFigure: typeof extras.avatar_id === 'string' && extras.avatar_id.length > 0,
    colourwayCount: Array.isArray(extras.colourways) ? extras.colourways.length : 0,
  })

  if (unoffered) {
    const error = apiError({ code: 'invalid', message: 'This version has no such picture', issues: [unoffered] })
    return respond({ status: error.status, body: error.body })
  }

  let intact: Map<string, { storagePath: string; stillVersion: number | null }>

  try {
    intact = await intactRenders({ admin, designId, seq: parsed.seq })
  } catch {
    console.error('flp render read failed')
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  const kept = new Set<string>()

  for (const render of parsed.renders) {
    const checked = await validateImage({ bytes: decodeBase64({ value: render.data }) })

    if (!checked.ok) {
      const error = apiError({
        code: 'invalid',
        message: checked.message,
        issues: [{ path: `$.renders.${render.kind}`, message: checked.reason }],
      })
      return respond({ status: error.status, body: error.body })
    }

    const previous = intact.get(render.kind)
    const refreshing =
      previous !== undefined && stillSupersedes({ stored: previous.stillVersion, incoming: parsed.stillVersion })

    if (previous && !refreshing) {
      kept.add(render.kind)
      continue
    }

    const extension = checked.image.mimeType === 'image/png' ? 'png' : 'jpg'
    // A refreshed picture is stored beside the one it replaces, never over
    // it: the old file keeps matching its row until the row moves.
    const fileName = refreshing ? `${render.kind}-s${parsed.stillVersion}` : render.kind
    const storagePath = `${design.owner_id}/${designId}/v${parsed.seq}/${fileName}.${extension}`
    const stored = await admin.storage.from(BUCKET).upload(storagePath, checked.image.bytes, {
      contentType: checked.image.mimeType,
      upsert: true,
    })

    if (stored.error) {
      console.error('flp render upload failed', { kind: render.kind })
      return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
    }

    const { error } = await admin.from('render_artifacts').upsert(
      {
        design_id: designId,
        version_seq: parsed.seq,
        owner_id: design.owner_id,
        kind: render.kind,
        status: 'ready',
        storage_path: storagePath,
        sha256: checked.image.sha256,
        template_id: parsed.stamp.templateId,
        template_version: parsed.stamp.templateVersion,
        compiler_version: parsed.stamp.compilerVersion,
        still_version: parsed.stillVersion,
      },
      { onConflict: 'design_id,version_seq,kind' },
    )

    if (error) {
      console.error('flp render row failed', { code: error.code })
      return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
    }

    // The picture it replaced. Best effort: a file left behind is removed with the design.
    if (previous && previous.storagePath !== storagePath) {
      await admin.storage.from(BUCKET).remove([previous.storagePath]).catch(() => undefined)
    }
  }

  return respond({
    status: 201,
    body: {
      seq: parsed.seq,
      kinds: parsed.renders.map((render) => render.kind),
      // Views this version already had, left untouched.
      kept: parsed.renders.map((render) => render.kind).filter((kind) => kept.has(kind)),
    },
  })
}

/** Parse `{ seq, title, displayName, data }` strictly. */
export function parseShareCardUpload({ value }: { value: unknown }):
  | { ok: true; seq: number; title: string; displayName: string | null; data: string }
  | { ok: false; error: ApiError } {
  const invalid = (path: string, message: string) => ({
    ok: false as const,
    error: apiError({ code: 'invalid', message: 'Request is invalid', issues: [{ path, message }] }),
  })

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid('$', 'expected an object')
  }

  const record = value as Record<string, unknown>

  for (const key of Object.keys(record)) {
    if (!['seq', 'title', 'displayName', 'data'].includes(key)) {
      return invalid(`$.${key}`, 'unknown field')
    }
  }

  if (!Number.isInteger(record.seq) || (record.seq as number) < 1) {
    return invalid('$.seq', 'expected a version number')
  }

  if (typeof record.title !== 'string' || record.title.length < 1 || record.title.length > 80) {
    return invalid('$.title', 'expected the published title')
  }

  if (record.displayName !== null && (typeof record.displayName !== 'string' || record.displayName.length < 1 || record.displayName.length > 40)) {
    return invalid('$.displayName', 'expected the published name or null')
  }

  if (typeof record.data !== 'string' || record.data.length === 0) {
    return invalid('$.data', 'expected base64 image data')
  }

  return {
    ok: true,
    seq: record.seq as number,
    title: record.title,
    displayName: record.displayName as string | null,
    data: record.data,
  }
}

/**
 * POST /designs/:id/share-card — store the link-preview card of the live
 * publication (`share-card.ts`). Only for the version, title and public
 * name that are live now, so the card never shows other words than the
 * page; a later publish replaces it. 1200×630 only.
 */
export async function uploadShareCard({
  value,
  admin,
  asUser,
  designId,
  respond,
}: {
  value: unknown
  admin: SupabaseClient
  asUser: SupabaseClient
  designId: string
  respond: Respond
}) {
  const parsed = parseShareCardUpload({ value })

  if (!parsed.ok) {
    return respond({ status: parsed.error.status, body: parsed.error.body })
  }

  const internal = () => respond({ status: 500, body: internalBody })
  const design = await ownedDesign({ asUser, designId })

  if (design === 'failed') {
    return internal()
  }

  if (!design) {
    const error = notFound()
    return respond({ status: error.status, body: error.body })
  }

  const { data: publication, error: readError } = await asUser
    .from('publications')
    .select('status, version_seq, title, display_name')
    .eq('design_id', designId)
    .maybeSingle<{ status: string; version_seq: number | null; title: string | null; display_name: string | null }>()

  if (readError) {
    console.error('flp share card read failed', { code: readError.code })
    return internal()
  }

  if (
    !publication ||
    !isLivePublication({ status: publication.status }) ||
    publication.version_seq !== parsed.seq ||
    publication.title !== parsed.title ||
    (publication.display_name ?? null) !== parsed.displayName
  ) {
    const error = apiError({ code: 'conflict', message: 'This card is not for the live publication' })
    return respond({ status: error.status, body: error.body })
  }

  let bytes: Uint8Array

  try {
    bytes = decodeBase64({ value: parsed.data })
  } catch {
    const error = apiError({ code: 'invalid', message: 'Request is invalid', issues: [{ path: '$.data', message: 'expected base64 image data' }] })
    return respond({ status: error.status, body: error.body })
  }

  const checked = await validateImage({ bytes })

  if (!checked.ok || checked.image.width !== SHARE_CARD.width || checked.image.height !== SHARE_CARD.height) {
    const error = apiError({
      code: 'invalid',
      message: checked.ok ? `The card must be ${SHARE_CARD.width}×${SHARE_CARD.height} pixels` : checked.message,
      issues: [{ path: '$.data', message: checked.ok ? 'dimensions' : checked.reason }],
    })
    return respond({ status: error.status, body: error.body })
  }

  const fingerprint = await shareCardFingerprint({ title: parsed.title, displayName: parsed.displayName })
  const storagePath = `${design.owner_id}/${designId}/v${parsed.seq}/${shareCardFileName({ fingerprint, mimeType: checked.image.mimeType })}`
  const { data: previous } = await admin
    .from('render_artifacts')
    .select('storage_path')
    .eq('design_id', designId)
    .eq('version_seq', parsed.seq)
    .eq('kind', SHARE_CARD_KIND)
    .maybeSingle<{ storage_path: string | null }>()
  const stored = await admin.storage.from(BUCKET).upload(storagePath, checked.image.bytes, {
    contentType: checked.image.mimeType,
    upsert: true,
  })

  if (stored.error) {
    console.error('flp share card upload failed')
    return internal()
  }

  const { error } = await admin.from('render_artifacts').upsert(
    {
      design_id: designId,
      version_seq: parsed.seq,
      owner_id: design.owner_id,
      kind: SHARE_CARD_KIND,
      status: 'ready',
      storage_path: storagePath,
      sha256: checked.image.sha256,
      template_id: null,
      template_version: null,
      compiler_version: null,
    },
    { onConflict: 'design_id,version_seq,kind' },
  )

  if (error) {
    console.error('flp share card row failed', { code: error.code })
    return internal()
  }

  // The card it replaces, made for other words. Best effort: a file left
  // behind is removed with the design.
  if (previous?.storage_path && previous.storage_path !== storagePath) {
    await admin.storage.from(BUCKET).remove([previous.storage_path]).catch(() => undefined)
  }

  return respond({ status: 201, body: { seq: parsed.seq, fingerprint } })
}

/** GET /designs/:id/publication — the owner's view of publication state. */
export async function readOwnerPublication({
  asUser,
  designId,
  respond,
}: {
  asUser: SupabaseClient
  designId: string
  respond: Respond
}) {
  const design = await ownedDesign({ asUser, designId })

  if (design === 'failed') {
    return respond({ status: 500, body: internalBody })
  }

  if (!design) {
    const error = notFound()
    return respond({ status: error.status, body: error.body })
  }

  const { data, error: readError } = await asUser
    .from('publications')
    .select('slug, status, version_seq, display_name, allow_remix, licence, title')
    .eq('design_id', designId)
    .maybeSingle()

  // A failed read isn't "never published": the panel would offer to publish again.
  if (readError) {
    console.error('flp owner publication read failed', { code: readError.code })
    return respond({ status: 500, body: internalBody })
  }

  const ready = design.head_seq
    ? await readyRenderKinds({ client: asUser, designId, seq: design.head_seq }).catch(() => new Map<string, string>())
    : new Map()
  // A failed read offers no refresh: the panel stays as it was before.
  const outdated =
    isLivePublication({ status: data?.status }) && typeof data?.version_seq === 'number'
      ? await publishedPicturesOutdated({ client: asUser, designId, seq: data.version_seq }).catch(() => false)
      : false

  const body: OwnerPublication | null = data
    ? {
        slug: data.slug as string,
        status: data.status as OwnerPublication['status'],
        seq: (data.version_seq as number | null) ?? null,
        displayName: (data.display_name as string | null) ?? null,
        allowRemix: data.allow_remix === true,
        licence: licenceOf({ value: data.licence }),
        rendersReadyForHead: PUBLIC_RENDER_KINDS.every((kind) => ready.has(kind)),
        title: (data.title as string | null) ?? null,
        picturesOutdated: outdated,
      }
    : null

  return respond({ status: 200, body: { publication: body } })
}

/**
 * Whether the pictures of a published version were drawn by an older studio
 * (`still-version.ts`). Only the pictures pages show: the share card is
 * re-made from the lead picture after a refresh, and the atlas isn't one.
 */
async function publishedPicturesOutdated({ client, designId, seq }: { client: SupabaseClient; designId: string; seq: number }) {
  const { data, error } = await client
    .from('render_artifacts')
    .select('kind, still_version')
    .eq('design_id', designId)
    .eq('version_seq', seq)
    .eq('status', 'ready')

  if (error) {
    throw new Error('render read failed', { cause: error })
  }

  return picturesOutdated({
    stillVersions: (data ?? [])
      .filter((row) => isRenderKind(row.kind))
      .map((row) => (row.still_version as number | null | undefined) ?? null),
  })
}

/** POST /designs/:id/publication — publish one saved version. */
export async function publishVersion({
  value,
  admin,
  asUser,
  userId,
  designId,
  respond,
}: {
  value: unknown
  admin: SupabaseClient
  asUser: SupabaseClient
  userId: string
  designId: string
  respond: Respond
}) {
  const parsed = parsePublishVersionRequest({ value })

  if (!parsed.ok) {
    return respond({ status: parsed.error.status, body: parsed.error.body })
  }

  const design = await ownedDesign({ asUser, designId })

  if (design === 'failed') {
    return respond({ status: 500, body: internalBody })
  }

  if (!design) {
    const error = notFound()
    return respond({ status: error.status, body: error.body })
  }

  const ready = await readyRenderKinds({ client: asUser, designId, seq: parsed.request.seq })
  const missing = PUBLIC_RENDER_KINDS.filter((kind) => !ready.has(kind))

  if (missing.length > 0) {
    const error = apiError({
      code: 'invalid',
      message: 'This version has no published views yet',
      issues: missing.map((kind) => ({ path: `$.renders.${kind}`, message: 'not ready' })),
    })
    return respond({ status: error.status, body: error.body })
  }

  // A Pattern design publishes only with its draped mesh stored, so
  // the public page shows exactly the garment the stills show.
  const meshGate = await patternMeshGate({ asUser, userId, designId, seq: parsed.request.seq })

  if (meshGate) {
    return respond({ status: meshGate.status, body: meshGate.body })
  }

  const { data, error } = await admin
    .rpc('flp_publish_version', {
      p_owner_id: userId,
      p_design_id: designId,
      p_seq: parsed.request.seq,
      p_display_name: parsed.request.displayName ?? null,
      p_allow_remix: parsed.request.allowRemix ?? null,
      p_audience: parsed.request.audience ?? null,
      // Null keeps the current licence. Needs `20261209130000_flp_publication_licence`
      // (docs/release.md): this app reads `publications.licence` everywhere.
      p_licence: parsed.request.licence ?? null,
    })
    .single<{ slug: string; status: PublicationStatus; version_seq: number | null; title: string; display_name: string | null }>()

  if (error) {
    const mapped = apiErrorFromDatabase({ code: error.code, message: error.message, details: error.details })
    return mapped
      ? respond({ status: mapped.status, body: mapped.body })
      : respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  const body: PublishResponse = {
    slug: data.slug,
    status: data.status,
    seq: data.version_seq,
    // What the share card must show (`uploadShareCard`).
    title: data.title,
    displayName: data.display_name ?? null,
  }
  return respond({ status: 200, body })
}

async function patternMeshGate({
  asUser,
  userId,
  designId,
  seq,
}: {
  asUser: SupabaseClient
  userId: string
  designId: string
  seq: number
}) {
  const { data, error } = await asUser
    .from('design_versions')
    .select('content')
    .eq('design_id', designId)
    .eq('seq', seq)
    .maybeSingle<{ content: { pattern?: CanonicalPattern } }>()

  if (error || !data) {
    return null
  }

  const pattern = data.content?.pattern

  if (!pattern) {
    return null
  }

  const patternHash = await hashPattern({ pattern })
  const ready = await hasReadyMesh({ client: asUser, userId, key: { patternHash, solverVersion: SOLVER_VERSION, engineVersion: DRAPE_ENGINE_LATEST } })

  return ready
    ? null
    : apiError({
        code: 'invalid',
        message: 'This design’s draped pattern hasn’t been saved yet',
        issues: [{ path: '$.pattern', message: 'no draped mesh' }],
      })
}

/** DELETE /designs/:id/publication — withdraw public access now. */
export async function unpublish({
  admin,
  userId,
  designId,
  respond,
}: {
  admin: SupabaseClient
  userId: string
  designId: string
  respond: Respond
}) {
  const { error } = await admin.rpc('flp_revoke_publication', {
    p_owner_id: userId,
    p_design_id: designId,
  })

  if (error) {
    const mapped = apiErrorFromDatabase({ code: error.code, message: error.message, details: error.details })
    return mapped
      ? respond({ status: mapped.status, body: mapped.body })
      : respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  return respond({ status: 204 })
}

/** A live publication, as the image route needs it: no garment. */
export type Publication = {
  designId: string
  /** Internal: never sent to a public reader (`publicDesignPayload` picks its fields). */
  ownerId?: string
  slug: string
  title: string
  displayName: string | null
  seq: number
  publishedAt: string
  renderPaths: Map<string, string>
  /**
   * Internal: the hash recorded for each ready view at upload, read with
   * `renderPaths`. A view without one is never streamed.
   */
  renderHashes?: Map<string, string>
  /** False for a link-only publication: live at its link, listed nowhere. */
  listed: boolean
  /** The designer's licence; left out reads as all rights reserved (`licenceOf`). */
  licence?: PublicationLicence
}

/** A live publication with its garment, for the pages that show it. */
export type PublishedDesign = Publication & {
  garmentId: string
  colourways?: PublicColourway[] | null
  /** The owner's handle while their profile is public, so the byline can link to it. */
  ownerHandle?: string | null
}

/**
 * The live publication behind `slug`, or null when it is unknown, revoked
 * or missing a base view. The one place public reads decide what is
 * published. Sleeve views are optional here, so a version published with
 * three views stays public (#179); `renderPaths` holds whichever exist.
 * Throws when the database can't answer: that isn't "not published".
 */
export async function findPublication({
  admin,
  slug,
}: {
  admin: SupabaseClient
  slug: string | undefined
}): Promise<Publication | null> {
  if (!slug || !isPublicationSlug(slug)) {
    return null
  }

  const { data: publication, error } = await admin
    .from('publications')
    .select('slug, design_id, owner_id, version_seq, display_name, title, published_at, status, licence')
    .eq('slug', slug)
    .maybeSingle()

  if (error) {
    throw new Error('publication read failed', { cause: error })
  }

  if (!publication || !isLivePublication({ status: publication.status }) || !publication.design_id || !publication.version_seq) {
    return null
  }

  // The title the owner published with; a later rename shows only after
  // publishing again (#150).
  const { paths: renderPaths, hashes: renderHashes } = await readyRenders({
    client: admin,
    designId: publication.design_id as string,
    seq: publication.version_seq as number,
  })

  if (!publication.title || BASE_PUBLIC_RENDER_KINDS.some((kind) => !renderPaths.has(kind))) {
    return null
  }

  return {
    designId: publication.design_id as string,
    ...(typeof publication.owner_id === 'string' ? { ownerId: publication.owner_id } : {}),
    slug,
    title: publication.title as string,
    displayName: (publication.display_name as string | null) ?? null,
    seq: publication.version_seq as number,
    publishedAt: publication.published_at as string,
    renderPaths,
    renderHashes,
    listed: publication.status === 'published',
    licence: licenceOf({ value: publication.licence }),
  }
}

/**
 * A stored licence, or all rights reserved for anything else: a missing or
 * unknown value must never read as a grant the designer didn't make.
 */
export function licenceOf({ value }: { value: unknown }): PublicationLicence {
  return isPublicationLicence(value) ? value : 'all_rights_reserved'
}

/**
 * The live publication behind `slug` with its garment, which comes from the
 * published version's own template. Only the pages that show the garment pay
 * for the extra read; the image route uses `findPublication`.
 */
export async function findPublishedDesign({
  admin,
  slug,
}: {
  admin: SupabaseClient
  slug: string | undefined
}): Promise<PublishedDesign | null> {
  const publication = await findPublication({ admin, slug })

  if (!publication) {
    return null
  }

  // The owner's public handle is read beside the version, so the byline's
  // profile link costs no extra round trip. Only a public profile's handle.
  const [{ data: version, error }, ownerHandle] = await Promise.all([
    admin
      .from('design_versions')
      .select('template_id:content->template->>id, template_version:content->template->>version, base:content->base, colourways:content->colourways')
      .eq('design_id', publication.designId)
      .eq('seq', publication.seq)
      .maybeSingle(),
    publicHandleOf({ admin, ownerId: publication.ownerId }),
  ])

  if (error) {
    throw new Error('version read failed', { cause: error })
  }

  const pinned = version as { template_id?: string | null; template_version?: string | null; base?: unknown; colourways?: unknown } | null

  return {
    ...publication,
    garmentId: garmentOfTemplate({ id: pinned?.template_id, version: pinned?.template_version }),
    colourways: publicColourways({ base: pinned?.base, colourways: pinned?.colourways }),
    ownerHandle,
  }
}

/**
 * The owner's handle when their profile is public, else null. A failed read
 * is only a byline without a link, never a failed page.
 */
async function publicHandleOf({ admin, ownerId }: { admin: SupabaseClient; ownerId: string | undefined }) {
  if (!ownerId) {
    return null
  }

  try {
    const { data, error } = await admin
      .from('profiles')
      .select('handle, profile_public')
      .eq('owner_id', ownerId)
      .maybeSingle<{ handle: string | null; profile_public: boolean }>()

    return !error && data?.profile_public && data.handle ? data.handle : null
  } catch {
    return null
  }
}

/**
 * Our own stable URL for one published view. Storage paths (and so signed
 * URLs) carry the owner ID, so public pages never see them; `seq` pins the
 * version so a page never mixes views across a republish.
 */
export function publicImagePath({
  slug,
  kind = 'view_front',
  seq,
}: {
  slug: string
  kind?: UploadRenderKind
  seq?: number
}) {
  const query = new URLSearchParams()

  if (kind !== 'view_front') query.set('view', kind)
  if (seq !== undefined) query.set('seq', String(seq))

  const search = query.toString()
  return `/api/flp/public/${slug}/image${search ? `?${search}` : ''}`
}

/** GET /public/:slug — anonymous; only what the owner chose to publish. */
export async function readPublicDesign({
  admin,
  slug,
  respond,
}: {
  admin: SupabaseClient
  slug: string | undefined
  respond: Respond
}) {
  let published: PublishedDesign | null

  try {
    published = await findPublishedDesign({ admin, slug })
  } catch (error) {
    console.error('flp public read failed', { error })
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  if (!published) {
    return respond({ status: 404, body: { error: { code: 'not_found', message: 'This design is not available' } } })
  }

  return respond({ status: 200, body: publicDesignPayload({ published }) })
}

/** The only fields a public reader ever gets (P04 #182); only views that exist. */
export function publicDesignPayload({ published }: { published: PublishedDesign }): PublicDesign {
  const renders = Object.fromEntries(
    (UPLOAD_RENDER_KINDS as readonly UploadRenderKind[]).filter((kind) => published.renderPaths.has(kind)).map((kind) => [
      kind,
      publicImagePath({ slug: published.slug, kind, seq: published.seq }),
    ]),
  ) as PublicDesign['renders']

  return {
    slug: published.slug,
    title: published.title,
    displayName: published.displayName,
    seq: published.seq,
    publishedAt: published.publishedAt,
    garmentId: published.garmentId,
    renders,
    ...(published.colourways ? { colourways: published.colourways } : {}),
    ...(published.ownerHandle ? { ownerHandle: published.ownerHandle } : {}),
    ...(published.listed ? {} : { linkOnly: true as const }),
    // Link-only is reserved in the database too; said again here so a page never offers more.
    licence: published.listed ? licenceOf({ value: published.licence }) : 'all_rights_reserved',
  }
}

/**
 * The live publication's share card, when it has one made for its current
 * title and public name (`share-card.ts`). Older publications, and any
 * whose words changed since, have none and use the front view.
 */
export async function shareCardOf({ published }: { published: Publication }) {
  const card = shareCardOfPath({ path: published.renderPaths.get(SHARE_CARD_KIND) })

  // The card carries the call to vote; a link-only design takes no votes,
  // so its previews use the front view instead.
  if (!card || !published.listed) {
    return null
  }

  const fingerprint = await shareCardFingerprint({ title: published.title, displayName: published.displayName })
  return card.fingerprint === fingerprint ? card : null
}

/** Our stable URL for the share card; the fingerprint changes with its words, so caches refetch. */
export function publicShareCardPath({ slug, seq, fingerprint }: { slug: string; seq: number; fingerprint: string }) {
  return `/api/flp/public/${slug}/card?seq=${seq}&c=${fingerprint}`
}

/** Streams one stored render of a live publication, or null when it isn't intact. */
async function streamRender({
  admin,
  published,
  kind,
  edge = false,
}: {
  admin: SupabaseClient
  published: Publication
  kind: string
  /** Let Vercel's edge keep it (`edge-cache.ts`): a listed design's pictures only. */
  edge?: boolean
}) {
  const path = published.renderPaths.get(kind)

  if (!path) {
    return null
  }

  const { data, error } = await admin.storage.from(BUCKET).download(path)

  if (error || !data) {
    return null
  }

  // Only the exact bytes validated at upload are ever served (P02 #180):
  // a file replaced or corrupted in storage is refused, not shown.
  const bytes = await data.arrayBuffer()
  const expected = published.renderHashes?.get(kind)

  if (!expected || (await sha256Hex({ bytes })) !== expected) {
    console.error('flp public render hash mismatch', { slug: published.slug, view: kind })
    return null
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': data.type || 'image/jpeg',
      ...(edge ? publicImageEdgeHeaders({ slug: published.slug }) : { 'Cache-Control': PUBLIC_CACHE_CONTROL }),
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': PUBLIC_ROBOTS,
    },
  })
}

const goneImage = () =>
  Response.json(
    { error: { code: 'not_found', message: 'This design is not available' } },
    { status: 404, headers: { 'Cache-Control': 'no-store' } },
  )

const imageReadFailed = (error: unknown) => {
  console.error('flp public image read failed', { error })
  return Response.json(
    { error: { code: 'internal', message: 'Something went wrong' } },
    { status: 500, headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * GET /public/:slug/card[?seq=&c=] — the link-preview card (`share-card.ts`).
 * A crawler may fetch it long after the page, so where the card is missing,
 * stale (`seq` or `c` no longer the live one) or not intact, the live lead
 * picture (on the figure, else the front view) stands in rather than a
 * broken image. 404 once unpublished.
 */
export async function readPublicCard({
  admin,
  slug,
  search,
}: {
  admin: SupabaseClient
  slug: string | undefined
  search: URLSearchParams
}) {
  let published: Publication | null

  try {
    published = await findPublication({ admin, slug })
  } catch (error) {
    return imageReadFailed(error)
  }

  if (!published) {
    return goneImage()
  }

  const card = await shareCardOf({ published })
  const seq = search.get('seq')
  const fingerprint = search.get('c')
  const current =
    card &&
    (seq === null || seq === String(published.seq)) &&
    (fingerprint === null || (isShareCardFingerprint(fingerprint) && fingerprint === card.fingerprint))

  return (
    (current ? await streamRender({ admin, published, kind: SHARE_CARD_KIND }) : null) ??
    (await streamRender({ admin, published, kind: 'look_front' })) ??
    (await streamRender({ admin, published, kind: 'view_front' })) ??
    goneImage()
  )
}

/**
 * GET /public/:slug/image[?view=&seq=] — streams one view of the published
 * version (the front by default, for link previews). 404 once unpublished,
 * or when `seq` is no longer the published version. A listed design's
 * picture may sit on Vercel's edge for a few minutes, purged when it is
 * unpublished (`edge-cache.ts`); a link-only one is never cached.
 */
export async function readPublicImage({
  admin,
  slug,
  search,
}: {
  admin: SupabaseClient
  slug: string | undefined
  search: URLSearchParams
}) {
  const view = search.get('view') ?? 'view_front'
  const seq = search.get('seq')

  if (!isRenderKind(view) || (seq !== null && !/^[1-9][0-9]{0,9}$/.test(seq))) {
    return goneImage()
  }

  let published: Publication | null

  try {
    published = await findPublication({ admin, slug })
  } catch (error) {
    return imageReadFailed(error)
  }

  // A sleeve view of a version published before #179 does not exist.
  if (!published || (seq !== null && Number(seq) !== published.seq)) {
    return goneImage()
  }

  return (await streamRender({ admin, published, kind: view, edge: published.listed })) ?? goneImage()
}

/** One published design on the board (V2): only what its share page shows. */
export type BoardEntry = {
  slug: string
  title: string
  displayName: string | null
  garmentId: string
  /** Counted votes in the board's window. */
  votes: number
  /** Place in the board's window and garment; ties share a place (1, 2, 3, 3, 5). */
  rank: number
  /** Another design has the same count, so the same rank. */
  tied: boolean
  /** Votes in the window kept but not counted yet (new accounts'). */
  pending: number
  /** The owner's handle when their profile is public. */
  ownerHandle: string | null
  publishedAt: string
  /** Our stable URL for its front view. */
  image: string
  /**
   * Counted head-to-head picks in the window, what its rank rests on before
   * votes (the Ranking card says "won 3 of 4 matchups"). The board only;
   * left out when they couldn't be read.
   */
  picks?: MatchupRecord
}

/** How many designs the board shows: the most voted, over every publication. */
export const BOARD_LIMIT = 200

type BoardRow = {
  slug: string
  title: string
  display_name: string | null
  version_seq: number
  published_at: string
  template_id: string | null
  template_version: string | null
  vote_count: number
  rank: number
  owner_handle: string | null
  /** Newer columns (20261127090000); absent from older reads. */
  pending_count?: number | null
  tied?: boolean | null
}

function boardEntry(row: BoardRow): BoardEntry {
  return {
    slug: row.slug,
    title: row.title,
    displayName: row.display_name,
    garmentId: garmentOfTemplate({ id: row.template_id, version: row.template_version }),
    votes: row.vote_count,
    rank: row.rank,
    tied: row.tied ?? false,
    pending: row.pending_count ?? 0,
    ownerHandle: row.owner_handle,
    publishedAt: row.published_at,
    image: publicImagePath({ slug: row.slug, seq: row.version_seq }),
  }
}

/**
 * One byline per account (benchmark, 10 Dec: the same designer read "FLV
 * Tester" on one card and "@flvtester1130" on the next). A design published
 * without a name takes its designer's public profile name, so a card falls
 * back to the @handle only when there is no name at all. Only public
 * profiles have a handle on a row, so no private name is read. A failed
 * read leaves the rows as they were.
 */
async function withPublicNames<T extends { display_name: string | null; owner_handle: string | null }>({
  admin,
  rows,
}: {
  admin: SupabaseClient
  rows: T[]
}): Promise<T[]> {
  const handles = [...new Set(rows.flatMap((row) => (!row.display_name && row.owner_handle ? [row.owner_handle] : [])))]

  if (handles.length === 0) {
    return rows
  }

  const { data, error } = await admin.from('profiles').select('handle, display_name').in('handle', handles).eq('profile_public', true)

  if (error || !data) {
    return rows
  }

  const names = new Map((data as { handle: string; display_name: string | null }[]).map((profile) => [profile.handle, profile.display_name]))

  return rows.map((row) =>
    !row.display_name && row.owner_handle && names.get(row.owner_handle) ? { ...row, display_name: names.get(row.owner_handle)! } : row,
  )
}

/**
 * Each design's counted head-to-head record in the window: the picks
 * `flp_board_ranked` scores (accounts at least a day old, the vote rule),
 * so a card's "won 3 of 4 matchups" is what its rank rests on. One
 * aggregate read (`flp_board_records`). Null when it can't be read; the
 * board then shows votes only.
 */
async function matchupRecords({ admin, window }: { admin: SupabaseClient; window: BoardWindow }): Promise<Map<string, MatchupRecord> | null> {
  const { data, error } = await admin.rpc('flp_board_records', { p_window: window })

  if (error || !Array.isArray(data)) {
    return null
  }

  return new Map((data as { slug: string; won: number; lost: number }[]).map((row) => [row.slug, { won: row.won, lost: row.lost }]))
}

/**
 * GET /public?window=week|month|all&garment=:id — the board: every published
 * design with its three base views, its garment (from the version's own
 * template) and its counted votes in the window, ranked within the garment
 * when one is given. Anonymous, like the share pages. One query
 * (`flp_board_ranked`), which ranks and counts in the database.
 */
export async function readBoard({
  admin,
  respond,
  search = new URLSearchParams(),
}: {
  admin: SupabaseClient
  respond: Respond
  search?: URLSearchParams
}) {
  const window = search.get('window') ?? 'all'
  const garment = search.get('garment')
  const template = garment ? templateForGarment({ garmentId: garment })?.id : null

  if (!(BOARD_WINDOWS as readonly string[]).includes(window) || (garment && !template)) {
    return respond({ status: 400, body: { error: { code: 'invalid', message: 'Unknown ranking window or garment' } } })
  }

  try {
    const { data, error } = await admin.rpc('flp_board_ranked', {
      p_window: window as BoardWindow,
      p_template: template ?? null,
      p_limit: BOARD_LIMIT,
    })

    if (error) {
      throw error
    }

    const [rows, records] = await Promise.all([
      withPublicNames({ admin, rows: (data ?? []) as BoardRow[] }),
      matchupRecords({ admin, window: window as BoardWindow }),
    ])
    const designs = rows.map((row) => ({
      ...boardEntry(row),
      ...(records ? { picks: records.get(row.slug) ?? { won: 0, lost: 0 } } : {}),
    }))
    return respond({ status: 200, body: { designs } })
  } catch (error) {
    console.error('flp board read failed', { error })
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }
}

/**
 * The Following list (community): live designs by the designers the viewer
 * follows, while their profiles are public, newest first.
 */
export async function readFollowingBoard({
  admin,
  viewerId,
  respond,
}: {
  admin: SupabaseClient
  viewerId: string
  respond: Respond
}) {
  const { data, error } = await admin.rpc('flp_following_board', { p_viewer_id: viewerId, p_limit: BOARD_LIMIT })

  if (error) {
    console.error('flp following read failed', { code: error.code })
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  const rows = await withPublicNames({ admin, rows: (data ?? []) as BoardRow[] })
  return respond({ status: 200, body: { designs: rows.map(boardEntry) } })
}

/**
 * One design in the Vote feed: what the board shows, without a rank, plus
 * the viewer's own vote, so a card needs no request of its own.
 */
export type FeedEntry = Omit<BoardEntry, 'rank' | 'tied'> & {
  /** Fewer than 3 counted votes in the last 7 days: shown first. */
  needsVotes: boolean
  voted: boolean
  /** When the viewer's held vote (a new account's) starts counting. */
  countsFrom?: string
  /** When the viewer's votes start counting, while that is still ahead. */
  votesCountFrom?: string
}

/** One of the viewer's own live designs, for Vote's "Yours" row (`vote-yours.ts`). */
export type OwnFeedEntry = Omit<BoardEntry, 'rank' | 'tied'> & {
  /** In Vote: published to everyone, not link-only. */
  listed: boolean
  /** All three pictures made. */
  ready: boolean
}

export type VoteFeedPage = {
  designs: FeedEntry[]
  next: string | null
  /** Signed in, on the first page: the viewer's own live designs, left out of `designs`. */
  yours?: OwnFeedEntry[]
}

/** Designs per feed page. */
export const FEED_PAGE = 24

type FeedRow = Omit<BoardRow, 'rank' | 'tied'> & {
  feed_group: number
  voted: boolean
  counts_from: string | null
  viewer_counts_from?: string | null
}

type FeedCursor = { group: number; publishedAt: string; slug: string }

/**
 * The feed's cursor: the last row's group, time and slug, opaque to the
 * page. The time is kept as the database wrote it, to the microsecond, so
 * no design at a page edge is skipped or repeated.
 */
export function encodeFeedCursor({ group, publishedAt, slug }: FeedCursor) {
  return btoa(JSON.stringify([group, publishedAt, slug])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeFeedCursor({ cursor }: { cursor: string }): FeedCursor | null {
  if (cursor.length > 200) {
    return null
  }

  try {
    const value: unknown = JSON.parse(atob(cursor.replace(/-/g, '+').replace(/_/g, '/')))

    if (!Array.isArray(value) || value.length !== 3) {
      return null
    }

    const [group, publishedAt, slug] = value as unknown[]

    if ((group !== 0 && group !== 1) || typeof publishedAt !== 'string' || typeof slug !== 'string') {
      return null
    }

    return isPublicationSlug(slug) && !Number.isNaN(Date.parse(publishedAt)) ? { group, publishedAt, slug } : null
  } catch {
    return null
  }
}

/**
 * GET /public/feed?garment=:id&cursor= — the Vote feed: live designs that
 * need votes first (fewer than 3 counted this week), then the rest, newest
 * first in each (`flp_vote_feed`). Signed in, the viewer's own designs are
 * left out and each row says whether they voted. Paged by cursor, so
 * nothing drops off the end.
 */
export async function readVoteFeed({
  admin,
  viewerId,
  respond,
  search = new URLSearchParams(),
}: {
  admin: SupabaseClient
  viewerId: string | null
  respond: Respond
  search?: URLSearchParams
}) {
  const garment = search.get('garment')
  const template = garment ? templateForGarment({ garmentId: garment })?.id : null
  const rawCursor = search.get('cursor')
  const cursor = rawCursor ? decodeFeedCursor({ cursor: rawCursor }) : null

  if ((garment && !template) || (rawCursor && !cursor)) {
    return respond({ status: 400, body: { error: { code: 'invalid', message: 'Unknown garment or page' } } })
  }

  const { data, error } = await admin.rpc('flp_vote_feed', {
    p_viewer_id: viewerId,
    p_template: template ?? null,
    p_after_group: cursor?.group ?? null,
    p_after_published: cursor?.publishedAt ?? null,
    p_after_slug: cursor?.slug ?? null,
    p_limit: FEED_PAGE + 1,
  })

  if (error) {
    console.error('flp feed read failed', { code: error.code })
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  // One row past the page says whether there is another.
  const rows = (data ?? []) as FeedRow[]
  const page = await withPublicNames({ admin, rows: rows.slice(0, FEED_PAGE) })
  const yours = viewerId && !cursor ? await readOwnFeed({ admin, viewerId, template: template ?? null }) : null
  const last = page.at(-1)
  const body: VoteFeedPage = {
    designs: page.map((row) => {
      const { rank: _rank, tied: _tied, ...entry } = boardEntry({ ...row, rank: 0 })

      return {
        ...entry,
        needsVotes: row.feed_group === 0,
        voted: row.voted,
        ...(row.counts_from ? { countsFrom: new Date(row.counts_from).toISOString() } : {}),
        ...(row.viewer_counts_from ? { votesCountFrom: new Date(row.viewer_counts_from).toISOString() } : {}),
      }
    }),
    next:
      rows.length > FEED_PAGE && last
        ? encodeFeedCursor({ group: last.feed_group, publishedAt: last.published_at, slug: last.slug })
        : null,
    ...(yours ? { yours } : {}),
  }

  return respond({ status: 200, body })
}

type OwnFeedRow = Omit<BoardRow, 'rank' | 'tied'> & { listed: boolean; ready: boolean }

/**
 * The viewer's own live designs (`flp_own_feed`), listed or link-only, each
 * with whether it is in Vote yet. Null when the read fails, so the feed
 * still loads (and before the migration reaches a database).
 */
async function readOwnFeed({ admin, viewerId, template }: { admin: SupabaseClient; viewerId: string; template: string | null }) {
  const { data, error } = await admin.rpc('flp_own_feed', { p_viewer_id: viewerId, p_template: template })

  if (error) {
    console.error('flp own feed read failed', { code: error.code })
    return null
  }

  const rows = await withPublicNames({ admin, rows: (data ?? []) as OwnFeedRow[] })
  // Each one's head-to-head record, all time as its votes are, so Yours says
  // "In Ranking" by Ranking's own rule (`ranking-rule.ts`, review of #556).
  const records = rows.length > 0 ? await matchupRecords({ admin, window: 'all' }) : null
  return rows.map((row): OwnFeedEntry => {
    const { rank: _rank, tied: _tied, ...entry } = boardEntry({ ...row, rank: 0 })
    return { ...entry, listed: row.listed, ready: row.ready, ...(records ? { picks: records.get(row.slug) ?? { won: 0, lost: 0 } } : {}) }
  })
}

/** A public profile (`/u/:handle`): its name and live designs, most voted first. */
export type PublicProfile = {
  handle: string
  displayName: string | null
  designs: Array<Omit<BoardEntry, 'rank' | 'tied' | 'pending' | 'ownerHandle' | 'displayName'>>
}

/** GET /public/u/:handle — 404 for an unknown handle and a private profile alike. */
export async function readPublicProfile({
  admin,
  handle,
  respond,
}: {
  admin: SupabaseClient
  handle: string
  respond: Respond
}) {
  const notFound = () => respond({ status: 404, body: { error: { code: 'not_found', message: 'This profile is not available' } } })
  const normal = handleFromPath(handle)

  if (!normal) {
    return notFound()
  }

  const { data, error } = await admin.rpc('flp_public_profile', { p_handle: normal }).maybeSingle<{
    handle: string
    display_name: string | null
    designs: Array<{
      slug: string
      title: string
      published_at: string
      template_id: string | null
      template_version: string | null
      vote_count: number
      version_seq: number
    }>
  }>()

  if (error) {
    if (error.code === 'FL404') {
      return notFound()
    }

    console.error('flp profile read failed', { code: error.code })
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  if (!data) {
    return notFound()
  }

  const profile: PublicProfile = {
    handle: data.handle,
    displayName: data.display_name,
    designs: data.designs.map((design) => ({
      slug: design.slug,
      title: design.title,
      garmentId: garmentOfTemplate({ id: design.template_id, version: design.template_version }),
      votes: design.vote_count,
      publishedAt: design.published_at,
      image: publicImagePath({ slug: design.slug, seq: design.version_seq }),
    })),
  }

  return respond({ status: 200, body: profile })
}

export type ComparisonPair = { left: FeedEntry; right: FeedEntry }

function feedEntryFromRow({ row }: { row: FeedRow }): FeedEntry {
  const { rank: _rank, tied: _tied, ...entry } = boardEntry({ ...row, rank: 0 })

  return {
    ...entry,
    needsVotes: row.feed_group === 0,
    voted: row.voted,
    ...(row.counts_from ? { countsFrom: new Date(row.counts_from).toISOString() } : {}),
    ...(row.viewer_counts_from ? { votesCountFrom: new Date(row.viewer_counts_from).toISOString() } : {}),
  }
}

/**
 * GET /public/compare — two designs the account has seen least. POST records
 * which one they chose. Both designs are counted as seen for today.
 */
export async function readComparison({
  admin,
  viewerId,
  respond,
  choice,
}: {
  admin: SupabaseClient
  viewerId: string
  respond: Respond
  /** The pair the account was shown, and which side they chose. */
  choice?: { left: string; right: string; chosen: string } | null
}) {
  const { data, error } = await admin.rpc('flp_vote_feed', {
    p_viewer_id: viewerId,
    p_template: null,
    p_after_group: null,
    p_after_published: null,
    p_after_slug: null,
    p_limit: 40,
  })

  if (error) {
    console.error('flp compare read failed', { code: error.code })
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  const rows = (data ?? []) as FeedRow[]
  const since = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const counts = rows.length === 0
    ? { data: [] as { slug: string }[], error: null }
    : await admin
        .from('publication_impressions')
        .select('slug')
        .in(
          'slug',
          rows.map((row) => row.slug),
        )
        .gte('shown_on', since)

  if (counts.error) {
    return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
  }

  const impressions = new Map<string, number>()

  for (const row of counts.data ?? []) {
    impressions.set(row.slug, (impressions.get(row.slug) ?? 0) + 1)
  }

  if (choice) {
    const stored = orderedPair({ left: choice.left, right: choice.right })
    const shown = new Set(rows.map((row) => row.slug))

    if (!stored || (choice.chosen !== choice.left && choice.chosen !== choice.right) || !shown.has(choice.left) || !shown.has(choice.right)) {
      return respond({ status: 422, body: { error: { code: 'invalid', message: 'Choose one of the two designs' } } })
    }

    const saved = await admin.from('publication_comparisons').upsert(
      {
        voter_id: viewerId,
        slug_low: stored.slugLow,
        slug_high: stored.slugHigh,
        chosen_slug: choice.chosen,
      },
      { onConflict: 'voter_id,slug_low,slug_high' },
    )

    if (saved.error) {
      return respond({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })
    }
  }

  // Paired within a garment, else its family (expert review, 10 Dec). The
  // feed is read across every template (`p_template: null`) so the least
  // seen design can be matched with its own kind, whatever that is.
  const pair = pickComparison({
    designs: rows.map((row) => ({
      slug: row.slug,
      impressions: impressions.get(row.slug) ?? 0,
      publishedAt: row.published_at,
      garmentId: garmentOfTemplate({ id: row.template_id, version: row.template_version }),
    })),
  })

  if (!pair) {
    return respond({ status: 200, body: { pair: null } })
  }

  const today = new Date().toISOString().slice(0, 10)
  await admin.from('publication_impressions').upsert(
    pair.map((slug) => ({ slug, viewer_id: viewerId, shown_on: today })),
    { onConflict: 'slug,viewer_id,shown_on', ignoreDuplicates: true },
  )

  const named = await withPublicNames({ admin, rows: pair.map((slug) => rows.find((row) => row.slug === slug)!) })
  const bySlug = new Map(named.map((row) => [row.slug, row]))
  const body: { pair: ComparisonPair | null } = {
    pair: {
      left: feedEntryFromRow({ row: bySlug.get(pair[0])! }),
      right: feedEntryFromRow({ row: bySlug.get(pair[1])! }),
    },
  }

  return respond({ status: 200, body })
}
