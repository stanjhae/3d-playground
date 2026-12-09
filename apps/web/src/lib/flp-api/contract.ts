import {
  type CanonicalDocument,
  layerAssetId,
  type ValidationIssue,
  validateCanonicalDocument,
} from '../canonical-document.ts'
import {
  type ContentHash,
  hashCanonicalDocument,
  normalizeCanonicalDocument,
  serializeCanonicalDocument,
} from '../canonical-hash.ts'
import { customFabricAssetReferences } from '../fabric-import/custom-fabric.ts'
import type { ImageMimeType, ImageRejectReason } from '../image-validate.ts'
import { isLibraryAssetId } from '../library-assets.ts'
import { PLAIN_ERROR_MESSAGES } from './plain-messages.ts'
import { resolveTemplate } from '../template-manifest.ts'

/**
 * FLP design API contract (F08 #143): request shapes, server-side content
 * preparation and the error envelope. The server is the trust boundary:
 * it derives the owner from a verified session, re-validates and re-hashes
 * content, then calls the service-role functions in
 * supabase/migrations/*_flp_core_schema.sql. See docs/data-model.md.
 */

/** Must match the content_bytes bound in the schema migration. */
export const MAX_CONTENT_BYTES = 2_000_000

export const API_ERROR_STATUS = {
  unauthenticated: 401,
  not_found: 404,
  conflict: 409,
  too_large: 413,
  invalid: 422,
  /** An account or design limit is full (S09 #178); nothing was evicted. */
  quota_exceeded: 409,
  rate_limited: 429,
  /** An operator took the design down after a report (P2); publishing waits until they clear it. */
  taken_down: 403,
  /** The account hasn't accepted the terms in force (P1). */
  terms_required: 403,
  /** A vote on the voter's own design (docs/abuse.md). */
  own_design: 409,
  /** The designer turned remixes off for this design. */
  remix_off: 403,
} as const

export type ApiErrorCode = keyof typeof API_ERROR_STATUS

export type ApiError = {
  status: (typeof API_ERROR_STATUS)[ApiErrorCode]
  body: {
    error: {
      code: ApiErrorCode
      message: string
      issues?: ValidationIssue[]
      headSeq?: number | null
      reason?: ImageRejectReason
    }
  }
}

export type SaveKind = 'autosave' | 'checkpoint'

export type CreateDesignRequest = {
  mutationKey: string
  title?: string
  content: unknown
}

export type SaveVersionRequest = {
  baseSeq: number
  mutationKey: string
  kind: SaveKind
  label?: string
  content: unknown
}

export type RestoreVersionRequest = {
  baseSeq: number
  mutationKey: string
  fromSeq: number
}

/** PATCH /designs/:id/versions/:seq — a version's name; null takes it off. */
export type NameVersionRequest = {
  label: string | null
}

export type PublishVersionRequest = {
  seq: number
  displayName?: string
  /** Whether signed-in visitors may remix it; left out keeps the current choice (new: on). */
  allowRemix?: boolean
  /**
   * Who finds it: `public` lists it in Vote, Ranking and the profile; `link`
   * shows it only to people with its share link. Left out keeps the current
   * audience (new: public).
   */
  audience?: PublicationAudience
  /**
   * What others may do with it (FLV2-05, FLV2-11). Left out keeps the
   * current licence (new: all rights reserved). Link-only is always all
   * rights reserved, and a CC licence always allows remixing: the server
   * applies both, whatever else is sent.
   */
  licence?: PublicationLicence
}

export const PUBLICATION_AUDIENCES = ['public', 'link'] as const
export type PublicationAudience = (typeof PUBLICATION_AUDIENCES)[number]

/** A publication's licence, as `publications.licence` stores it. */
export const PUBLICATION_LICENCES = ['all_rights_reserved', 'cc_by_4', 'cc_by_nc_4'] as const
export type PublicationLicence = (typeof PUBLICATION_LICENCES)[number]

export function isPublicationLicence(value: unknown): value is PublicationLicence {
  return (PUBLICATION_LICENCES as readonly unknown[]).includes(value)
}

/** `POST /public/:slug/remix`: copy the published version `seq` into a new draft. */
export type RemixRequest = {
  mutationKey: string
  seq: number
}

/** A publication as a remix's credit or a remix list names it. */
export type RemixLink = {
  slug: string
  title: string
  displayName: string | null
}

/** `GET /public/:slug/remix`: what a published design's page says about remixing. */
export type RemixInfo = {
  allowRemix: boolean
  /** What this design was remixed from, while that is still public. */
  remixOf: RemixLink | null
  /** Its published remixes; private ones are never counted. */
  count: number
  remixes: RemixLink[]
}

/** PATCH /designs/:id — design metadata, not a version (A06 #150). */
export type UpdateDesignRequest = {
  title?: string
  description?: string
}

export type DesignDetails = {
  id: string
  title: string
  description: string
  updatedAt: string
}

/**
 * POST /profile — the name shown on published designs (null clears it),
 * and/or the public profile: a handle and whether the page is shown. Send
 * `handle` and `profilePublic` together.
 */
export type ProfileRequest = {
  displayName?: string | null
  handle?: string | null
  profilePublic?: boolean
}

export type ProfileResponse = {
  displayName: string | null
  /** The profile's handle (`/u/:handle`), or null if none chosen. */
  handle: string | null
  /** Whether `/u/:handle` is shown to everyone. */
  profilePublic: boolean
  /** The terms version this account accepted, or null if none yet (P1). */
  termsVersion: string | null
  termsAcceptedAt: string | null
}

/** POST /terms — accept the terms in force (`src/lib/terms.ts`). */
export type AcceptTermsRequest = {
  version: string
}

/**
 * DELETE /account — deletes the caller's account and everything it stored
 * (P1). The email must match the signed-in account's, so a stray or
 * replayed request can't delete it.
 */
export type DeleteAccountRequest = {
  confirmEmail: string
}

/** Votes on a published design (V1): the count, and whether the caller voted. */
export type VoteState = {
  count: number
  voted: boolean
  /**
   * When the caller voted but their account is too new for the vote to
   * count yet: the time it starts counting (docs/abuse.md).
   */
  countsFrom?: string
  /**
   * Votes kept but not counted yet: from accounts less than a day old. The
   * count never includes them; pages show them beside it (docs/abuse.md).
   */
  pending?: number
  /** The design is the caller's own: there's no voting on it. */
  own?: boolean
  /**
   * When the caller's votes start counting, while that is still ahead, voted
   * or not, so a page knows a new vote would be held before it's cast.
   */
  votesCountFrom?: string
}

/** POST /public/:slug/report — why the design is reported. */
export const REPORT_REASONS = ['copyright', 'offensive', 'spam', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

export type ReportRequest = {
  reason: ReportReason
  note?: string
  /** Reports one comment on the design rather than the design (community). */
  commentId?: string
}

/** A comment on a published design (community, behind `VITE_COMMUNITY`). */
export type DesignComment = {
  id: string
  body: string
  createdAt: string
  /** The author's public name, if any. */
  authorName: string | null
  /** The author's handle while their profile is public. */
  authorHandle: string | null
  /** The viewer wrote it. */
  mine: boolean
  /** The viewer may hide it: theirs, or on their design. */
  canHide: boolean
}

export type CommentRequest = {
  body: string
}

/** Followers of a public profile, and whether the viewer follows it. */
export type FollowState = {
  followers: number
  following: boolean
  /** The profile is the viewer's own. */
  own: boolean
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** GET /public?window= — which votes a ranking counts. */
export const BOARD_WINDOWS = ['week', 'month', 'all'] as const
export type BoardWindow = (typeof BOARD_WINDOWS)[number]

/** A handle: 3–24 lower-case letters, digits or single hyphens. */
export const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/

export function isHandle(value: string) {
  return HANDLE_PATTERN.test(value) && !value.includes('--')
}

/**
 * A handle from a URL path segment, lower-cased, or null when it isn't one.
 * A malformed escape (`%ZZ`) is just not a handle, never an error.
 */
export function handleFromPath(segment: string) {
  let decoded: string

  try {
    decoded = decodeURIComponent(segment)
  } catch {
    return null
  }

  const normal = decoded.trim().toLowerCase()
  return isHandle(normal) ? normal : null
}

export type VersionResponse = {
  designId: string
  seq: number
  kind: SaveKind | 'restore' | 'import'
  contentHash: ContentHash
  restoredFromSeq: number | null
  createdAt: string
}

/** One row of `GET /designs/:id/versions` (S07 #176); no content. */
export type VersionSummary = {
  seq: number
  kind: VersionResponse['kind']
  label: string | null
  contentHash: ContentHash
  restoredFromSeq: number | null
  createdAt: string
}

/**
 * A newest-first page of history. `nextBefore` is the cursor for the next
 * (older) page, or null at version 1. `headSeq` and `publishedSeq` mark
 * the current and published versions.
 */
export type VersionPage = {
  headSeq: number | null
  publishedSeq: number | null
  versions: VersionSummary[]
  nextBefore: number | null
}

/** `GET /designs/:id/versions/:seq`: one version for read-only preview. */
export type VersionDetail = VersionSummary & {
  designId: string
  content: CanonicalDocument
}

export type VersionListQuery = {
  before: number | null
  limit: number
}

export const VERSION_PAGE_LIMITS = { default: 20, max: 50 } as const

/** Must match the label bound in the schema migration. */
export const MAX_CHECKPOINT_LABEL = 60

/** `unlisted`: live at its share link only, listed nowhere (link-only). */
export type PublicationStatus = 'published' | 'unlisted' | 'revoked'

/** Whether a publication's share link works, listed or not. */
export function isLivePublication({ status }: { status: string | null | undefined }) {
  return status === 'published' || status === 'unlisted'
}

export function audienceOfStatus({ status }: { status: PublicationStatus }): PublicationAudience {
  return status === 'unlisted' ? 'link' : 'public'
}

export type PublicationResponse = {
  slug: string
  status: PublicationStatus
  seq: number | null
}

/** `POST /designs/:id/publication`: also the words the live card must show. */
export type PublishResponse = PublicationResponse & {
  title: string
  displayName: string | null
}

/** `GET /assets/:id` and finalize (S01 #170). */
export type AssetResponse =
  | { assetId: string; status: 'staged' }
  | { assetId: string; status: 'rejected'; reason: ImageRejectReason }
  | {
      assetId: string
      status: 'ready'
      mimeType: ImageMimeType
      width: number
      height: number
      byteSize: number
      sha256: string
      /** Short-lived signed read URL; the bucket is never public. */
      readUrl: string
      readUrlExpiresIn: number
    }

/** One earlier upload in `GET /assets`, ready to place again without re-uploading. */
export type AssetListItem = {
  assetId: string
  mimeType: ImageMimeType
  width: number
  height: number
  byteSize: number
  createdAt: string
  /** Short-lived signed read URL, as for `GET /assets/:id`. */
  readUrl: string
}

/** `GET /assets?before=<createdAt>&limit=<n>`: the caller's ready uploads, newest first. */
export type AssetList = {
  items: AssetListItem[]
  readUrlExpiresIn: number
  /** Pass as `before` for the next page; null on the last page. */
  nextBefore: string | null
}

export const ASSET_PAGE_LIMITS = { default: 24, max: 60 } as const

/** `POST /assets`: a staged reservation and where to PUT the original. */
export type AssetReservation = {
  assetId: string
  status: 'staged'
  upload: { url: string; method: 'PUT'; maxBytes: number }
}

export type PreparedContent = {
  content: CanonicalDocument
  contentHash: ContentHash
  contentBytes: number
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function apiError({
  code,
  message,
  issues,
  headSeq,
  reason,
}: {
  code: ApiErrorCode
  message: string
  issues?: ValidationIssue[]
  headSeq?: number | null
  reason?: ImageRejectReason
}): ApiError {
  return {
    status: API_ERROR_STATUS[code],
    body: {
      error: {
        code,
        message,
        ...(issues ? { issues } : {}),
        ...(headSeq !== undefined ? { headSeq } : {}),
        ...(reason ? { reason } : {}),
      },
    },
  }
}

const SQLSTATE_CODES: Record<string, ApiErrorCode> = {
  FL401: 'unauthenticated',
  FL404: 'not_found',
  FL409: 'conflict',
  FL413: 'too_large',
  FL422: 'invalid',
  FL429: 'quota_exceeded',
  FL451: 'taken_down',
  FL403: 'remix_off',
}

/**
 * Maps a database error to the envelope. Unknown failures are not
 * described to the client; the caller logs and returns a 500.
 */
export function apiErrorFromDatabase({
  code,
  message,
  details,
}: {
  code?: string
  message?: string
  details?: string | null
}): ApiError | null {
  const mapped = code ? SQLSTATE_CODES[code] : undefined

  if (!mapped) {
    return null
  }

  if (mapped === 'not_found') {
    return apiError({ code: mapped, message: 'Design not found' })
  }

  if (mapped === 'taken_down') {
    return apiError({ code: mapped, message: PLAIN_ERROR_MESSAGES.taken_down! })
  }

  if (mapped === 'conflict' && details) {
    try {
      const parsed = JSON.parse(details) as { headSeq?: unknown }
      const headSeq =
        typeof parsed.headSeq === 'number' ? parsed.headSeq : null

      return apiError({ code: mapped, message: message ?? 'Conflict', headSeq })
    } catch {
      // Fall through to the plain conflict envelope.
    }
  }

  return apiError({ code: mapped, message: message ?? PLAIN_ERROR_MESSAGES[mapped]! })
}

export async function prepareContent({
  value,
}: {
  value: unknown
}): Promise<{ ok: true; prepared: PreparedContent } | { ok: false; error: ApiError }> {
  const result = validateCanonicalDocument({ value })

  if (!result.ok) {
    return {
      ok: false,
      error: apiError({
        code: 'invalid',
        message: 'Design content is invalid',
        issues: result.issues,
      }),
    }
  }

  const template = resolveTemplate(result.document.template)

  // A design no version of the app can open must not be stored as if it could.
  if (!template.ok) {
    return {
      ok: false,
      error: apiError({
        code: 'invalid',
        message: 'Design content is invalid',
        issues: [{ path: '$.template', message: template.message }],
      }),
    }
  }

  const content = normalizeCanonicalDocument({ document: result.document })
  const contentBytes = new TextEncoder().encode(
    serializeCanonicalDocument({ document: content }),
  ).length

  if (contentBytes > MAX_CONTENT_BYTES) {
    return {
      ok: false,
      error: apiError({ code: 'too_large', message: 'Design content is too large' }),
    }
  }

  return {
    ok: true,
    prepared: {
      content,
      contentHash: await hashCanonicalDocument({ document: content }),
      contentBytes,
    },
  }
}

type Parsed<T> = { ok: true; request: T } | { ok: false; error: ApiError }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseFields<T>({
  value,
  required,
  optional = [],
  check,
}: {
  value: unknown
  required: readonly string[]
  optional?: readonly string[]
  check: (record: Record<string, unknown>) => ValidationIssue[]
}): Parsed<T> {
  const issues: ValidationIssue[] = []

  if (!isRecord(value)) {
    issues.push({ path: '$', message: 'expected an object' })
  } else {
    const allowed = new Set([...required, ...optional])

    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) {
        issues.push({ path: `$.${key}`, message: 'unknown field' })
      }
    }

    for (const key of required) {
      if (!(key in value)) {
        issues.push({ path: `$.${key}`, message: 'required' })
      }
    }

    if (issues.length === 0) {
      issues.push(...check(value))
    }
  }

  if (issues.length > 0) {
    return {
      ok: false,
      error: apiError({ code: 'invalid', message: 'Request is invalid', issues }),
    }
  }

  return { ok: true, request: value as T }
}

function mutationKeyIssue({ value }: { value: unknown }): ValidationIssue[] {
  return typeof value === 'string' && UUID_PATTERN.test(value)
    ? []
    : [{ path: '$.mutationKey', message: 'expected a UUID' }]
}

function seqIssue({
  value,
  path,
}: {
  value: unknown
  path: string
}): ValidationIssue[] {
  return Number.isInteger(value) && (value as number) >= 1
    ? []
    : [{ path, message: 'expected a version number' }]
}

function textIssue({
  value,
  path,
  max,
}: {
  value: unknown
  path: string
  max: number
}): ValidationIssue[] {
  return value === undefined ||
    (typeof value === 'string' &&
      value.trim().length > 0 &&
      value.length <= max)
    ? []
    : [{ path, message: `expected 1–${max} characters` }]
}

export function parseCreateDesignRequest({ value }: { value: unknown }) {
  return parseFields<CreateDesignRequest>({
    value,
    required: ['mutationKey', 'content'],
    optional: ['title'],
    check: (record) => [
      ...mutationKeyIssue({ value: record.mutationKey }),
      ...textIssue({ value: record.title, path: '$.title', max: 80 }),
    ],
  })
}

export function parseSaveVersionRequest({ value }: { value: unknown }) {
  return parseFields<SaveVersionRequest>({
    value,
    required: ['baseSeq', 'mutationKey', 'kind', 'content'],
    optional: ['label'],
    check: (record) => [
      ...seqIssue({ value: record.baseSeq, path: '$.baseSeq' }),
      ...mutationKeyIssue({ value: record.mutationKey }),
      ...(record.kind === 'autosave' || record.kind === 'checkpoint'
        ? []
        : [{ path: '$.kind', message: 'expected autosave or checkpoint' }]),
      ...(record.label === undefined
        ? []
        : record.kind === 'checkpoint'
          ? checkpointLabelIssues({ value: record.label })
          : [{ path: '$.label', message: 'only checkpoints have a name' }]),
    ],
  })
}

/**
 * A checkpoint name: 1–60 visible characters after trimming, no control
 * characters. The client trims before sending; the server re-checks.
 */
export function checkpointLabelIssues({ value }: { value: unknown }): ValidationIssue[] {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return [{ path: '$.label', message: 'Name the checkpoint' }]
  }

  if (value.trim().length > MAX_CHECKPOINT_LABEL) {
    return [{ path: '$.label', message: `Use at most ${MAX_CHECKPOINT_LABEL} characters` }]
  }

  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(value) || value !== value.trim()) {
    return [{ path: '$.label', message: 'Use plain text without line breaks or outer spaces' }]
  }

  return []
}

function positiveInteger({ text }: { text: string }) {
  return /^[1-9][0-9]{0,8}$/.test(text) ? Number(text) : null
}

/** `:seq` of `/designs/:id/versions/:seq`; anything else is a 404. */
export function parseVersionSeq({ segment }: { segment: string }) {
  return positiveInteger({ text: segment })
}

/** `?before=<seq>&limit=<n>` for the history list; unknown params are ignored. */
export function parseVersionListQuery({
  params,
}: {
  params: URLSearchParams
}): { ok: true; query: VersionListQuery } | { ok: false; error: ApiError } {
  const issues: ValidationIssue[] = []
  const rawBefore = params.get('before')
  const rawLimit = params.get('limit')
  const before = rawBefore === null ? null : positiveInteger({ text: rawBefore })
  const limit = rawLimit === null ? VERSION_PAGE_LIMITS.default : positiveInteger({ text: rawLimit })

  if (rawBefore !== null && before === null) {
    issues.push({ path: '$.before', message: 'expected a version number' })
  }

  if (limit === null || limit > VERSION_PAGE_LIMITS.max) {
    issues.push({ path: '$.limit', message: `expected 1–${VERSION_PAGE_LIMITS.max}` })
  }

  if (issues.length > 0) {
    return { ok: false, error: apiError({ code: 'invalid', message: 'Request is invalid', issues }) }
  }

  return { ok: true, query: { before, limit: limit as number } }
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/

export type AssetListQuery = { before: string | null; limit: number }

/** `before` is a `createdAt` from an earlier page; anything else is refused. */
export function parseAssetListQuery({
  params,
}: {
  params: URLSearchParams
}): { ok: true; query: AssetListQuery } | { ok: false; error: ApiError } {
  const issues: ValidationIssue[] = []
  const before = params.get('before')
  const rawLimit = params.get('limit')
  const limit = rawLimit === null ? ASSET_PAGE_LIMITS.default : positiveInteger({ text: rawLimit })

  if (before !== null && (!TIMESTAMP.test(before) || Number.isNaN(Date.parse(before)))) {
    issues.push({ path: '$.before', message: 'expected a createdAt from an earlier page' })
  }

  if (limit === null || limit > ASSET_PAGE_LIMITS.max) {
    issues.push({ path: '$.limit', message: `expected 1–${ASSET_PAGE_LIMITS.max}` })
  }

  if (issues.length > 0) {
    return { ok: false, error: apiError({ code: 'invalid', message: 'Request is invalid', issues }) }
  }

  return { ok: true, query: { before, limit: limit as number } }
}

/**
 * `PATCH /designs/:id/versions/:seq` (2 Dec): name any saved version, or
 * take its name off with null. Only the name changes; the version doesn't.
 */
export function parseNameVersionRequest({ value }: { value: unknown }) {
  return parseFields<NameVersionRequest>({
    value,
    required: ['label'],
    check: (record) => (record.label === null ? [] : checkpointLabelIssues({ value: record.label })),
  })
}

export function parseRestoreVersionRequest({ value }: { value: unknown }) {
  return parseFields<RestoreVersionRequest>({
    value,
    required: ['baseSeq', 'mutationKey', 'fromSeq'],
    check: (record) => [
      ...seqIssue({ value: record.baseSeq, path: '$.baseSeq' }),
      ...mutationKeyIssue({ value: record.mutationKey }),
      ...seqIssue({ value: record.fromSeq, path: '$.fromSeq' }),
    ],
  })
}

export function parsePublishVersionRequest({ value }: { value: unknown }) {
  return parseFields<PublishVersionRequest>({
    value,
    required: ['seq'],
    optional: ['displayName', 'allowRemix', 'audience', 'licence'],
    check: (record) => [
      ...seqIssue({ value: record.seq, path: '$.seq' }),
      ...textIssue({ value: record.displayName, path: '$.displayName', max: 40 }),
      ...(record.allowRemix === undefined || typeof record.allowRemix === 'boolean'
        ? []
        : [{ path: '$.allowRemix', message: 'expected true or false' }]),
      ...(record.audience === undefined || (PUBLICATION_AUDIENCES as readonly unknown[]).includes(record.audience)
        ? []
        : [{ path: '$.audience', message: 'expected public or link' }]),
      ...(record.licence === undefined || isPublicationLicence(record.licence)
        ? []
        : [{ path: '$.licence', message: `expected one of ${PUBLICATION_LICENCES.join(', ')}` }]),
    ],
  })
}

export function parseRemixRequest({ value }: { value: unknown }) {
  return parseFields<RemixRequest>({
    value,
    required: ['mutationKey', 'seq'],
    check: (record) => [
      ...mutationKeyIssue({ value: record.mutationKey }),
      ...seqIssue({ value: record.seq, path: '$.seq' }),
    ],
  })
}

export function parseUpdateDesignRequest({ value }: { value: unknown }) {
  return parseFields<UpdateDesignRequest>({
    value,
    required: [],
    optional: ['title', 'description'],
    check: (record) => [
      ...(record.title === undefined && record.description === undefined
        ? [{ path: '$', message: 'expected a title or description' }]
        : []),
      ...textIssue({ value: record.title, path: '$.title', max: 80 }),
      ...(record.description === undefined ||
      (typeof record.description === 'string' && record.description.length <= 500)
        ? []
        : [{ path: '$.description', message: 'expected at most 500 characters' }]),
    ],
  })
}

export function parseProfileRequest({ value }: { value: unknown }) {
  return parseFields<ProfileRequest>({
    value,
    required: [],
    optional: ['displayName', 'handle', 'profilePublic'],
    check: (record) => [
      ...(record.displayName === undefined && record.handle === undefined && record.profilePublic === undefined
        ? [{ path: '$', message: 'expected a displayName, or a handle and profilePublic' }]
        : []),
      ...((record.handle === undefined) !== (record.profilePublic === undefined)
        ? [{ path: '$', message: 'expected handle and profilePublic together' }]
        : []),
      ...(record.displayName === undefined || record.displayName === null || record.displayName === ''
        ? []
        : textIssue({ value: record.displayName, path: '$.displayName', max: 40 })),
      ...(record.handle === undefined || record.handle === null || record.handle === ''
        ? []
        : typeof record.handle === 'string' && isHandle(record.handle.trim().toLowerCase())
          ? []
          : [{ path: '$.handle', message: 'expected 3 to 24 letters, digits or single hyphens' }]),
      ...(record.profilePublic === undefined || typeof record.profilePublic === 'boolean'
        ? []
        : [{ path: '$.profilePublic', message: 'expected true or false' }]),
    ],
  })
}

export function parseReportRequest({ value }: { value: unknown }) {
  return parseFields<ReportRequest>({
    value,
    required: ['reason'],
    optional: ['note', 'commentId'],
    check: (record) => [
      ...(record.commentId === undefined || isUuid(record.commentId) ? [] : [{ path: '$.commentId', message: 'expected a comment id' }]),
      ...(typeof record.reason === 'string' && (REPORT_REASONS as readonly string[]).includes(record.reason)
        ? []
        : [{ path: '$.reason', message: `expected one of ${REPORT_REASONS.join(', ')}` }]),
      ...(record.note === undefined || record.note === ''
        ? []
        : textIssue({ value: record.note, path: '$.note', max: 500 })),
    ],
  })
}

export function parseCommentRequest({ value }: { value: unknown }) {
  return parseFields<CommentRequest>({
    value,
    required: ['body'],
    check: (record) => textIssue({ value: record.body, path: '$.body', max: 500 }),
  })
}

export function parseAcceptTermsRequest({ value }: { value: unknown }) {
  return parseFields<AcceptTermsRequest>({
    value,
    required: ['version'],
    check: (record) => textIssue({ value: record.version, path: '$.version', max: 32 }),
  })
}

export function parseDeleteAccountRequest({ value }: { value: unknown }) {
  return parseFields<DeleteAccountRequest>({
    value,
    required: ['confirmEmail'],
    check: (record) => textIssue({ value: record.confirmEmail, path: '$.confirmEmail', max: 320 }),
  })
}

/** Emails compare without case or outer spaces, as sign-in treats them. */
export function sameEmail({ typed, account }: { typed: string; account: string | null | undefined }) {
  return Boolean(account) && typed.trim().toLowerCase() === account!.trim().toLowerCase()
}

/**
 * Built-in library graphics: valid in documents without an asset row, but
 * only for graphics that actually ship (`src/lib/library-assets.ts`).
 */
export const LIBRARY_ASSET_PREFIX = 'asset_lib_'

/**
 * Every asset a document draws (image layers, image fills and an imported
 * fabric's maps), with the path of each use.
 */
function assetReferences({ document }: { document: CanonicalDocument }) {
  // An imported fabric's maps are the owner's uploads too, checked the same way.
  const references: Array<{ assetId: string; path: string }> = customFabricAssetReferences({ customFabric: document.base.customFabric })

  for (const [panelId, panel] of Object.entries(document.panels)) {
    panel.layers.forEach((layer, index) => {
      const assetId = layerAssetId({ layer })

      if (assetId) {
        references.push({
          assetId,
          path: `$.panels.${panelId}.layers[${index}].${layer.kind === 'fill' ? 'source.assetId' : 'assetId'}`,
        })
      }
    })
  }

  return references
}

/** `asset_lib_*` ids that name no shipped graphic; nothing could draw them. */
export function unknownLibraryReferences({ document }: { document: CanonicalDocument }) {
  return assetReferences({ document }).filter(
    ({ assetId }) => assetId.startsWith(LIBRARY_ASSET_PREFIX) && !isLibraryAssetId({ assetId }),
  )
}

/**
 * Uploaded assets a document references, with the path of each use, so a
 * save can be refused unless every one is a ready asset of the caller.
 */
export function uploadedAssetReferences({ document }: { document: CanonicalDocument }) {
  return assetReferences({ document }).filter(({ assetId }) => !assetId.startsWith(LIBRARY_ASSET_PREFIX))
}
