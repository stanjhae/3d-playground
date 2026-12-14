import { type SupabaseClient, createClient, isAuthRetryableFetchError } from '@supabase/supabase-js'

import type { CanonicalDocument } from '../canonical-document.ts'
import type { ContentHash } from '../canonical-hash.ts'
import {
  IMAGE_LIMITS,
  IMAGE_REJECT_MESSAGES,
  type ImageMimeType,
  type ImageRejectReason,
  validateImage,
} from '../image-validate.ts'
import {
  type ApiError,
  type AssetList,
  type AssetListItem,
  type AssetReservation,
  type AssetResponse,
  type DesignDetails,
  LIBRARY_ASSET_PREFIX,
  MAX_CONTENT_BYTES,
  type DesignComment,
  type FollowState,
  type ProfileResponse,
  type VoteState,
  type VersionDetail,
  type VersionPage,
  type VersionResponse,
  type VersionSummary,
  apiError,
  apiErrorFromDatabase,
  handleFromPath,
  isLivePublication,
  isUuid,
  parseAcceptTermsRequest,
  parseCreateDesignRequest,
  parseDeleteAccountRequest,
  parseProfileRequest,
  parseCommentRequest,
  parseReportRequest,
  parseNameVersionRequest,
  parseRestoreVersionRequest,
  parseSaveVersionRequest,
  parseUpdateDesignRequest,
  parseAssetListQuery,
  parseVersionListQuery,
  parseVersionSeq,
  prepareContent,
  sameEmail,
  unknownLibraryReferences,
  uploadedAssetReferences,
} from './contract.ts'
import { type FeedbackView, parseFeedbackAnswer, storedFeedbackAnswer, summarizeFeedback } from './feedback.ts'
import { colourwayPickView, parseColourwayPick } from './colourway-picks.ts'
import { publicColourways } from '../colourways.ts'
import { json } from './http.ts'
import { recordVoteSignal } from './vote-signals.ts'
import {
  publishVersion,
  readOwnerPublication,
  readPublicDesign,
  readBoard,
  readFollowingBoard,
  readComparison,
  readVoteFeed,
  readPublicProfile,
  readPublicCard,
  readPublicImage,
  unpublish,
  uploadRenders,
  uploadShareCard,
} from './publication.ts'
import { readPublicAsset, readPublicScene } from './public-scene.ts'
import { readRemixInfo, remixCredit, remixLicenceCap, remixPublication } from './remix.ts'
import { EMPTY_MOOD_BOARD, type MoodBoardContent, type MoodBoardResponse, parseMoodBoard } from '../mood-board.ts'
import {
  type OutagePolicy,
  type PublicLimiter,
  decisionFromWait,
  LIMIT_TIMEOUT_MS,
  limiterCall,
  outageDecision,
  refusal,
  sharedLimiter,
} from '../rate-limit.ts'
import { TERMS_VERSION } from '../terms.ts'
import { deleteAccountAndFiles } from './account-deletion.mjs'
import { publicationSlugs, purgePublicImages } from './edge-purge.ts'
import { isQuotaRefusal, recordRefusal, routeLabel } from './refusals.ts'
import { handlePatternMeshes } from './pattern-meshes.ts'
import { handleDesignThumbnail } from './thumbnail.ts'
import { AI_LIMITS, type AiEnv, type AiUsage, aiEnv, parseAiRequest, sketchToOps } from './ai-sketch.ts'
import { parseAiStartRequest, sketchToStart } from './ai-start.ts'
import { patternTemplateFor } from '../pattern/templates.ts'
import { isPublicationSlug } from '../publication-slug.ts'
import { handleMatchups } from './matchups-api.ts'

/**
 * FLP design API (S03 #172) behind `/api/flp/*`. The server is the trust
 * boundary (docs/data-model.md):
 * - the owner comes from a JWT verified with Supabase Auth, never the body;
 * - reads run as that user, so RLS applies even if a filter is wrong;
 * - writes call the service-role `flp_*` functions with re-validated,
 *   re-hashed content;
 * - uploaded images (S01 #170, S02 #171) are validated and normalized here
 *   before a document may reference them.
 */

export type FlpServerEnv = {
  url: string
  publishableKey: string
  secretKey: string
  /** Per-minute overrides (tests); defaults are `RATE_LIMITS`. */
  rateLimits?: Partial<Record<RateBucket, number>>
  /** The AI assist's settings; absent or null, `/ai/*` is 404 (Workflow 1, Tier 3). */
  ai?: AiEnv | null
  /** Tests stub the Anthropic API here. */
  aiFetch?: typeof fetch
  /** Comments and follows (`FLP_COMMUNITY=true`); off, their routes are 404. */
  community?: boolean
}

/**
 * Requests per account per minute (Q02 #187). Autosave sends at most one
 * request every couple of seconds, so `save` only stops runaway clients.
 */
export const RATE_LIMITS = {
  save: 120,
  upload: 20,
  publish: 10,
  details: 30,
  vote: 30,
  report: 5,
  comment: 6,
  follow: 30,
  remix: 10,
  ai: AI_LIMITS.perMinute,
} as const

/** Comments per account per day, on top of the per-minute limit. */
export const COMMENT_DAILY_LIMIT = 60

/** Reports per account per day, on top of the per-minute limit. */
export const REPORT_DAILY_LIMIT = 30

export type RateBucket = keyof typeof RATE_LIMITS

/**
 * What each account bucket does when its count can't be taken (P2; see
 * `src/lib/rate-limit.ts` and docs/abuse.md). Every bucket must choose.
 * - save, details: allow. Blocking a save or rename loses someone's work,
 *   and the account's quotas still cap what is stored.
 * - upload: allow. The per-account storage quota is enforced in the
 *   database whatever the limiter says.
 * - vote: allow. A missed limit on votes is a small, reversible cost.
 * - publish: refuse. Publishing is what puts content in front of the
 *   public; a refused publish loses nothing, and the person can publish
 *   again. A single slow answer is retried first (`limiterCall`).
 */
export const RATE_OUTAGE_POLICY: Record<RateBucket, OutagePolicy> = {
  save: 'allow',
  upload: 'allow',
  publish: 'refuse',
  details: 'allow',
  vote: 'allow',
  // One open report per account and design caps what a missed limit costs.
  report: 'allow',
  // A comment is public text, like a publish: no limiter, no comment.
  comment: 'refuse',
  // A follow is one row per pair and can be undone.
  follow: 'allow',
  // A remix is a private draft: the 20-design and 100 MB quotas cap it in
  // the database whatever the limiter says, as for a create or an upload.
  remix: 'allow',
  // Each sketch costs real money: no limiter, no sketch.
  ai: 'refuse',
}

const RATE_WINDOW_SECONDS = 60

type DesignVersionRow = {
  design_id: string
  seq: number
  kind: VersionResponse['kind']
  content_hash: ContentHash
  restored_from_seq: number | null
  created_at: string
}

type VersionSummaryRow = {
  seq: number
  kind: VersionResponse['kind']
  label: string | null
  content_hash: ContentHash
  restored_from_seq: number | null
  created_at: string
}

type AssetRow = {
  id: string
  owner_id: string
  status: 'staged' | 'ready' | 'rejected'
  rejection_reason: ImageRejectReason | null
  mime_type: ImageMimeType | null
  byte_size: number | null
  width: number | null
  height: number | null
  sha256: string | null
  storage_path: string | null
}

const ASSET_ID = /^asset_[A-Za-z0-9_-]{8,64}$/
const MAX_BODY_BYTES = MAX_CONTENT_BYTES * 2
const ASSET_BUCKET = 'design-assets'
const ASSET_COLUMNS =
  'id, owner_id, status, rejection_reason, mime_type, byte_size, width, height, sha256, storage_path'
const READ_URL_SECONDS = 600
const VERSION_SUMMARY_COLUMNS = 'seq, kind, label, content_hash, restored_from_seq, created_at'

export function flpServerEnv(
  source: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {},
): FlpServerEnv | null {
  const url = source.SUPABASE_URL
  const publishableKey = source.SUPABASE_PUBLISHABLE_KEY
  const secretKey = source.SUPABASE_SECRET_KEY

  return url && publishableKey && secretKey
    ? { url, publishableKey, secretKey, ai: aiEnv(source), community: source.FLP_COMMUNITY === 'true' }
    : null
}

/** JSON response, or an empty one for 204. */
function respond({ status, body }: { status: number; body?: unknown }) {
  return status === 204
    ? new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })
    : json({ status, body })
}

function fromError({ error }: { error: ApiError }) {
  return json({ status: error.status, body: error.body })
}

function internalError() {
  return json({
    status: 500,
    body: { error: { code: 'internal', message: 'Something went wrong' } },
  })
}

function versionResponse({ row }: { row: DesignVersionRow }): VersionResponse {
  return {
    designId: row.design_id,
    seq: row.seq,
    kind: row.kind,
    contentHash: row.content_hash,
    restoredFromSeq: row.restored_from_seq,
    createdAt: row.created_at,
  }
}

/**
 * Mutations refuse a cross-origin `Origin` (Q02 #187). The bearer token is
 * the credential, so this is defence in depth against CSRF, not access
 * control; a missing `Origin` (curl, server-to-server) is allowed.
 */
export function crossOriginMutation({ request }: { request: Request }) {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
    return false
  }

  const origin = request.headers.get('origin')
  return origin !== null && origin !== new URL(request.url).origin
}

/** Splits `/api/flp/designs/:id/versions` (or a rewritten `?path=`). */
export function flpRoute({ request }: { request: Request }) {
  const url = new URL(request.url)
  const rewritten = url.searchParams.get('path')
  const path = rewritten ?? url.pathname.replace(/^\/api\/flp\/?/, '')
  return path.split('/').filter(Boolean)
}

async function readJson({ request }: { request: Request }) {
  const length = Number(request.headers.get('content-length') ?? '0')

  if (length > MAX_BODY_BYTES) {
    return { ok: false as const, error: apiError({ code: 'too_large', message: 'Request is too large' }) }
  }

  const text = await request.text()

  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { ok: false as const, error: apiError({ code: 'too_large', message: 'Request is too large' }) }
  }

  try {
    return { ok: true as const, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false as const, error: apiError({ code: 'invalid', message: 'Request body is not JSON' }) }
  }
}

/**
 * Thrown when Supabase Auth can't say whether a session is valid (a network
 * failure, a 5xx). Answered once, in {@link handleFlpRequest}, with a 503:
 * a 401 would make the browser drop a session that is still good, signing
 * everyone out during an Auth outage.
 */
export class AuthUnavailable extends Error {
  constructor(options?: { cause?: unknown }) {
    super('auth unavailable', options)
    this.name = 'AuthUnavailable'
  }
}

/** An Auth failure that says nothing about the token: it may work on a retry. */
export function authOutage({ error }: { error: { name?: string; status?: number } }) {
  return isAuthRetryableFetchError(error) || error.status === undefined || error.status === 0 || error.status >= 500
}

/**
 * The account behind the request's bearer token, or null without one or
 * with one Auth refuses. Throws {@link AuthUnavailable} when Auth can't be
 * asked, so an outage is never read as "signed out".
 */
async function verifiedUser({
  request,
  admin,
}: {
  request: Request
  admin: SupabaseClient
}) {
  const header = request.headers.get('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''

  if (!token) {
    return null
  }

  let answer: Awaited<ReturnType<SupabaseClient['auth']['getUser']>>

  try {
    answer = await admin.auth.getUser(token)
  } catch (error) {
    throw new AuthUnavailable({ cause: error })
  }

  const { data, error } = answer

  if (error && authOutage({ error })) {
    throw new AuthUnavailable({ cause: error })
  }

  return error || !data.user ? null : { userId: data.user.id, email: data.user.email ?? null, token }
}

/**
 * The viewer on a route anyone may read: a GET answers as signed out when
 * Auth can't be asked (the count, comments and feed stay up during an Auth
 * outage); a write still gets {@link AuthUnavailable}'s 503.
 */
async function viewerOf({ request, admin }: { request: Request; admin: SupabaseClient }) {
  try {
    return await verifiedUser({ request, admin })
  } catch (error) {
    if (error instanceof AuthUnavailable && request.method === 'GET') {
      return null
    }

    throw error
  }
}

function authUnavailable() {
  return Response.json(
    { error: { code: 'unavailable', message: 'This isn’t available right now. Try again later.' } },
    { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } },
  )
}

async function callWrite({
  admin,
  fn,
  args,
  status,
}: {
  admin: SupabaseClient
  fn: string
  args: Record<string, unknown>
  status: number
}) {
  const { data, error } = await admin.rpc(fn, args).single<DesignVersionRow>()

  if (error) {
    return writeFailed({ fn, error })
  }

  return json({ status, body: versionResponse({ row: data }) })
}

function assetNotFound() {
  return apiError({ code: 'not_found', message: 'Asset not found' })
}

/**
 * A document may only reference library graphics or the caller's own
 * ready uploads. Read as the user, so another owner's id looks missing.
 */
async function unusableAssets({
  asUser,
  document,
}: {
  asUser: SupabaseClient
  document: CanonicalDocument
}) {
  const unknownLibrary = unknownLibraryReferences({ document }).map(({ path }) => ({
    path,
    message: 'not a library graphic',
  }))
  const references = uploadedAssetReferences({ document })

  if (references.length === 0) {
    return unknownLibrary.length > 0
      ? fromError({
          error: apiError({ code: 'invalid', message: 'Design references unavailable images', issues: unknownLibrary }),
        })
      : null
  }

  const { data, error } = await asUser
    .from('assets')
    .select('id')
    .eq('status', 'ready')
    .in('id', [...new Set(references.map(({ assetId }) => assetId))])

  if (error) {
    console.error('flp asset check failed', { code: error.code })
    return internalError()
  }

  const ready = new Set(data.map((row) => row.id as string))
  const issues = [
    ...unknownLibrary,
    ...references
      .filter(({ assetId }) => !ready.has(assetId))
      .map(({ path }) => ({ path, message: 'asset is not uploaded and ready' })),
  ]

  return issues.length > 0
    ? fromError({ error: apiError({ code: 'invalid', message: 'Design references unavailable images', issues }) })
    : null
}

function newAssetId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  // Hex never spells the `asset_lib_` library prefix.
  return `asset_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

async function assetResponse({
  asUser,
  row,
}: {
  asUser: SupabaseClient
  row: AssetRow
}): Promise<AssetResponse | null> {
  if (row.status === 'staged') {
    return { assetId: row.id, status: 'staged' }
  }

  if (row.status === 'rejected') {
    return { assetId: row.id, status: 'rejected', reason: row.rejection_reason ?? 'corrupt' }
  }

  // Signed as the user, so the bucket's owner-prefix policy applies too.
  const { data, error } = await asUser.storage
    .from(ASSET_BUCKET)
    .createSignedUrl(row.storage_path ?? '', READ_URL_SECONDS)

  if (error || !data) {
    console.error('flp asset sign failed', { message: error?.message })
    return null
  }

  return {
    assetId: row.id,
    status: 'ready',
    mimeType: row.mime_type ?? 'image/png',
    width: row.width ?? 0,
    height: row.height ?? 0,
    byteSize: row.byte_size ?? 0,
    sha256: row.sha256 ?? '',
    readUrl: data.signedUrl,
    readUrlExpiresIn: READ_URL_SECONDS,
  }
}

async function readAsset({ asUser, assetId }: { asUser: SupabaseClient; assetId: string }) {
  const { data, error } = await asUser
    .from('assets')
    .select(ASSET_COLUMNS)
    .eq('id', assetId)
    .maybeSingle<AssetRow>()

  if (error) {
    console.error('flp asset read failed', { code: error.code })
    return { ok: false as const }
  }

  return { ok: true as const, row: data }
}

async function settledResponse({
  asUser,
  row,
}: {
  asUser: SupabaseClient
  row: AssetRow
}) {
  if (row.status === 'rejected') {
    const reason = row.rejection_reason ?? 'corrupt'
    return fromError({
      error: apiError({ code: 'invalid', message: IMAGE_REJECT_MESSAGES[reason], reason }),
    })
  }

  const body = await assetResponse({ asUser, row })
  return body ? json({ status: 200, body }) : internalError()
}

/**
 * Downloads the staged original, validates and normalizes it, stores the
 * normalized bytes and settles the row. Safe to repeat or race: settled
 * rows never change, the normalized object is deterministic, and the
 * transition only applies while the row is still staged.
 */
async function finalizeAsset({
  admin,
  asUser,
  row,
}: {
  admin: SupabaseClient
  asUser: SupabaseClient
  row: AssetRow
}) {
  const bucket = admin.storage.from(ASSET_BUCKET)
  const originalPath = `${row.owner_id}/${row.id}/original`
  const { data: blob, error: downloadError } = await bucket.download(originalPath)

  if (downloadError || !blob) {
    // A racing finalize may have settled the row and removed the original.
    const again = await readAsset({ asUser, assetId: row.id })

    if (again.ok && again.row && again.row.status !== 'staged') {
      return settledResponse({ asUser, row: again.row })
    }

    return fromError({
      error: apiError({ code: 'conflict', message: 'The upload has not been received yet' }),
    })
  }

  const bytes = new Uint8Array(await blob.arrayBuffer())
  const result = await validateImage({ bytes })
  const settle = result.ok
    ? {
        status: 'ready',
        mime_type: result.image.mimeType,
        byte_size: result.image.byteSize,
        width: result.image.width,
        height: result.image.height,
        sha256: result.image.sha256,
        storage_path: `${row.owner_id}/${row.id}/normalized`,
      }
    : { status: 'rejected', rejection_reason: result.reason }

  if (result.ok) {
    const { error } = await bucket.upload(settle.storage_path as string, result.image.bytes, {
      contentType: result.image.mimeType,
      upsert: true,
    })

    if (error) {
      console.error('flp asset store failed', { message: error.message })
      return internalError()
    }
  }

  const { error: updateError } = await admin
    .from('assets')
    .update(settle)
    .eq('id', row.id)
    .eq('owner_id', row.owner_id)
    .eq('status', 'staged')

  if (updateError) {
    // The normalized copy is useless without a ready row (e.g. the upload
    // quota is full), so it is not kept.
    if (result.ok) {
      await bucket.remove([settle.storage_path as string])
    }

    return writeFailed({ fn: 'asset settle', error: updateError })
  }

  // The original may hold private metadata; only normalized bytes are kept.
  await bucket.remove([originalPath])

  const settled = await readAsset({ asUser, assetId: row.id })

  if (!settled.ok || !settled.row) {
    return internalError()
  }

  return settledResponse({ asUser, row: settled.row })
}

/**
 * `GET /assets`: the caller's ready uploads, newest first, so the studio can
 * place one again without uploading it twice. Read and signed as the user,
 * so RLS and the bucket's owner-prefix policy decide what is listed;
 * staged and rejected uploads have nothing to show and are left out.
 */
async function listAssets({ request, asUser, userId }: { request: Request; asUser: SupabaseClient; userId: string }) {
  const parsed = parseAssetListQuery({ params: new URL(request.url).searchParams })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  const { before, limit } = parsed.query
  let query = asUser
    .from('assets')
    .select(`${ASSET_COLUMNS}, created_at`)
    // RLS already limits this to the caller; the filter also uses the owner index.
    .eq('owner_id', userId)
    .eq('status', 'ready')
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(limit + 1)

  if (before) {
    query = query.lt('created_at', before)
  }

  const { data, error } = await query.returns<Array<AssetRow & { created_at: string }>>()

  if (error) {
    console.error('flp asset list failed', { code: error.code })
    return internalError()
  }

  const page = data.slice(0, limit)
  const paths = page.map((row) => row.storage_path ?? '')
  const signed = paths.length > 0
    ? await asUser.storage.from(ASSET_BUCKET).createSignedUrls(paths, READ_URL_SECONDS)
    : { data: [], error: null }

  if (signed.error) {
    console.error('flp asset list sign failed', { message: signed.error.message })
    return internalError()
  }

  const urls = new Map((signed.data ?? []).flatMap((entry) => (entry.signedUrl && entry.path ? [[entry.path, entry.signedUrl]] : [])))
  // An upload whose bytes are gone can't be placed again, so it isn't offered.
  const items: AssetListItem[] = page.flatMap((row) => {
    const readUrl = urls.get(row.storage_path ?? '')

    return readUrl
      ? [{
          assetId: row.id,
          mimeType: row.mime_type ?? 'image/png',
          width: row.width ?? 0,
          height: row.height ?? 0,
          byteSize: row.byte_size ?? 0,
          createdAt: row.created_at,
          readUrl,
        }]
      : []
  })
  const body: AssetList = {
    items,
    readUrlExpiresIn: READ_URL_SECONDS,
    nextBefore: data.length > limit ? (page.at(-1)?.created_at ?? null) : null,
  }

  return json({ status: 200, body })
}

async function handleAssetRequest({
  request,
  admin,
  asUser,
  userId,
  assetId,
  action,
}: {
  request: Request
  admin: SupabaseClient
  asUser: SupabaseClient
  userId: string
  assetId: string | undefined
  action: string | undefined
}) {
  // POST /assets — reserve a staged asset and a signed upload URL.
  if (request.method === 'POST' && !assetId) {
    const id = newAssetId()
    const { error } = await admin.from('assets').insert({ id, owner_id: userId })

    if (error) {
      // Too many staged uploads waiting (FL429) is the account's limit, not a fault.
      const mapped = apiErrorFromDatabase({ code: error.code, message: error.message, details: error.details })

      if (mapped) {
        return fromError({ error: mapped })
      }

      console.error('flp asset reserve failed', { code: error.code })
      return internalError()
    }

    const { data, error: signError } = await admin.storage
      .from(ASSET_BUCKET)
      .createSignedUploadUrl(`${userId}/${id}/original`)

    if (signError || !data) {
      console.error('flp asset upload sign failed', { message: signError?.message })
      return internalError()
    }

    const body: AssetReservation = {
      assetId: id,
      status: 'staged',
      upload: { url: data.signedUrl, method: 'PUT', maxBytes: IMAGE_LIMITS.maxBytes },
    }
    return json({ status: 201, body })
  }

  // GET /assets — the caller's earlier uploads (the Uploads tray).
  if (request.method === 'GET' && !assetId) {
    return listAssets({ request, asUser, userId })
  }

  const isStatus = request.method === 'GET' && !action
  const isFinalize = request.method === 'POST' && action === 'finalize'

  if (!assetId || (!isStatus && !isFinalize)) {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const found = await readAsset({ asUser, assetId })

  if (!found.ok) {
    return internalError()
  }

  if (!found.row) {
    return fromError({ error: assetNotFound() })
  }

  // GET /assets/:id — status, and a signed read URL once ready.
  if (isStatus) {
    const body = await assetResponse({ asUser, row: found.row })
    return body ? json({ status: 200, body }) : internalError()
  }

  // POST /assets/:id/finalize — validate, normalize and settle.
  return found.row.status === 'staged'
    ? finalizeAsset({ admin, asUser, row: found.row })
    : settledResponse({ asUser, row: found.row })
}

function designNotFound() {
  return fromError({ error: apiError({ code: 'not_found', message: 'Design not found' }) })
}

function versionSummary({ row }: { row: VersionSummaryRow }): VersionSummary {
  return {
    seq: row.seq,
    kind: row.kind,
    label: row.label,
    contentHash: row.content_hash,
    restoredFromSeq: row.restored_from_seq,
    createdAt: row.created_at,
  }
}

/**
 * History reads (S07 #176), all as the user so RLS applies: another
 * owner's design, a missing one and a missing version are the same 404.
 * - `GET /designs/:id/versions?before=<seq>&limit=<n>`: newest first.
 * - `GET /designs/:id/versions/:seq`: one version's content, for preview.
 */
async function handleVersionHistory({
  request,
  asUser,
  designId,
  seqSegment,
}: {
  request: Request
  asUser: SupabaseClient
  designId: string
  seqSegment: string | undefined
}) {
  const seq = seqSegment === undefined ? null : parseVersionSeq({ segment: seqSegment })

  if (seqSegment !== undefined && seq === null) {
    return designNotFound()
  }

  const { data: design, error: designError } = await asUser
    .from('designs')
    .select('id, head_seq')
    .eq('id', designId)
    .maybeSingle<{ id: string; head_seq: number | null }>()

  if (designError) {
    console.error('flp history design read failed', { code: designError.code })
    return internalError()
  }

  if (!design) {
    return designNotFound()
  }

  if (seq !== null) {
    const { data, error } = await asUser
      .from('design_versions')
      .select(`${VERSION_SUMMARY_COLUMNS}, content`)
      .eq('design_id', designId)
      .eq('seq', seq)
      .maybeSingle<VersionSummaryRow & { content: VersionDetail['content'] }>()

    if (error) {
      console.error('flp version read failed', { code: error.code })
      return internalError()
    }

    if (!data) {
      return fromError({ error: apiError({ code: 'not_found', message: 'Version not found' }) })
    }

    const body: VersionDetail = { ...versionSummary({ row: data }), designId, content: data.content }
    return json({ status: 200, body })
  }

  const parsed = parseVersionListQuery({ params: new URL(request.url).searchParams })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  const { before, limit } = parsed.query
  let query = asUser
    .from('design_versions')
    .select(VERSION_SUMMARY_COLUMNS)
    .eq('design_id', designId)
    .order('seq', { ascending: false })
    // One extra row says whether an older page exists.
    .limit(limit + 1)

  if (before !== null) {
    query = query.lt('seq', before)
  }

  const [{ data: rows, error }, { data: publication, error: publicationError }] = await Promise.all([
    query.returns<VersionSummaryRow[]>(),
    asUser
      .from('publications')
      .select('version_seq')
      .eq('design_id', designId)
      .in('status', ['published', 'unlisted'])
      .maybeSingle<{ version_seq: number | null }>(),
  ])

  if (error || publicationError) {
    console.error('flp history read failed', { code: error?.code ?? publicationError?.code })
    return internalError()
  }

  const page = rows.slice(0, limit)
  const body: VersionPage = {
    headSeq: design.head_seq,
    publishedSeq: publication?.version_seq ?? null,
    versions: page.map((row) => versionSummary({ row })),
    nextBefore: rows.length > limit ? (page.at(-1)?.seq ?? null) : null,
  }
  return json({ status: 200, body })
}

function writeFailed({ fn, error }: { fn: string; error: { code: string; message: string; details?: string } }) {
  const mapped = apiErrorFromDatabase({ code: error.code, message: error.message, details: error.details })

  if (mapped) {
    return fromError({ error: mapped })
  }

  console.error('flp write failed', { fn, code: error.code })
  return internalError()
}

// PATCH /designs/:id/versions/:seq — name a saved version, or take its name
// off. The version itself, and the head, stay as they are (2 Dec).
async function nameVersion({
  request,
  admin,
  userId,
  designId,
  seqSegment,
}: {
  request: Request
  admin: SupabaseClient
  userId: string
  designId: string
  seqSegment: string
}) {
  const seq = parseVersionSeq({ segment: seqSegment })

  if (seq === null) {
    return designNotFound()
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseNameVersionRequest({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  const { data, error } = await admin
    .rpc('flp_name_version', {
      p_owner_id: userId,
      p_design_id: designId,
      p_seq: seq,
      p_label: parsed.request.label,
    })
    .single<VersionSummaryRow>()

  if (error) {
    return writeFailed({ fn: 'flp_name_version', error })
  }

  return json({ status: 200, body: versionSummary({ row: data }) })
}

// PATCH /designs/:id — rename or describe; history is untouched (A06 #150).
async function updateDesign({
  request,
  admin,
  userId,
  designId,
}: {
  request: Request
  admin: SupabaseClient
  userId: string
  designId: string
}) {
  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseUpdateDesignRequest({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  const { data, error } = await admin
    .rpc('flp_update_design', {
      p_owner_id: userId,
      p_design_id: designId,
      p_title: parsed.request.title ?? null,
      p_description: parsed.request.description ?? null,
    })
    .single<{ id: string; title: string; description: string; updated_at: string }>()

  if (error) {
    return writeFailed({ fn: 'flp_update_design', error })
  }

  const details: DesignDetails = {
    id: data.id,
    title: data.title,
    description: data.description,
    updatedAt: data.updated_at,
  }
  return json({ status: 200, body: details })
}

/** Storage lists (and removes) at most this many entries per call. */
const STORAGE_PAGE = 1000
const FOLDER_LISTS_AT_ONCE = 8

/**
 * Every entry of one storage folder, a page at a time. A failed page is
 * logged and ends the listing: whatever it missed stays for the retention
 * sweep, as a failed removal does.
 */
async function listFolder({ admin, path, designId }: { admin: SupabaseClient; path: string; designId: string }) {
  const entries: { id: string | null; name: string }[] = []

  for (let offset = 0; ; offset += STORAGE_PAGE) {
    const { data, error } = await admin.storage.from(ASSET_BUCKET).list(path, { limit: STORAGE_PAGE, offset })

    if (error) {
      console.error('flp storage list failed', { designId, message: error.message })
      return entries
    }

    entries.push(...(data ?? []))

    if (!data || data.length < STORAGE_PAGE) {
      return entries
    }
  }
}

/** Every stored object under `<owner>/<design>/`, one folder level deep. */
async function designObjectPaths({
  admin,
  userId,
  designId,
}: {
  admin: SupabaseClient
  userId: string
  designId: string
}) {
  const root = `${userId}/${designId}`
  const entries = await listFolder({ admin, path: root, designId })
  // Folders (v<seq>) have no id; files directly under the design do.
  const paths = entries.filter((entry) => entry.id).map((entry) => `${root}/${entry.name}`)
  const folders = entries.filter((entry) => !entry.id).map((entry) => `${root}/${entry.name}`)

  // A few folders at a time: one design can have many versions with renders.
  for (let start = 0; start < folders.length; start += FOLDER_LISTS_AT_ONCE) {
    const listed = await Promise.all(
      folders.slice(start, start + FOLDER_LISTS_AT_ONCE).map(async (folder) =>
        (await listFolder({ admin, path: folder, designId })).map((file) => `${folder}/${file.name}`),
      ),
    )
    paths.push(...listed.flat())
  }

  return paths
}

/**
 * After a publication change that succeeded, takes the design's pictures off
 * Vercel's edge (`edge-purge.ts`). The revoked row keeps its slug, so it is
 * read after the change.
 */
async function purgedAfter({ admin, designId, response }: { admin: SupabaseClient; designId: string; response: Response }) {
  if (response.ok) {
    await purgePublicImages({ slugs: await publicationSlugs({ admin, designId }) })
  }

  return response
}

// DELETE /designs/:id — revokes any publication, deletes the design with
// its history and render files (A07 #151). Uploaded originals are account
// assets and stay for the owner's other designs.
async function deleteDesign({
  admin,
  userId,
  designId,
}: {
  admin: SupabaseClient
  userId: string
  designId: string
}) {
  // Read first: the publication may go with the design.
  const slugs = await publicationSlugs({ admin, designId })
  const { error } = await admin.rpc('flp_delete_design', {
    p_owner_id: userId,
    p_design_id: designId,
  })

  if (error) {
    return writeFailed({ fn: 'flp_delete_design', error })
  }

  await purgePublicImages({ slugs })

  const paths = await designObjectPaths({ admin, userId, designId })

  for (let start = 0; start < paths.length; start += STORAGE_PAGE) {
    const removed = await admin.storage.from(ASSET_BUCKET).remove(paths.slice(start, start + STORAGE_PAGE))

    // The rows are gone and the files are private, so a failed cleanup
    // exposes nothing; log it for the retention sweep (S09 #178).
    if (removed.error) {
      console.error('flp render cleanup failed', { designId })
    }
  }

  return respond({ status: 204 })
}

type MoodBoardRow = { revision: number; content: MoodBoardContent; updated_at: string }

/**
 * The design's private mood board (4 Dec), stored apart from its versions so
 * publishing and remixing never see it.
 * - `GET /designs/:id/mood-board`: read as the owner (RLS); a design with no
 *   board yet answers an empty one at revision 0.
 * - `POST /designs/:id/mood-board` `{ baseRevision, content }`: saves the
 *   whole board if `baseRevision` is still the latest, else `409` with the
 *   current revision as `headSeq`.
 */
async function handleMoodBoard({
  request,
  admin,
  asUser,
  userId,
  designId,
}: {
  request: Request
  admin: SupabaseClient
  asUser: SupabaseClient
  userId: string
  designId: string
}) {
  if (request.method === 'GET') {
    const [{ data: design, error: designError }, { data: board, error: boardError }] = await Promise.all([
      asUser.from('designs').select('id').eq('id', designId).maybeSingle<{ id: string }>(),
      asUser
        .from('design_mood_boards')
        .select('revision, content, updated_at')
        .eq('design_id', designId)
        .maybeSingle<MoodBoardRow>(),
    ])

    if (designError || boardError) {
      console.error('flp mood board read failed', { code: designError?.code ?? boardError?.code })
      return internalError()
    }

    if (!design) {
      return designNotFound()
    }

    const body: MoodBoardResponse = board
      ? { revision: board.revision, content: board.content, updatedAt: board.updated_at }
      : { revision: 0, content: EMPTY_MOOD_BOARD, updatedAt: null }
    return json({ status: 200, body })
  }

  if (request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const value = body.value as { baseRevision?: unknown; content?: unknown } | null

  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).some((key) => key !== 'baseRevision' && key !== 'content') ||
    !Number.isInteger(value.baseRevision) ||
    (value.baseRevision as number) < 0
  ) {
    return fromError({ error: apiError({ code: 'invalid', message: 'Send { baseRevision, content }' }) })
  }

  const parsed = parseMoodBoard({ value: value.content })

  if (!parsed.ok) {
    return fromError({ error: apiError({ code: 'invalid', message: 'The mood board is not valid', issues: parsed.issues }) })
  }

  const { data, error } = await admin
    .rpc('flp_save_mood_board', {
      p_owner_id: userId,
      p_design_id: designId,
      p_base_revision: value.baseRevision,
      p_content: parsed.board,
    })
    .single<MoodBoardRow>()

  if (error) {
    return writeFailed({ fn: 'flp_save_mood_board', error })
  }

  const saved: MoodBoardResponse = { revision: data.revision, content: data.content, updatedAt: data.updated_at }
  return json({ status: 200, body: saved })
}

// GET/POST /profile — the name shown on published designs (A06 #150).
async function handleProfile({
  request,
  admin,
  asUser,
  userId,
}: {
  request: Request
  admin: SupabaseClient
  asUser: SupabaseClient
  userId: string
}) {
  if (request.method === 'GET') {
    const { data, error } = await asUser
      .from('profiles')
      .select('display_name, handle, profile_public, terms_version, terms_accepted_at')
      .maybeSingle()

    // A failed read must not look like "no public name" (#150).
    if (error) {
      console.error('flp profile read failed', { code: error.code, message: error.message })
      return internalError()
    }

    return json({ status: 200, body: profileResponse({ row: data }) })
  }

  if (request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseProfileRequest({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  let row: ProfileRow | null = null

  if (parsed.request.displayName !== undefined) {
    const { data, error } = await admin
      .rpc('flp_set_display_name', { p_owner_id: userId, p_display_name: parsed.request.displayName })
      .single<ProfileRow>()

    if (error) {
      return writeFailed({ fn: 'flp_set_display_name', error })
    }

    row = data
  }

  if (parsed.request.profilePublic !== undefined) {
    const { data, error } = await admin
      .rpc('flp_set_public_profile', {
        p_owner_id: userId,
        p_handle: parsed.request.handle ?? null,
        p_public: parsed.request.profilePublic,
      })
      .single<ProfileRow>()

    if (error) {
      return writeFailed({ fn: 'flp_set_public_profile', error })
    }

    row = data
  }

  return json({ status: 200, body: profileResponse({ row }) })
}

type ProfileRow = {
  display_name: string | null
  handle: string | null
  profile_public: boolean
  terms_version: string | null
  terms_accepted_at: string | null
}

function profileResponse({ row }: { row: ProfileRow | null }): ProfileResponse {
  return {
    displayName: row?.display_name ?? null,
    handle: row?.handle ?? null,
    profilePublic: row?.profile_public ?? false,
    termsVersion: row?.terms_version ?? null,
    termsAcceptedAt: row?.terms_accepted_at ?? null,
  }
}

// POST /terms — the account accepts the terms in force (P1). Only the
// current version is recorded: a page left open across a terms change is
// told to reload and read the new ones.
async function acceptTerms({
  request,
  admin,
  userId,
}: {
  request: Request
  admin: SupabaseClient
  userId: string
}) {
  if (request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseAcceptTermsRequest({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  if (parsed.request.version !== TERMS_VERSION) {
    return fromError({
      error: apiError({ code: 'conflict', message: 'The terms have changed. Reload the page to read the current terms.' }),
    })
  }

  const { data, error } = await admin
    .rpc('flp_accept_terms', { p_owner_id: userId, p_version: TERMS_VERSION })
    .single<ProfileRow>()

  if (error) {
    return writeFailed({ fn: 'flp_accept_terms', error })
  }

  return json({ status: 200, body: profileResponse({ row: data }) })
}

// DELETE /account — the caller deletes their own account and everything it
// stored (P1), with the same steps as scripts/delete-account.mjs. The body
// repeats the account's email as the confirmation. Other devices' sessions
// stop working once the account is gone.
async function deleteOwnAccount({
  request,
  admin,
  userId,
  email,
}: {
  request: Request
  admin: SupabaseClient
  userId: string
  email: string | null
}) {
  if (request.method !== 'DELETE') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseDeleteAccountRequest({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  if (!sameEmail({ typed: parsed.request.confirmEmail, account: email })) {
    return fromError({
      error: apiError({
        code: 'invalid',
        message: 'Type the email address you sign in with',
        issues: [{ path: '$.confirmEmail', message: 'does not match this account' }],
      }),
    })
  }

  // Every link the account published, read before its rows go.
  const slugs = await publicationSlugs({ admin, ownerId: userId })

  try {
    await deleteAccountAndFiles({ admin, userId })
    await purgePublicImages({ slugs })
  } catch (error) {
    // Nothing is half-visible: files are private, and the account and its
    // rows stay until a retry (or scripts/delete-account.mjs) finishes.
    console.error('flp account deletion failed', {
      stage: (error as { stage?: string }).stage ?? 'unknown',
    })
    return internalError()
  }

  return respond({ status: 204 })
}

function designUnavailable() {
  return fromError({ error: apiError({ code: 'not_found', message: 'This design is not available' }) })
}

/**
 * GET /public/:slug/vote — the count, and whether the caller voted (false
 * signed out). POST casts the caller's vote and DELETE retracts it; both
 * need a session and are idempotent (V1). Never cached: the share page
 * itself is, so the count is read here.
 */
async function handleVote({
  request,
  env,
  slug,
}: {
  request: Request
  env: FlpServerEnv
  slug: string | undefined
}) {
  const admin = createClient(env.url, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const write = request.method === 'POST' || request.method === 'DELETE'

  if (!write && request.method !== 'GET') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  // Signed out may read the count; a stale token reads as signed out.
  const user = await viewerOf({ request, admin })

  if (write && !user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (!slug || !isPublicationSlug(slug)) {
    return designUnavailable()
  }

  if (write && user) {
    const limited = await rateLimited({ admin, userId: user.userId, bucket: 'vote', env })

    if (limited) {
      return limited
    }
  }

  // Voting takes the current terms, like the studio; reading the count doesn't.
  if (request.method === 'POST' && user) {
    const terms = await termsRefusal({ admin, userId: user.userId, message: 'Accept the current terms to vote' })

    if (terms) {
      return terms
    }
  }

  let deviceId: string | null = null

  if (request.method === 'POST' && request.headers.get('content-type')?.includes('application/json')) {
    const body = await readJson({ request })
    const record = body.ok && body.value && typeof body.value === 'object' ? (body.value as { deviceId?: unknown }) : null
    deviceId = typeof record?.deviceId === 'string' ? record.deviceId : null
  }

  const fn = request.method === 'POST' ? 'flp_cast_vote' : request.method === 'DELETE' ? 'flp_retract_vote' : 'flp_vote_state'
  const args = write ? { p_voter_id: user!.userId, p_slug: slug } : { p_slug: slug, p_voter_id: user?.userId ?? null }
  const { data, error } = await admin.rpc(fn, args).single<{
    vote_count: number
    voted: boolean
    counts_from: string | null
    pending_count?: number | null
    own?: boolean | null
    viewer_counts_from?: string | null
  }>()

  if (error) {
    if (error.code === 'FL409') {
      return fromError({ error: apiError({ code: 'own_design', message: 'You can’t vote for your own design' }) })
    }

    return error.code === 'FL404' ? designUnavailable() : writeFailed({ fn, error })
  }

  // A new account's vote is kept but counts later (docs/abuse.md): say when,
  // and how many such votes wait beside the count.
  const state: VoteState = {
    count: data.vote_count,
    voted: data.voted,
    pending: data.pending_count ?? 0,
    own: data.own ?? false,
    ...(data.counts_from ? { countsFrom: new Date(data.counts_from).toISOString() } : {}),
    ...(data.viewer_counts_from ? { votesCountFrom: new Date(data.viewer_counts_from).toISOString() } : {}),
  }

  if (request.method === 'POST' && user) {
    try {
      await recordVoteSignal({ admin, slug, voterId: user.userId, deviceId, secret: env.secretKey })
    } catch (error) {
      console.error('vote signal failed', { code: error instanceof Error ? error.message : 'unknown' })
    }
  }

  return json({ status: 200, body: state })
}

/**
 * GET /public/:slug/feedback — the caller's answer, or the owner's totals
 * for the live version. POST saves one answer for the account that voted.
 */
async function handleFeedback({
  request,
  env,
  slug,
}: {
  request: Request
  env: FlpServerEnv
  slug: string | undefined
}) {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const user = await viewerOf({ request, admin })

  if (request.method === 'POST' && !user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (!slug || !isPublicationSlug(slug)) {
    return designUnavailable()
  }

  const publication = await admin
    .from('publications')
    .select('owner_id, version_seq, status')
    .eq('slug', slug)
    .maybeSingle<{ owner_id: string; version_seq: number | null; status: string }>()

  if (publication.error) {
    return writeFailed({ fn: 'publication_feedback', error: publication.error })
  }

  // Only listed designs: answers follow a vote, and link-only designs take none.
  if (!publication.data || publication.data.status !== 'published' || publication.data.version_seq == null) {
    return designUnavailable()
  }

  const seq = publication.data.version_seq
  const owner = user?.userId === publication.data.owner_id

  if (request.method === 'GET' && owner && user) {
    const rows = await admin
      .from('publication_feedback')
      .select('would_wear, price_band, size_label, tags, note')
      .eq('slug', slug)
      .eq('version_seq', seq)

    if (rows.error) {
      return writeFailed({ fn: 'publication_feedback', error: rows.error })
    }

    const answers = (rows.data ?? []).flatMap((row) => {
      const answer = storedFeedbackAnswer({
        row: {
          wouldWear: row.would_wear,
          priceBand: row.price_band,
          size: row.size_label,
          tags: row.tags,
          note: row.note,
        },
      })

      return answer ? [answer] : []
    })
    const view: FeedbackView = { role: 'owner', summary: summarizeFeedback({ seq, answers }) }

    return json({ status: 200, body: view })
  }

  if (request.method === 'GET') {
    const own = user
      ? await admin
          .from('publication_feedback')
          .select('would_wear, price_band, size_label, tags, note')
          .eq('slug', slug)
          .eq('voter_id', user.userId)
          .eq('version_seq', seq)
          .maybeSingle<{ would_wear: boolean; price_band: string; size_label: string | null; tags: string[] | null; note: string | null }>()
      : { data: null, error: null }

    if (own.error) {
      return writeFailed({ fn: 'publication_feedback', error: own.error })
    }

    const view: FeedbackView = {
      role: 'voter',
      seq,
      answer: own.data
        ? storedFeedbackAnswer({
            row: {
              wouldWear: own.data.would_wear,
              priceBand: own.data.price_band,
              size: own.data.size_label,
              tags: own.data.tags,
              note: own.data.note,
            },
          })
        : null,
    }

    return json({ status: 200, body: view })
  }

  if (!user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (owner) {
    return fromError({ error: apiError({ code: 'own_design', message: 'You can’t leave feedback on your own design' }) })
  }

  const limited = await rateLimited({ admin, userId: user.userId, bucket: 'vote', env })

  if (limited) {
    return limited
  }

  const terms = await termsRefusal({ admin, userId: user.userId, message: 'Accept the current terms to leave feedback' })

  if (terms) {
    return terms
  }

  const voted = await admin
    .from('publication_votes')
    .select('voter_id')
    .eq('slug', slug)
    .eq('voter_id', user.userId)
    .maybeSingle()

  if (voted.error) {
    return writeFailed({ fn: 'publication_feedback', error: voted.error })
  }

  if (!voted.data) {
    return fromError({ error: apiError({ code: 'invalid', message: 'Vote before you leave feedback' }) })
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseFeedbackAnswer({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  const saved = await admin.from('publication_feedback').upsert(
    {
      slug,
      voter_id: user.userId,
      version_seq: seq,
      would_wear: parsed.answer.wouldWear,
      price_band: parsed.answer.priceBand,
      size_label: parsed.answer.size,
      tags: parsed.answer.tags,
      note: parsed.answer.note,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'slug,voter_id,version_seq' },
  )

  if (saved.error) {
    return writeFailed({ fn: 'publication_feedback', error: saved.error })
  }

  const view: FeedbackView = { role: 'voter', seq, answer: parsed.answer }

  return json({ status: 200, body: view })
}

/**
 * GET /public/:slug/colourway — picks per colourway the published version
 * offers, and the caller's own (2 Dec). POST `{ colourwayId }` sets the
 * caller's favourite and DELETE takes it back; both need a session, and
 * the owner can't pick on their own design. Separate from the vote.
 */
async function handleColourwayPick({
  request,
  env,
  slug,
}: {
  request: Request
  env: FlpServerEnv
  slug: string | undefined
}) {
  if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'DELETE') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const user = await viewerOf({ request, admin })

  if (request.method !== 'GET' && !user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (!slug || !isPublicationSlug(slug)) {
    return designUnavailable()
  }

  const publication = await admin
    .from('publications')
    .select('owner_id, design_id, version_seq, status')
    .eq('slug', slug)
    .maybeSingle<{ owner_id: string; design_id: string | null; version_seq: number | null; status: string }>()

  if (publication.error) {
    return writeFailed({ fn: 'publication_colourway_picks', error: publication.error })
  }

  // Link-only too: friends with the link can say which colourway they'd pick.
  if (!publication.data || !isLivePublication({ status: publication.data.status }) || !publication.data.design_id || publication.data.version_seq == null) {
    return designUnavailable()
  }

  const version = await admin
    .from('design_versions')
    .select('base:content->base, colourways:content->colourways')
    .eq('design_id', publication.data.design_id)
    .eq('seq', publication.data.version_seq)
    .maybeSingle<{ base: unknown; colourways: unknown }>()

  if (version.error) {
    return writeFailed({ fn: 'publication_colourway_picks', error: version.error })
  }

  const offered = (publicColourways({ base: version.data?.base, colourways: version.data?.colourways }) ?? []).map((entry) => entry.id)
  const own = user?.userId === publication.data.owner_id

  if (request.method !== 'GET' && user) {
    if (own) {
      return fromError({ error: apiError({ code: 'own_design', message: 'You can’t pick a colourway of your own design' }) })
    }

    const limited = await rateLimited({ admin, userId: user.userId, bucket: 'vote', env })

    if (limited) {
      return limited
    }

    if (request.method === 'DELETE') {
      const removed = await admin.from('publication_colourway_picks').delete().eq('slug', slug).eq('voter_id', user.userId)

      if (removed.error) {
        return writeFailed({ fn: 'publication_colourway_picks', error: removed.error })
      }
    } else {
      const terms = await termsRefusal({ admin, userId: user.userId, message: 'Accept the current terms to pick a colourway' })

      if (terms) {
        return terms
      }

      const body = await readJson({ request })

      if (!body.ok) {
        return fromError({ error: body.error })
      }

      const parsed = parseColourwayPick({ value: body.value, offered })

      if (!parsed.ok) {
        return fromError({ error: parsed.error })
      }

      const saved = await admin.from('publication_colourway_picks').upsert(
        { slug, voter_id: user.userId, colourway_id: parsed.colourwayId, updated_at: new Date().toISOString() },
        { onConflict: 'slug,voter_id' },
      )

      if (saved.error) {
        return writeFailed({ fn: 'publication_colourway_picks', error: saved.error })
      }
    }
  }

  const counted = offered.length
    ? await admin.rpc('flp_colourway_pick_counts', { p_slug: slug })
    : { data: [] as Array<{ colourway_id: string; picks: number }>, error: null }

  if (counted.error) {
    return writeFailed({ fn: 'flp_colourway_pick_counts', error: counted.error })
  }

  const mine =
    user && offered.length
      ? await admin
          .from('publication_colourway_picks')
          .select('colourway_id')
          .eq('slug', slug)
          .eq('voter_id', user.userId)
          .maybeSingle<{ colourway_id: string }>()
      : { data: null, error: null }

  if (mine.error) {
    return writeFailed({ fn: 'publication_colourway_picks', error: mine.error })
  }

  return json({
    status: 200,
    body: colourwayPickView({
      offered,
      rows: (counted.data ?? []) as Array<{ colourway_id: string; picks: number }>,
      pick: mine.data?.colourway_id ?? null,
      own,
    }),
  })
}

type CommentRow = {
  id: string
  body: string
  created_at: string
  author_name: string | null
  author_handle: string | null
  mine: boolean
  can_hide: boolean
}

/**
 * /public/:slug/comments (community): GET lists them, signed out too;
 * POST adds one (signed in, current terms, 6 a minute and 60 a day);
 * DELETE /comments/:id hides one, for its author or the design's owner.
 */
async function handleComments({
  request,
  env,
  slug,
  commentId,
}: {
  request: Request
  env: FlpServerEnv
  slug: string | undefined
  commentId: string | undefined
}) {
  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const method = request.method

  if ((commentId ? method !== 'DELETE' : method !== 'GET' && method !== 'POST')) {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const user = await viewerOf({ request, admin })

  if (method !== 'GET' && !user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (!slug || !isPublicationSlug(slug) || (commentId && !isUuid(commentId))) {
    return designUnavailable()
  }

  if (method === 'POST') {
    const limited =
      (await rateLimited({ admin, userId: user!.userId, bucket: 'comment', env })) ??
      (await rateLimited({ admin, userId: user!.userId, bucket: 'comment', env, name: 'comment-day', limit: COMMENT_DAILY_LIMIT, windowSeconds: 86_400 }))

    if (limited) {
      return limited
    }

    const terms = await termsRefusal({ admin, userId: user!.userId, message: 'Accept the current terms to comment' })

    if (terms) {
      return terms
    }

    const body = await readJson({ request })

    if (!body.ok) {
      return fromError({ error: body.error })
    }

    const parsed = parseCommentRequest({ value: body.value })

    if (!parsed.ok) {
      return fromError({ error: parsed.error })
    }

    const { error } = await admin.rpc('flp_add_comment', { p_author_id: user!.userId, p_slug: slug, p_body: parsed.request.body })

    if (error) {
      return error.code === 'FL404' ? designUnavailable() : writeFailed({ fn: 'flp_add_comment', error })
    }
  }

  if (method === 'DELETE') {
    const { error } = await admin.rpc('flp_hide_comment', { p_actor_id: user!.userId, p_slug: slug, p_comment_id: commentId })

    if (error) {
      return error.code === 'FL404'
        ? fromError({ error: apiError({ code: 'not_found', message: 'This comment is not available' }) })
        : writeFailed({ fn: 'flp_hide_comment', error })
    }
  }

  const { data, error } = await admin.rpc('flp_list_comments', { p_slug: slug, p_viewer_id: user?.userId ?? null })

  if (error) {
    return error.code === 'FL404' ? designUnavailable() : writeFailed({ fn: 'flp_list_comments', error })
  }

  const comments: DesignComment[] = ((data ?? []) as CommentRow[]).map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    authorName: row.author_name,
    authorHandle: row.author_handle,
    mine: row.mine,
    canHide: row.can_hide,
  }))

  return json({ status: method === 'POST' ? 201 : 200, body: { comments } })
}

/**
 * /public/u/:handle/follow (community): GET reads the follower count and
 * whether the caller follows; POST follows and DELETE unfollows, signed in.
 */
async function handleFollow({ request, env, handle }: { request: Request; env: FlpServerEnv; handle: string }) {
  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const method = request.method

  if (!['GET', 'POST', 'DELETE'].includes(method)) {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const user = await viewerOf({ request, admin })

  if (method !== 'GET' && !user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  const notFound = () => fromError({ error: apiError({ code: 'not_found', message: 'This profile is not available' }) })
  const normal = handleFromPath(handle)

  if (!normal) {
    return notFound()
  }

  if (method !== 'GET') {
    const limited = await rateLimited({ admin, userId: user!.userId, bucket: 'follow', env })

    if (limited) {
      return limited
    }
  }

  const { data, error } =
    method === 'GET'
      ? await admin.rpc('flp_follow_state', { p_handle: normal, p_viewer_id: user?.userId ?? null }).single<FollowState>()
      : await admin.rpc('flp_set_follow', { p_follower_id: user!.userId, p_handle: normal, p_follow: method === 'POST' }).single<FollowState>()

  if (error) {
    if (error.code === 'FL409') {
      return fromError({ error: apiError({ code: 'conflict', message: 'You can’t follow yourself' }) })
    }

    return error.code === 'FL404' ? notFound() : writeFailed({ fn: 'flp_set_follow', error })
  }

  return json({ status: 200, body: { followers: data.followers, following: data.following, own: data.own } satisfies FollowState })
}

/** GET /public/following (community): designs by the people the caller follows, newest first. */
async function handleFollowingBoard({ request, env }: { request: Request; env: FlpServerEnv }) {
  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const user = await verifiedUser({ request, admin })

  if (!user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  return readFollowingBoard({ admin, viewerId: user.userId, respond })
}

/** A 403 unless the account accepted the terms in force (P1). */
/**
 * GET /public/:slug/remix — whether it may be remixed, its credit and its
 * published remixes; anyone may read it. POST copies the published version
 * into a new private design of the caller's (`remix.ts`).
 */
async function handleRemix({ request, env, slug }: { request: Request; env: FlpServerEnv; slug: string | undefined }) {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })

  if (request.method === 'GET') {
    return !slug || !isPublicationSlug(slug) ? designUnavailable() : readRemixInfo({ admin, slug, respond })
  }

  const user = await verifiedUser({ request, admin })

  if (!user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (!slug || !isPublicationSlug(slug)) {
    return designUnavailable()
  }

  const limited = await rateLimited({ admin, userId: user.userId, bucket: 'remix', env })

  if (limited) {
    return limited
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  try {
    return await remixPublication({ admin, userId: user.userId, slug, value: body.value, respond })
  } catch (error) {
    console.error('flp remix failed', { error })
    return internalError()
  }
}

async function termsRefusal({ admin, userId, message }: { admin: SupabaseClient; userId: string; message: string }) {
  const { data, error } = await admin
    .from('profiles')
    .select('terms_version')
    .eq('owner_id', userId)
    .maybeSingle<{ terms_version: string | null }>()

  if (error) {
    console.error('flp terms read failed', { code: error.code })
    return internalError()
  }

  return data?.terms_version === TERMS_VERSION
    ? null
    : fromError({ error: apiError({ code: 'terms_required', message }) })
}

/**
 * POST /public/:slug/report — the caller reports a live design: a reason
 * and an optional note, read by an operator (`scripts/moderation.mjs
 * reports`). Reporting again while a report is open changes nothing.
 */
async function handleReport({ request, env, slug }: { request: Request; env: FlpServerEnv; slug: string | undefined }) {
  if (request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const user = await verifiedUser({ request, admin })

  if (!user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  if (!slug || !isPublicationSlug(slug)) {
    return designUnavailable()
  }

  const limited =
    (await rateLimited({ admin, userId: user.userId, bucket: 'report', env })) ??
    (await rateLimited({ admin, userId: user.userId, bucket: 'report', env, name: 'report-day', limit: REPORT_DAILY_LIMIT, windowSeconds: 86_400 }))

  if (limited) {
    return limited
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  const parsed = parseReportRequest({ value: body.value })

  if (!parsed.ok) {
    return fromError({ error: parsed.error })
  }

  const { commentId } = parsed.request

  if (commentId && !env.community) {
    return designUnavailable()
  }

  const fn = commentId ? 'flp_report_comment' : 'flp_report_publication'
  const { error } = await admin.rpc(fn, {
    p_reporter_id: user.userId,
    p_slug: slug,
    ...(commentId ? { p_comment_id: commentId } : {}),
    p_reason: parsed.request.reason,
    p_note: parsed.request.note?.trim() || null,
  })

  if (error) {
    return error.code === 'FL404' ? designUnavailable() : writeFailed({ fn, error })
  }

  return json({ status: 202, body: { reported: true } })
}

/**
 * Whether the assist may spend: refused (503) once this month's estimated
 * spend reaches the budget, paused (429) for an account with too many
 * refused requests in a day, and refused when either check can't answer,
 * since each call costs money (`public.ai_usage`).
 */
async function aiSpendRefusal({ admin, userId, ai }: { admin: SupabaseClient; userId: string; ai: AiEnv }) {
  const [spend, refusals] = await Promise.all([
    admin.rpc('flp_ai_month_spend').abortSignal(AbortSignal.timeout(LIMIT_TIMEOUT_MS)),
    admin.rpc('flp_ai_refusals_today', { p_owner_id: userId }).abortSignal(AbortSignal.timeout(LIMIT_TIMEOUT_MS)),
  ])

  if (spend.error || refusals.error) {
    console.error('flp ai spend check failed', { code: spend.error?.code ?? refusals.error?.code })
    await recordRefusal({ admin, kind: 'ai_check_down', bucket: 'ai', ownerId: userId })
    return json({ status: 503, body: { error: { code: 'unavailable', message: 'The assist isn’t available right now. Try again later.' } } })
  }

  if (Number(spend.data) >= ai.monthlyBudgetMicros) {
    await recordRefusal({ admin, kind: 'ai_budget', bucket: 'ai', ownerId: userId })
    return json({ status: 503, body: { error: { code: 'budget', message: 'The assist has reached its limit for this month. It’s back next month.' } } })
  }

  if (Number(refusals.data) >= ai.refusalLimit) {
    await recordRefusal({ admin, kind: 'ai_paused', bucket: 'ai', ownerId: userId })
    return Response.json(
      { error: { code: 'paused', message: 'The assist is paused for your account until tomorrow. Describe a garment to use it again then.' } },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '86400' } },
    )
  }

  return null
}

/** Records what a call cost. A failure is logged, never shown: the answer already arrived. */
async function recordAiUsage({ admin, userId, usage }: { admin: SupabaseClient; userId: string; usage: AiUsage }) {
  const { error } = await admin.from('ai_usage').insert({
    owner_id: userId,
    model: usage.model,
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    cost_micros: usage.costMicros,
    outcome: usage.outcome,
  })

  if (error) {
    console.error('flp ai usage record failed', { code: error.code })
  }
}

/**
 * POST /ai/sketch — the AI assist (`ai-sketch.ts`); POST /ai/start —
 * start from a sketch (`ai-start.ts`). Signed in, current
 * terms accepted, under the month's budget and the account's refusal limit,
 * 5 a minute and the daily limit per account; refused when the limiter
 * can't answer, since each call costs money. Every call that reaches
 * Claude is recorded in `public.ai_usage`.
 */
async function handleAiSketch({
  request,
  admin,
  userId,
  env,
  kind,
}: {
  request: Request
  admin: SupabaseClient
  userId: string
  env: FlpServerEnv
  /** `sketch`: edits to the design's own garment. `start`: pick a garment to start from, then edits (`ai-start.ts`). */
  kind: 'sketch' | 'start'
}) {
  if (request.method !== 'POST' || !env.ai) {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const terms = await termsRefusal({ admin, userId, message: 'Accept the current terms to use the assist' })

  if (terms) {
    return terms
  }

  const spending = await aiSpendRefusal({ admin, userId, ai: env.ai })

  if (spending) {
    return spending
  }

  const daily = await rateLimited({ admin, userId, bucket: 'ai', env, name: 'ai-day', limit: env.ai.dailyLimit, windowSeconds: 86_400 })

  if (daily) {
    return daily
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  if (kind === 'start') {
    const start = parseAiStartRequest(body.value)

    if (!start.ok) {
      return fromError({ error: apiError({ code: 'invalid', message: start.message }) })
    }

    const started = await sketchToStart({ request: start.request, env: env.ai, fetchImpl: env.aiFetch })

    if (started.usage) {
      await recordAiUsage({ admin, userId, usage: started.usage })
    }

    return started.ok
      ? json({ status: 200, body: started.body })
      : json({ status: started.status, body: { error: { code: started.code, message: started.message } } })
  }

  const parsed = parseAiRequest(body.value)

  if (!parsed.ok) {
    return fromError({ error: apiError({ code: 'invalid', message: parsed.message }) })
  }

  const template = patternTemplateFor({ templateId: parsed.request.template.id, templateVersion: parsed.request.template.version })

  if (!template) {
    return fromError({ error: apiError({ code: 'invalid', message: 'This garment has no pattern to edit' }) })
  }

  const result = await sketchToOps({ request: parsed.request, template, env: env.ai, fetchImpl: env.aiFetch })

  if (result.usage) {
    await recordAiUsage({ admin, userId, usage: result.usage })
  }

  return result.ok
    ? json({ status: 200, body: result.body })
    : json({ status: result.status, body: { error: { code: result.code, message: result.message } } })
}

/** Which limit a mutation counts against; reads are not limited. */
function rateBucket({
  method,
  collection,
  designId,
  action,
}: {
  method: string
  collection?: string
  designId?: string
  action?: string
}): RateBucket | null {
  if (method === 'GET') {
    return null
  }

  if (collection === 'assets' || collection === 'pattern-meshes') {
    return 'upload'
  }

  if (collection === 'ai') {
    return 'ai'
  }

  if (action === 'renders' || action === 'publication' || action === 'share-card') {
    return 'publish'
  }

  // Rename, delete, naming a version, the public name, terms and deleting the account.
  if (
    collection === 'profile' ||
    collection === 'terms' ||
    collection === 'account' ||
    (designId && !action) ||
    (action === 'versions' && method === 'PATCH')
  ) {
    return 'details'
  }

  return 'save'
}

async function rateLimited({
  admin,
  userId,
  bucket,
  env,
  limit,
  windowSeconds = RATE_WINDOW_SECONDS,
  name = bucket,
}: {
  admin: SupabaseClient
  userId: string
  bucket: RateBucket
  env: FlpServerEnv
  /** Overrides the bucket's per-window limit. */
  limit?: number
  windowSeconds?: number
  /** The stored bucket name, when one policy covers two windows. */
  name?: string
}) {
  // A limiter that stays slow after a retry is an outage: its bucket's policy decides.
  const { data, error } = await limiterCall({
    run: () =>
      admin
        .rpc('flp_take_token', {
          p_owner_id: userId,
          p_bucket: name,
          p_limit: limit ?? env.rateLimits?.[bucket] ?? RATE_LIMITS[bucket],
          p_window_seconds: windowSeconds,
        })
        .abortSignal(AbortSignal.timeout(LIMIT_TIMEOUT_MS)),
  })

  const decision = error
    ? outageDecision({ rule: { onOutage: RATE_OUTAGE_POLICY[bucket] } })
    : decisionFromWait({ wait: data })

  if (error) {
    console.error('flp rate limit check failed', { bucket, code: error.code })
  }

  if (decision.allowed) {
    return null
  }

  await recordRefusal({ admin, kind: decision.reason === 'unavailable' ? 'limiter_down' : 'rate_limited', bucket: name, ownerId: userId })

  if (decision.reason === 'unavailable') {
    return json({
      status: 503,
      body: { error: { code: 'unavailable', message: 'This isn’t available right now. Try again later.' } },
    })
  }

  const limited = apiError({
    code: 'rate_limited',
    message: 'Too many requests. Your work is kept; it will retry shortly.',
  })
  return Response.json(limited.body, {
    status: limited.status,
    headers: { 'Cache-Control': 'no-store', 'Retry-After': String(decision.retryAfter) },
  })
}

type FlpRequestArgs = {
  request: Request
  env?: FlpServerEnv | null
  /** Limits signed-out reads (P2); the shared Postgres one unless a test passes its own. */
  limiter?: PublicLimiter
}

/**
 * The cloud API. A quota refusal (a full account: 20 designs, 100 MB of
 * uploads, 300 pattern meshes) can come from any of many writes, so it is
 * counted here, once, by route (`public.ops_refusals`, for the admin).
 */
export async function handleFlpRequest({ request, env = flpServerEnv(), limiter = sharedLimiter }: FlpRequestArgs): Promise<Response> {
  let response: Response

  try {
    response = await routeFlpRequest({ request, env, limiter })
  } catch (error) {
    if (!(error instanceof AuthUnavailable)) {
      throw error
    }

    console.error('flp auth unavailable', { status: (error.cause as { status?: number } | undefined)?.status })
    return authUnavailable()
  }

  if (env && (await isQuotaRefusal(response))) {
    const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    await recordRefusal({ admin, kind: 'quota', bucket: routeLabel(flpRoute({ request })) })
  }

  return response
}

async function routeFlpRequest({
  request,
  env = flpServerEnv(),
  limiter = sharedLimiter,
}: FlpRequestArgs): Promise<Response> {
  if (crossOriginMutation({ request })) {
    return json({
      status: 403,
      body: { error: { code: 'cross_origin', message: 'Cross-origin requests are not allowed' } },
    })
  }

  if (!env) {
    return json({
      status: 503,
      body: { error: { code: 'unavailable', message: 'Cloud saving is not configured' } },
    })
  }

  const [collection, designId, action, ...rest] = flpRoute({ request })

  // GET /public/:slug — anonymous read of a published design (P04 #182);
  // GET /public/:slug/image — its published views (#184);
  // GET /public/:slug/card — its link-preview card, else the front view;
  // /public/:slug/vote — its votes (V1).
  if (collection === 'public') {
    // Every signed-out read counts, found or not, so guessing links costs
    // the same as reading them (P2).
    const decision = await limiter({ request, bucket: 'public_read' })

    if (!decision.allowed) {
      return refusal({
        decision,
        limitedBody: apiError({ code: 'rate_limited', message: 'Too many requests. Try again shortly.' }).body,
        unavailableBody: { error: { code: 'unavailable', message: 'This isn’t available right now. Try again later.' } },
      })
    }

    // /public/matchups… — this or that (`matchups-api.ts`).
    if (designId === 'matchups') {
      const path = [action, ...rest].filter((part): part is string => Boolean(part))
      return handleMatchups({ request, env, path, checks: { verifiedUser, rateLimited, termsRefusal, readJson } })
    }

    if (action === 'vote' && rest.length === 0) {
      return handleVote({ request, env, slug: designId })
    }

    if (action === 'feedback' && rest.length === 0) {
      return handleFeedback({ request, env, slug: designId })
    }

    if (action === 'colourway' && rest.length === 0) {
      return handleColourwayPick({ request, env, slug: designId })
    }

    if (action === 'report' && rest.length === 0) {
      return handleReport({ request, env, slug: designId })
    }

    if (action === 'remix' && rest.length === 0) {
      return handleRemix({ request, env, slug: designId })
    }

    // Comments and follows exist only where the server turns them on.
    if (env.community) {
      if (action === 'comments' && rest.length <= 1) {
        return handleComments({ request, env, slug: designId, commentId: rest[0] })
      }

      if (designId === 'u' && action && rest.length === 1 && rest[0] === 'follow') {
        return handleFollow({ request, env, handle: action })
      }

      if (designId === 'following' && !action && request.method === 'GET') {
        return handleFollowingBoard({ request, env })
      }
    }

    // GET /public/compare — the next pair for the account; POST saves a pick
    // and answers with the next pair.
    if (designId === 'compare' && !action && (request.method === 'GET' || request.method === 'POST')) {
      const compareAdmin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
      const compareUser = await verifiedUser({ request, admin: compareAdmin })

      if (!compareUser) {
        return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
      }

      // A pick moves the board's ranking: held to the account's vote limit,
      // as votes are. (Reads stay on the IP limit so a brisk session of
      // picks never trips it.)
      if (request.method === 'POST') {
        const limited = await rateLimited({ admin: compareAdmin, userId: compareUser.userId, bucket: 'vote', env })

        if (limited) {
          return limited
        }
      }

      let choice: { left: string; right: string; chosen: string } | null = null

      if (request.method === 'POST') {
        const body = await readJson({ request })

        if (!body.ok) {
          return fromError({ error: body.error })
        }

        const record = body.value as { left?: unknown; right?: unknown; chosen?: unknown }

        if (typeof record?.left !== 'string' || typeof record.right !== 'string' || typeof record.chosen !== 'string') {
          return fromError({ error: apiError({ code: 'invalid', message: 'Choose one of the two designs' }) })
        }

        choice = { left: record.left, right: record.right, chosen: record.chosen }
      }

      return readComparison({
        admin: compareAdmin,
        viewerId: compareUser.userId,
        respond,
        choice,
      })
    }

    // GET /public/feed — the Vote feed. A session, when sent, leaves out the
    // viewer's own designs and says which they voted for; a stale token
    // reads as signed out, as on the vote count.
    if (designId === 'feed' && !action && request.method === 'GET') {
      const feedAdmin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
      const user = await viewerOf({ request, admin: feedAdmin })

      return readVoteFeed({
        admin: feedAdmin,
        viewerId: user?.userId ?? null,
        respond,
        search: new URL(request.url).searchParams,
      })
    }

    // GET /public — the board (V2), ranked by window and garment.
    if (!designId && request.method === 'GET') {
      return readBoard({
        admin: createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }),
        respond,
        search: new URL(request.url).searchParams,
      })
    }

    // GET /public/u/:handle — a public profile.
    if (designId === 'u' && action && rest.length === 0 && request.method === 'GET') {
      return readPublicProfile({
        admin: createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }),
        handle: action,
        respond,
      })
    }

    // GET /public/:slug/asset/:assetId — one image the published version draws (3D view).
    const assetRead = action === 'asset' && rest.length === 1

    if (
      request.method !== 'GET' ||
      (action && action !== 'image' && action !== 'card' && action !== 'scene' && !assetRead) ||
      (rest.length > 0 && !assetRead)
    ) {
      return fromError({ error: apiError({ code: 'not_found', message: 'This design is not available' }) })
    }

    const publicAdmin = createClient(env.url, env.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    if (assetRead) {
      return readPublicAsset({ admin: publicAdmin, slug: designId, assetId: rest[0], search: new URL(request.url).searchParams })
    }

    // GET /public/:slug/scene — the published design for the share page's 3D view.
    if (action === 'scene') {
      return readPublicScene({ admin: publicAdmin, slug: designId, search: new URL(request.url).searchParams, respond })
    }

    if (action === 'card') {
      return readPublicCard({ admin: publicAdmin, slug: designId, search: new URL(request.url).searchParams })
    }

    return action === 'image'
      ? readPublicImage({ admin: publicAdmin, slug: designId, search: new URL(request.url).searchParams })
      : readPublicDesign({ admin: publicAdmin, slug: designId, respond })
  }

  if (collection === 'assets') {
    if (
      rest.length > 0 ||
      (designId && (!ASSET_ID.test(designId) || designId.startsWith(LIBRARY_ASSET_PREFIX))) ||
      (action && action !== 'finalize')
    ) {
      return fromError({ error: assetNotFound() })
    }
  } else if (collection === 'profile' || collection === 'terms' || collection === 'account') {
    if (designId) {
      return fromError({ error: apiError({ code: 'not_found', message: 'Not found' }) })
    }
  } else if (collection === 'ai') {
    // Off unless the server enables it: then it doesn't exist at all.
    if (!env.ai || (designId !== 'sketch' && designId !== 'start') || action || rest.length > 0) {
      return fromError({ error: apiError({ code: 'not_found', message: 'Not found' }) })
    }
  } else if (collection === 'pattern-meshes') {
    // `/pattern-meshes` and `/pattern-meshes/finalize` only.
    if ((designId && designId !== 'finalize') || action || rest.length > 0) {
      return fromError({ error: apiError({ code: 'not_found', message: 'Not found' }) })
    }
  } else if (
    collection !== 'designs' ||
    // Only `/designs/:id/versions/:seq` has a fourth segment.
    rest.length > (action === 'versions' ? 1 : 0) ||
    (designId && !isUuid(designId))
  ) {
    return fromError({ error: apiError({ code: 'not_found', message: 'Design not found' }) })
  }

  const admin = createClient(env.url, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const user = await verifiedUser({ request, admin })

  if (!user) {
    return fromError({ error: apiError({ code: 'unauthenticated', message: 'Sign in required' }) })
  }

  const bucket = rateBucket({ method: request.method, collection, designId, action })

  if (bucket) {
    const limited = await rateLimited({ admin, userId: user.userId, bucket, env })

    if (limited) {
      return limited
    }
  }

  const asUser = createClient(env.url, env.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${user.token}` } },
  })

  if (collection === 'profile') {
    return handleProfile({ request, admin, asUser, userId: user.userId })
  }

  if (collection === 'terms') {
    return acceptTerms({ request, admin, userId: user.userId })
  }

  if (collection === 'account') {
    return deleteOwnAccount({ request, admin, userId: user.userId, email: user.email })
  }

  if (collection === 'assets') {
    return handleAssetRequest({ request, admin, asUser, userId: user.userId, assetId: designId, action })
  }

  if (collection === 'ai') {
    return handleAiSketch({ request, admin, userId: user.userId, env, kind: designId === 'start' ? 'start' : 'sketch' })
  }

  if (collection === 'pattern-meshes') {
    const body = request.method === 'POST' ? await readJson({ request }) : null

    if (body && !body.ok) {
      return fromError({ error: body.error })
    }

    return handlePatternMeshes({ request, body: body?.value, admin, asUser, userId: user.userId, action: designId, respond })
  }

  // The design's private mood board: never part of a version, a publication or a remix.
  if (designId && action === 'mood-board') {
    return handleMoodBoard({ request, admin, asUser, userId: user.userId, designId })
  }

  // The owner's own 3D card still (5 Dec): private, never published or moderated.
  if (designId && action === 'thumbnail') {
    const body = request.method === 'POST' ? await readJson({ request }) : null

    if (body && !body.ok) {
      return fromError({ error: body.error })
    }

    return handleDesignThumbnail({ request, body: body?.value, admin, asUser, userId: user.userId, designId, respond })
  }

  // Publication (P01–P05, #179–#183): renders, the public pointer and its share card.
  if (designId && (action === 'renders' || action === 'publication' || action === 'share-card')) {
    if (action === 'publication' && request.method === 'GET') {
      return readOwnerPublication({ asUser, designId, respond })
    }

    if (action === 'publication' && request.method === 'DELETE') {
      return purgedAfter({ admin, designId, response: await unpublish({ admin, userId: user.userId, designId, respond }) })
    }

    if (request.method !== 'POST') {
      return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
    }

    const body = await readJson({ request })

    if (!body.ok) {
      return fromError({ error: body.error })
    }

    if (action === 'share-card') {
      return uploadShareCard({ value: body.value, admin, asUser, designId, respond })
    }

    return action === 'renders'
      ? uploadRenders({ value: body.value, admin, asUser, designId, respond })
      : // A republish, or a switch to link-only or private, retires what the edge holds for this link.
        purgedAfter({ admin, designId, response: await publishVersion({ value: body.value, admin, asUser, userId: user.userId, designId, respond }) })
  }

  if (request.method === 'GET' && designId && action === 'versions') {
    return handleVersionHistory({ request, asUser, designId, seqSegment: rest[0] })
  }

  // PATCH /designs/:id/versions/:seq — name a version; nothing else changes.
  if (request.method === 'PATCH' && designId && action === 'versions' && rest[0] !== undefined) {
    return nameVersion({ request, admin, userId: user.userId, designId, seqSegment: rest[0] })
  }

  // Only POST /designs/:id/versions takes no `:seq`.
  if (rest.length > 0) {
    return designNotFound()
  }

  // GET /designs — the signed-in owner's designs, newest first.
  if (request.method === 'GET' && !designId) {
    const { data, error } = await asUser
      .from('designs')
      // The head's template too, read through the head foreign key, so My
      // Studio can filter by garment without opening every design.
      .select(
        'id, title, visibility, head_seq, created_at, updated_at, head:design_versions!designs_id_head_seq_fkey(template_id:content->template->>id, template_version:content->template->>version)',
      )
      .order('updated_at', { ascending: false })
      .limit(100)
      .returns<
        Array<{
          id: string
          title: string
          visibility: 'private' | 'published' | 'unlisted'
          head_seq: number | null
          created_at: string
          updated_at: string
          head: { template_id: string | null; template_version: string | null } | null
        }>
      >()

    if (error) {
      console.error('flp list failed', { code: error.code })
      return internalError()
    }

    // Each published design's public slug, so My Studio can show how it is
    // doing on the board. The owner reads only their own (RLS).
    const publishedIds = data.filter((row) => row.visibility !== 'private').map((row) => row.id)
    const slugs = new Map<string, string>()

    if (publishedIds.length > 0) {
      const { data: publications, error: publicationError } = await asUser
        .from('publications')
        .select('design_id, slug')
        .in('status', ['published', 'unlisted'])
        .in('design_id', publishedIds)

      // A missing standing is not worth failing the list for.
      if (publicationError) {
        console.error('flp list publications failed', { code: publicationError.code })
      }

      for (const row of publications ?? []) {
        slugs.set(row.design_id, row.slug)
      }
    }

    return json({
      status: 200,
      body: {
        designs: data.map((row) => ({
          id: row.id,
          title: row.title,
          visibility: row.visibility,
          headSeq: row.head_seq,
          updatedAt: row.updated_at,
          createdAt: row.created_at,
          template: row.head?.template_id
            ? { id: row.head.template_id, version: Number(row.head.template_version) || 1 }
            : null,
          publicationSlug: slugs.get(row.id) ?? null,
        })),
      },
    })
  }

  // GET /designs/:id — the design and its head version.
  if (request.method === 'GET' && designId && !action) {
    const { data: design, error: designError } = await asUser
      .from('designs')
      .select('id, title, description, visibility, head_seq, updated_at, remixed_from_slug, remixed_from_seq')
      .eq('id', designId)
      .maybeSingle()

    // A failed read is not a missing design: the owner would be told it is
    // gone and never offered their local copy (Q05 #190).
    if (designError) {
      console.error('flp read failed', { code: designError.code, message: designError.message })
      return internalError()
    }

    if (!design) {
      return fromError({ error: apiError({ code: 'not_found', message: 'Design not found' }) })
    }

    const remixed = design.remixed_from_seq !== null && design.remixed_from_seq !== undefined
    // The head and a remix's credit and licence cap each need only the design row.
    const [{ data: head, error: headError }, remix] = await Promise.all([
      asUser
        .from('design_versions')
        .select('seq, kind, content, content_hash, created_at')
        .eq('design_id', designId)
        .eq('seq', design.head_seq)
        .maybeSingle(),
      remixed
        ? Promise.all([
            remixCredit({ admin, slug: (design.remixed_from_slug as string | null) ?? null }),
            remixLicenceCap({ admin, designId }),
          ]).then(([from, licenceCap]) => ({ from, licenceCap }))
        : null,
    ])

    if (headError) {
      console.error('flp read failed', { code: headError.code, message: headError.message })
      return internalError()
    }

    return json({
      status: 200,
      body: {
        id: design.id,
        title: design.title,
        description: design.description,
        visibility: design.visibility,
        headSeq: design.head_seq,
        updatedAt: design.updated_at,
        // A remix's credit: the original while it is public, else just that it
        // was one; and the freest licence it may be published under. Known by
        // the seq, which outlives the slug when the original's account goes.
        ...(remix ? { remix } : {}),
        head: head
          ? {
              seq: head.seq,
              kind: head.kind,
              content: head.content,
              contentHash: head.content_hash,
              createdAt: head.created_at,
            }
          : null,
      },
    })
  }

  if (designId && !action && request.method === 'PATCH') {
    return updateDesign({ request, admin, userId: user.userId, designId })
  }

  if (designId && !action && request.method === 'DELETE') {
    return deleteDesign({ admin, userId: user.userId, designId })
  }

  if (request.method !== 'POST') {
    return json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })
  }

  const body = await readJson({ request })

  if (!body.ok) {
    return fromError({ error: body.error })
  }

  // POST /designs — create a private design with version 1.
  if (!designId) {
    const parsed = parseCreateDesignRequest({ value: body.value })

    if (!parsed.ok) {
      return fromError({ error: parsed.error })
    }

    const prepared = await prepareContent({ value: parsed.request.content })

    if (!prepared.ok) {
      return fromError({ error: prepared.error })
    }

    const unusable = await unusableAssets({ asUser, document: prepared.prepared.content })

    if (unusable) {
      return unusable
    }

    return callWrite({
      admin,
      fn: 'flp_create_design',
      args: {
        p_owner_id: user.userId,
        p_mutation_key: parsed.request.mutationKey,
        p_content: prepared.prepared.content,
        p_content_hash: prepared.prepared.contentHash,
        p_title: parsed.request.title ?? null,
      },
      status: 201,
    })
  }

  // POST /designs/:id/versions — compare-and-swap save.
  if (action === 'versions') {
    const parsed = parseSaveVersionRequest({ value: body.value })

    if (!parsed.ok) {
      return fromError({ error: parsed.error })
    }

    const prepared = await prepareContent({ value: parsed.request.content })

    if (!prepared.ok) {
      return fromError({ error: prepared.error })
    }

    const unusable = await unusableAssets({ asUser, document: prepared.prepared.content })

    if (unusable) {
      return unusable
    }

    return callWrite({
      admin,
      fn: 'flp_save_version',
      args: {
        p_owner_id: user.userId,
        p_design_id: designId,
        p_base_seq: parsed.request.baseSeq,
        p_mutation_key: parsed.request.mutationKey,
        p_content: prepared.prepared.content,
        p_content_hash: prepared.prepared.contentHash,
        p_kind: parsed.request.kind,
        p_label: parsed.request.label ?? null,
      },
      status: 201,
    })
  }

  // POST /designs/:id/restore — append a copy of an earlier version.
  if (action === 'restore') {
    const parsed = parseRestoreVersionRequest({ value: body.value })

    if (!parsed.ok) {
      return fromError({ error: parsed.error })
    }

    return callWrite({
      admin,
      fn: 'flp_restore_version',
      args: {
        p_owner_id: user.userId,
        p_design_id: designId,
        p_base_seq: parsed.request.baseSeq,
        p_mutation_key: parsed.request.mutationKey,
        p_from_seq: parsed.request.fromSeq,
      },
      status: 201,
    })
  }

  return fromError({ error: apiError({ code: 'not_found', message: 'Design not found' }) })
}
