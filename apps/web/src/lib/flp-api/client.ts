import { isAuthRetryableFetchError } from '@supabase/auth-js'

import type { CanonicalDocument } from '../canonical-document.ts'
import {
  accountGuard,
  applySession,
  signOut,
  useSessionStore,
  waitForSession,
} from '../auth/session-store.ts'
import { getSupabaseClient } from '../auth/supabase-client.ts'
import type { ImageRejectReason } from '../image-validate.ts'
import type {
  ApiErrorCode,
  CreateDesignRequest,
  DesignDetails,
  NameVersionRequest,
  ProfileResponse,
  RemixLink,
  ReportRequest,
  RestoreVersionRequest,
  PublicationAudience,
  PublicationLicence,
  PublishResponse,
  SaveVersionRequest,
  UpdateDesignRequest,
  VersionDetail,
  VersionPage,
  VersionResponse,
  VersionSummary,
} from './contract.ts'
import type { OwnerPublication, UploadRenderKind } from './publication.ts'
import { plainApiMessage } from './plain-messages.ts'

/**
 * Browser calls to `/api/flp/*` (S03 #172). Each call carries the current
 * access token and is dropped as `account-changed` if the account changes
 * before it settles, so account A's response never reaches account B.
 */

export type DesignSummary = {
  id: string
  title: string
  /** `unlisted`: live at its share link only (link-only). */
  visibility: 'private' | 'published' | 'unlisted'
  headSeq: number | null
  updatedAt: string
  /** When it was first made; older servers leave it out. */
  createdAt?: string
  /** The head version's template, for My Studio's garment filter; null with nothing saved. */
  template?: { id: string; version: number } | null
  /** The public slug while published; lets My Studio find its board standing. */
  publicationSlug?: string | null
}

export type DesignWithHead = DesignSummary & {
  description: string
  /**
   * Set on a remix: the original while it is still public, else null, and
   * the freest licence it may be published under (its source's; left out
   * by a server from before licences).
   */
  remix?: { from: RemixLink | null; licenceCap?: PublicationLicence }
  head: {
    seq: number
    kind: VersionResponse['kind']
    content: CanonicalDocument
    contentHash: string
    createdAt: string
  } | null
}

export type FlpResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      code: ApiErrorCode | 'account-changed' | 'network' | 'internal'
      message: string
      headSeq?: number | null
      /** Seconds to wait after `rate_limited` (Q02 #187). */
      retryAfter?: number
      /** Why an uploaded image was rejected (S02 #171). */
      reason?: ImageRejectReason
    }

/**
 * A fresh access token for the same account, or null after signing out.
 * Throws when the auth server could not be reached or failed (offline, a
 * 5xx): the session may still be good, so the call fails as `network` and
 * retries instead of signing the person out.
 */
async function renewOrEnd(): Promise<string | null> {
  const client = getSupabaseClient()

  if (!client) {
    return null
  }

  const { data, error } = await client.auth.refreshSession()

  if (!error && data.session) {
    applySession({ session: data.session })
    return data.session.access_token
  }

  if (error && (isAuthRetryableFetchError(error) || error.status === undefined || error.status >= 500)) {
    throw error
  }

  await signOut({ client, expired: true })
  return null
}

type CallOptions = {
  path: string
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  fetchImpl?: typeof fetch
  /** The request finishes even if the page goes away straight after. */
  keepalive?: boolean
}

/** Waits before re-reading after a passing server or network failure. */
const READ_RETRY_MS = [500, 1500]

/**
 * One API call, with reads retried twice on a passing server or network
 * failure (e.g. a just-issued token briefly refused). Writes are never
 * retried here: they carry their own keys and retry policy (S04 #173).
 */
export async function call<T>({
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  ...options
}: CallOptions & { wait?: (ms: number) => Promise<unknown> }): Promise<FlpResult<T>> {
  let result = await callOnce<T>(options)

  if ((options.method ?? 'GET') !== 'GET') {
    return result
  }

  for (const ms of READ_RETRY_MS) {
    if (result.ok || (result.code !== 'internal' && result.code !== 'network')) {
      break
    }

    await wait(ms)
    result = await callOnce<T>(options)
  }

  return result
}

async function callOnce<T>({
  path,
  method = 'GET',
  body,
  fetchImpl = fetch,
  keepalive,
}: CallOptions): Promise<FlpResult<T>> {
  // A call made while the stored session is still loading (e.g. on a page
  // that renders before its route guard) waits for it instead of failing.
  if (useSessionStore.getState().status === 'loading') {
    await waitForSession({ client: getSupabaseClient() })
  }

  const stillSameAccount = accountGuard()
  const token = useSessionStore.getState().accessToken

  if (!token) {
    return { ok: false, code: 'unauthenticated', message: 'Sign in required' }
  }

  const send = (bearer: string) =>
    fetchImpl(`/api/flp/${path}`, {
      method,
      ...(keepalive ? { keepalive } : {}),
      headers: {
        Authorization: `Bearer ${bearer}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  let response: Response

  try {
    response = await send(token)

    // The server no longer accepts this session (expired, revoked, or the
    // account was deleted): renew it once, or end it so the route guards
    // send the person to sign-in instead of leaving them stuck.
    if (response.status === 401 && stillSameAccount()) {
      const renewed = await renewOrEnd()

      if (!renewed) {
        return { ok: false, code: 'unauthenticated', message: 'Sign in required' }
      }

      response = await send(renewed)
    }
  } catch {
    return stillSameAccount()
      ? { ok: false, code: 'network', message: 'Could not reach the server' }
      : { ok: false, code: 'account-changed', message: 'Account changed' }
  }

  const payload = (response.status === 204 ? null : await response.json().catch(() => null)) as
    | (T & { error?: undefined })
    | {
        error?: {
          code?: string
          message?: string
          headSeq?: number | null
          reason?: ImageRejectReason
        }
      }
    | null

  if (!stillSameAccount()) {
    return { ok: false, code: 'account-changed', message: 'Account changed' }
  }

  // A 200 that isn't JSON came from something in between (a captive
  // portal, a proxy), not the API: retry as if the server wasn't reached.
  if (response.ok && response.status !== 204 && payload === null) {
    return { ok: false, code: 'network', message: 'Could not reach the server' }
  }

  if (!response.ok) {
    // A failure outside the API (a crashed dev server, a proxy) can send `{ error: "text" }`.
    const raw = payload && typeof payload === 'object' && 'error' in payload ? payload.error : undefined
    const error = raw && typeof raw === 'object' ? raw : undefined
    const code = (error?.code as ApiErrorCode | undefined) ?? 'internal'
    const retryAfter = response.status === 429 ? Number(response.headers.get('retry-after')) || 5 : undefined

    return {
      ok: false,
      code,
      message: plainApiMessage({ code, message: error?.message, retryAfter }),
      ...(error && 'headSeq' in error ? { headSeq: error.headSeq } : {}),
      ...(error?.reason ? { reason: error.reason } : {}),
      ...(retryAfter === undefined ? {} : { retryAfter }),
    }
  }

  return { ok: true, data: payload as T }
}

export function listOwnedDesigns({ fetchImpl }: { fetchImpl?: typeof fetch } = {}) {
  return call<{ designs: DesignSummary[] }>({ path: 'designs', fetchImpl })
}

export function getOwnedDesign({
  designId,
  fetchImpl,
}: {
  designId: string
  fetchImpl?: typeof fetch
}) {
  return call<DesignWithHead>({ path: `designs/${designId}`, fetchImpl })
}

export function createOwnedDesign({
  request,
  fetchImpl,
}: {
  request: CreateDesignRequest
  fetchImpl?: typeof fetch
}) {
  return call<VersionResponse>({ path: 'designs', method: 'POST', body: request, fetchImpl })
}

export function saveDesignVersion({
  designId,
  request,
  fetchImpl,
}: {
  designId: string
  request: SaveVersionRequest
  fetchImpl?: typeof fetch
}) {
  return call<VersionResponse>({
    path: `designs/${designId}/versions`,
    method: 'POST',
    body: request,
    fetchImpl,
  })
}

export function restoreDesignVersion({
  designId,
  request,
  fetchImpl,
}: {
  designId: string
  request: RestoreVersionRequest
  fetchImpl?: typeof fetch
}) {
  return call<VersionResponse>({
    path: `designs/${designId}/restore`,
    method: 'POST',
    body: request,
    fetchImpl,
  })
}

/** Name a saved version ("Before the big print"), or take its name off with null. */
export function nameDesignVersion({
  designId,
  seq,
  label,
  fetchImpl,
}: {
  designId: string
  seq: number
  label: string | null
  fetchImpl?: typeof fetch
}) {
  return call<VersionSummary>({
    path: `designs/${designId}/versions/${seq}`,
    method: 'PATCH',
    body: { label } satisfies NameVersionRequest,
    fetchImpl,
  })
}

/** Rename or describe a design (A06 #150); not a new version. */
export function updateDesign({
  designId,
  request,
  fetchImpl,
}: {
  designId: string
  request: UpdateDesignRequest
  fetchImpl?: typeof fetch
}) {
  return call<DesignDetails>({ path: `designs/${designId}`, method: 'PATCH', keepalive: true, body: request, fetchImpl })
}

/** Delete a design, its history and any publication (A07 #151). */
export function deleteDesign({ designId, fetchImpl }: { designId: string; fetchImpl?: typeof fetch }) {
  return call<null>({ path: `designs/${designId}`, method: 'DELETE', fetchImpl })
}

/**
 * A read anyone may make: with the session when signed in (so the answer
 * can say what is the caller's), and without a token when signed out, so a
 * signed-out reader is never asked to sign in. Only a 404 means "not there".
 */
export async function publicRead<T>({
  path,
  fetchImpl = fetch,
  notFound = 'This isn’t available',
  failed = 'This could not load',
}: {
  path: string
  fetchImpl?: typeof fetch
  notFound?: string
  failed?: string
}): Promise<FlpResult<T>> {
  if (useSessionStore.getState().status === 'signed-in') {
    return call<T>({ path, fetchImpl })
  }

  try {
    const response = await fetchImpl(`/api/flp/${path}`)

    if (response.ok) {
      return { ok: true, data: (await response.json()) as T }
    }

    return response.status === 404
      ? { ok: false, code: 'not_found', message: notFound }
      : { ok: false, code: 'internal', message: failed }
  } catch {
    return { ok: false, code: 'network', message: 'Could not reach the server' }
  }
}

/** The name the account shows on published designs (A06 #150). */
export function getProfile({ fetchImpl }: { fetchImpl?: typeof fetch } = {}) {
  return call<ProfileResponse>({ path: 'profile', fetchImpl })
}

export function setDisplayName({
  displayName,
  fetchImpl,
}: {
  displayName: string | null
  fetchImpl?: typeof fetch
}) {
  return call<ProfileResponse>({ path: 'profile', method: 'POST', body: { displayName }, fetchImpl })
}

/** The public profile (`/u/:handle`): a handle, and whether everyone can see it. */
export function setPublicProfile({
  handle,
  profilePublic,
  fetchImpl,
}: {
  handle: string | null
  profilePublic: boolean
  fetchImpl?: typeof fetch
}) {
  return call<ProfileResponse>({ path: 'profile', method: 'POST', body: { handle, profilePublic }, fetchImpl })
}

/** Reports a published design to the operators. */
export function reportDesign({ slug, request, fetchImpl }: { slug: string; request: ReportRequest; fetchImpl?: typeof fetch }) {
  return call<{ reported: true }>({ path: `public/${encodeURIComponent(slug)}/report`, method: 'POST', body: request, fetchImpl })
}

/** Records that this account accepted the terms in force (P1). */
export function acceptTerms({ version, fetchImpl }: { version: string; fetchImpl?: typeof fetch }) {
  return call<ProfileResponse>({ path: 'terms', method: 'POST', body: { version }, fetchImpl })
}

/**
 * Deletes this account and everything it stored (P1). `confirmEmail` must
 * be the account's own email. The caller signs out locally afterwards.
 */
export function deleteOwnAccount({ confirmEmail, fetchImpl }: { confirmEmail: string; fetchImpl?: typeof fetch }) {
  return call<null>({ path: 'account', method: 'DELETE', body: { confirmEmail }, fetchImpl })
}

/** Publication state for the owner (P03 #181). */
export function getPublication({ designId, fetchImpl }: { designId: string; fetchImpl?: typeof fetch }) {
  return call<{ publication: OwnerPublication | null }>({ path: `designs/${designId}/publication`, fetchImpl })
}

/** Upload the views of one saved version (P02 #180). Data is base64 JPEG/PNG. */
/**
 * Store one saved version's views. `stamp` records what drew them (C2); a
 * view the version already has is kept, and comes back in `kept`.
 */
export function uploadRenders({
  designId,
  seq,
  renders,
  stamp,
  stillVersion,
  fetchImpl,
}: {
  designId: string
  seq: number
  renders: Array<{ kind: UploadRenderKind; data: string }>
  stamp?: { templateId: string; templateVersion: number; compilerVersion: number }
  /** The studio look that drew them (`still-version.ts`): a newer one replaces older pictures. */
  stillVersion?: number
  fetchImpl?: typeof fetch
}) {
  return call<{ seq: number; kinds: UploadRenderKind[]; kept?: UploadRenderKind[] }>({
    path: `designs/${designId}/renders`,
    method: 'POST',
    body: { seq, renders, ...(stamp ?? {}), ...(stillVersion === undefined ? {} : { stillVersion }) },
    fetchImpl,
  })
}

export function publishDesign({
  designId,
  seq,
  displayName,
  allowRemix,
  audience,
  licence,
  fetchImpl,
}: {
  designId: string
  seq: number
  displayName?: string
  /** Left out keeps the publication's current choice. */
  allowRemix?: boolean
  /** `link`: only people with the link; left out keeps the current audience. */
  audience?: PublicationAudience
  /** Left out keeps the current licence (the live panel's audience switch). */
  licence?: PublicationLicence
  fetchImpl?: typeof fetch
}) {
  return call<PublishResponse>({
    path: `designs/${designId}/publication`,
    method: 'POST',
    body: {
      seq,
      ...(displayName ? { displayName } : {}),
      ...(allowRemix === undefined ? {} : { allowRemix }),
      ...(audience === undefined ? {} : { audience }),
      ...(licence === undefined ? {} : { licence }),
    },
    fetchImpl,
  })
}

/**
 * Copies published version `seq` of `slug` into a new private design of the
 * caller's. `mutationKey` makes a retry return the same remix.
 */
export function remixPublishedDesign({
  slug,
  seq,
  mutationKey,
  fetchImpl,
}: {
  slug: string
  seq: number
  mutationKey: string
  fetchImpl?: typeof fetch
}) {
  return call<VersionResponse>({
    path: `public/${encodeURIComponent(slug)}/remix`,
    method: 'POST',
    body: { seq, mutationKey },
    fetchImpl,
  })
}

/**
 * Store the link-preview card of the live publication (`share-card.ts`).
 * `title`, `displayName` and `seq` are what the card shows; the server
 * refuses a card that isn't for the live publication.
 */
export function uploadShareCard({
  designId,
  seq,
  title,
  displayName,
  data,
  fetchImpl,
}: {
  designId: string
  seq: number
  title: string
  displayName: string | null
  /** Base64 JPEG or PNG, 1200×630. */
  data: string
  fetchImpl?: typeof fetch
}) {
  return call<{ seq: number; fingerprint: string }>({
    path: `designs/${designId}/share-card`,
    method: 'POST',
    body: { seq, title, displayName, data },
    fetchImpl,
  })
}

export function unpublishDesign({ designId, fetchImpl }: { designId: string; fetchImpl?: typeof fetch }) {
  return call<null>({ path: `designs/${designId}/publication`, method: 'DELETE', fetchImpl })
}

export { getPublicDesign } from './public-read.ts'

/** One newest-first page of a design's history (S07 #176). */
export function listDesignVersions({
  designId,
  before = null,
  limit,
  fetchImpl,
}: {
  designId: string
  before?: number | null
  limit?: number
  fetchImpl?: typeof fetch
}) {
  const params = new URLSearchParams()

  if (before !== null) {
    params.set('before', String(before))
  }

  if (limit !== undefined) {
    params.set('limit', String(limit))
  }

  const query = params.toString()
  return call<VersionPage>({
    path: `designs/${designId}/versions${query ? `?${query}` : ''}`,
    fetchImpl,
  })
}

/** One version's content, for read-only preview (S07 #176). */
export function getDesignVersion({
  designId,
  seq,
  fetchImpl,
}: {
  designId: string
  seq: number
  fetchImpl?: typeof fetch
}) {
  return call<VersionDetail>({ path: `designs/${designId}/versions/${seq}`, fetchImpl })
}
