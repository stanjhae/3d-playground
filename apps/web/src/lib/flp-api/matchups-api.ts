import { type SupabaseClient, createClient } from '@supabase/supabase-js'

import { validateImage } from '../image-validate.ts'
import { SHARE_CARD } from '../share-card.ts'
import { type ApiError, apiError } from './contract.ts'
import {
  type MatchupStateRow,
  currentMatchupCard,
  isMatchupSlug,
  matchupCardStoragePath,
  matchupView,
  parseCreateMatchup,
  parseMatchupCard,
  parseMatchupPick,
} from './matchups.ts'
import { PUBLIC_CACHE_CONTROL, PUBLIC_ROBOTS, type PublicDesign, findPublishedDesign, publicDesignPayload, readPublicCard } from './publication.ts'
import type { FlpServerEnv, RateBucket } from './server.ts'

/**
 * `/api/flp/public/matchups…` — this or that (`matchups.ts`):
 *
 * - POST /public/matchups `{ left, right }`: a signed-in account puts two
 *   live designs head to head and gets the short slug (the same one again
 *   for the same pair).
 * - GET /public/matchups/:slug: the two designs and, once the viewer has
 *   picked, the counts. Signed out too.
 * - POST /public/matchups/:slug/pick `{ side }`: the viewer's one pick.
 * - POST /public/matchups/:slug/card `{ data }`: the creator's browser
 *   stores the link-preview card it drew; GET streams it while it still
 *   shows the live versions, else the first live design's card.
 *
 * The session, rate-limit and terms checks are the API server's own,
 * passed in so this file doesn't import `server.ts` back.
 */

export type MatchupServerChecks = {
  verifiedUser: (args: { request: Request; admin: SupabaseClient }) => Promise<{ userId: string } | null>
  rateLimited: (args: {
    admin: SupabaseClient
    userId: string
    bucket: RateBucket
    env: FlpServerEnv
    limit?: number
    name?: string
  }) => Promise<Response | null>
  termsRefusal: (args: { admin: SupabaseClient; userId: string; message: string }) => Promise<Response | null>
  readJson: (args: { request: Request }) => Promise<{ ok: true; value: unknown } | { ok: false; error: ApiError }>
}

/** New matchups per account per minute; picks share the vote limit. */
export const MATCHUP_CREATE_LIMIT = 10

const BUCKET = 'design-assets'

function json({ status, body }: { status: number; body: unknown }) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

const fail = (error: ApiError) => json({ status: error.status, body: error.body })

const internal = () => json({ status: 500, body: { error: { code: 'internal', message: 'Something went wrong' } } })

const methodNotAllowed = () =>
  json({ status: 405, body: { error: { code: 'method_not_allowed', message: 'Method not allowed' } } })

const matchupMissing = () => fail(apiError({ code: 'not_found', message: 'This matchup isn’t available' }))

function dbFailed({ fn, error }: { fn: string; error: { code?: string } }) {
  console.error('flp matchup failed', { fn, code: error.code })
  return internal()
}

function decodeBase64({ value }: { value: string }) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

async function sha256Hex({ bytes }: { bytes: ArrayBuffer }) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function readState({ admin, slug, viewerId }: { admin: SupabaseClient; slug: string; viewerId: string | null }) {
  const { data, error } = await admin.rpc('flp_matchup_state', { p_slug: slug, p_viewer_id: viewerId })
  return { row: ((data ?? []) as MatchupStateRow[])[0] ?? null, error }
}

/** Each live side's public payload; null for a side that isn't live. */
async function liveDesigns({ admin, row }: { admin: SupabaseClient; row: MatchupStateRow }) {
  const one = async (slug: string, live: boolean): Promise<PublicDesign | null> => {
    if (!live) {
      return null
    }

    const published = await findPublishedDesign({ admin, slug })
    return published ? publicDesignPayload({ published }) : null
  }

  const [left, right] = await Promise.all([one(row.slug_a, row.live_a), one(row.slug_b, row.live_b)])
  return { left, right }
}

async function viewResponse({ admin, row, signedIn, status = 200 }: { admin: SupabaseClient; row: MatchupStateRow; signedIn: boolean; status?: number }) {
  try {
    const { left, right } = await liveDesigns({ admin, row })
    return json({ status, body: matchupView({ row, left, right, signedIn }) })
  } catch (error) {
    console.error('flp matchup design read failed', { error })
    return internal()
  }
}

async function createMatchup({ request, env, admin, checks }: { request: Request; env: FlpServerEnv; admin: SupabaseClient; checks: MatchupServerChecks }) {
  const user = await checks.verifiedUser({ request, admin })

  if (!user) {
    return fail(apiError({ code: 'unauthenticated', message: 'Sign in required' }))
  }

  const limited = await checks.rateLimited({ admin, userId: user.userId, bucket: 'vote', env, limit: MATCHUP_CREATE_LIMIT, name: 'matchup' })

  if (limited) {
    return limited
  }

  // A matchup is a public page, like a vote: it takes the current terms.
  const terms = await checks.termsRefusal({ admin, userId: user.userId, message: 'Accept the current terms to make a matchup' })

  if (terms) {
    return terms
  }

  const body = await checks.readJson({ request })

  if (!body.ok) {
    return fail(body.error)
  }

  const parsed = parseCreateMatchup({ value: body.value })

  if (!parsed.ok) {
    return fail(parsed.error)
  }

  const { data, error } = await admin
    .rpc('flp_create_matchup', { p_creator_id: user.userId, p_slug_a: parsed.left, p_slug_b: parsed.right })
    .single<{ slug: string }>()

  if (error) {
    if (error.code === 'FL404') {
      return fail(apiError({ code: 'not_found', message: 'One of these designs isn’t published' }))
    }

    if (error.code === 'FL422') {
      return fail(apiError({ code: 'invalid', message: 'Choose two different designs' }))
    }

    return dbFailed({ fn: 'flp_create_matchup', error })
  }

  return json({ status: 201, body: { slug: data.slug } })
}

async function pickSide({
  request,
  env,
  admin,
  slug,
  checks,
}: {
  request: Request
  env: FlpServerEnv
  admin: SupabaseClient
  slug: string
  checks: MatchupServerChecks
}) {
  const user = await checks.verifiedUser({ request, admin })

  if (!user) {
    return fail(apiError({ code: 'unauthenticated', message: 'Sign in required' }))
  }

  const limited = await checks.rateLimited({ admin, userId: user.userId, bucket: 'vote', env })

  if (limited) {
    return limited
  }

  const terms = await checks.termsRefusal({ admin, userId: user.userId, message: 'Accept the current terms to pick' })

  if (terms) {
    return terms
  }

  const body = await checks.readJson({ request })

  if (!body.ok) {
    return fail(body.error)
  }

  const parsed = parseMatchupPick({ value: body.value })

  if (!parsed.ok) {
    return fail(parsed.error)
  }

  const before = await readState({ admin, slug, viewerId: user.userId })

  if (before.error) {
    return dbFailed({ fn: 'flp_matchup_state', error: before.error })
  }

  if (!before.row) {
    return matchupMissing()
  }

  const chosen = parsed.side === 'left' ? before.row.slug_a : before.row.slug_b
  const { data, error } = await admin.rpc('flp_pick_matchup', { p_voter_id: user.userId, p_slug: slug, p_chosen_slug: chosen })

  if (error) {
    if (error.code === 'FL409') {
      return fail(apiError({ code: 'own_design', message: 'You can’t pick your own design' }))
    }

    if (error.code === 'FL410') {
      return fail(apiError({ code: 'conflict', message: 'This matchup has ended: one of the designs isn’t published any more' }))
    }

    return error.code === 'FL404' ? matchupMissing() : dbFailed({ fn: 'flp_pick_matchup', error })
  }

  const row = ((data ?? []) as MatchupStateRow[])[0]
  return row ? viewResponse({ admin, row, signedIn: true }) : matchupMissing()
}

async function storeCard({
  request,
  env,
  admin,
  slug,
  checks,
}: {
  request: Request
  env: FlpServerEnv
  admin: SupabaseClient
  slug: string
  checks: MatchupServerChecks
}) {
  const user = await checks.verifiedUser({ request, admin })

  if (!user) {
    return fail(apiError({ code: 'unauthenticated', message: 'Sign in required' }))
  }

  // An image upload, counted like the share card a publish stores.
  const limited = await checks.rateLimited({ admin, userId: user.userId, bucket: 'publish', env })

  if (limited) {
    return limited
  }

  const stored = await admin
    .from('matchups')
    .select('creator_id, card_path')
    .eq('slug', slug)
    .maybeSingle<{ creator_id: string; card_path: string | null }>()

  if (stored.error) {
    return dbFailed({ fn: 'matchups', error: stored.error })
  }

  // Someone else's matchup reads as missing, like someone else's design.
  if (!stored.data || stored.data.creator_id !== user.userId) {
    return matchupMissing()
  }

  const state = await readState({ admin, slug, viewerId: null })

  if (state.error || !state.row) {
    return state.error ? dbFailed({ fn: 'flp_matchup_state', error: state.error }) : matchupMissing()
  }

  if (!state.row.live_a || !state.row.live_b || state.row.seq_a == null || state.row.seq_b == null) {
    return fail(apiError({ code: 'conflict', message: 'This matchup has ended' }))
  }

  const body = await checks.readJson({ request })

  if (!body.ok) {
    return fail(body.error)
  }

  const parsed = parseMatchupCard({ value: body.value })

  if (!parsed.ok) {
    return fail(parsed.error)
  }

  let bytes: Uint8Array

  try {
    bytes = decodeBase64({ value: parsed.data })
  } catch {
    return fail(apiError({ code: 'invalid', message: 'Expected base64 image data' }))
  }

  const checked = await validateImage({ bytes })

  if (!checked.ok || checked.image.width !== SHARE_CARD.width || checked.image.height !== SHARE_CARD.height) {
    return fail(
      apiError({
        code: 'invalid',
        message: checked.ok ? `The card must be ${SHARE_CARD.width}×${SHARE_CARD.height} pixels` : checked.message,
      }),
    )
  }

  const mimeType = checked.image.mimeType === 'image/png' ? 'image/png' : 'image/jpeg'
  const path = matchupCardStoragePath({ creatorId: user.userId, slug, sha256: checked.image.sha256, mimeType })
  const uploaded = await admin.storage.from(BUCKET).upload(path, checked.image.bytes, { contentType: mimeType, upsert: true })

  if (uploaded.error) {
    console.error('flp matchup card upload failed')
    return internal()
  }

  const saved = await admin
    .from('matchups')
    .update({ card_path: path, card_sha256: checked.image.sha256, card_seq_a: state.row.seq_a, card_seq_b: state.row.seq_b })
    .eq('slug', slug)

  if (saved.error) {
    return dbFailed({ fn: 'matchups', error: saved.error })
  }

  // The card it replaces. Best effort: anything left goes with the account.
  if (stored.data.card_path && stored.data.card_path !== path) {
    await admin.storage.from(BUCKET).remove([stored.data.card_path]).catch(() => undefined)
  }

  return json({ status: 201, body: { seqA: state.row.seq_a, seqB: state.row.seq_b } })
}

/**
 * The card while it shows the live versions and its bytes are the ones
 * checked at upload; otherwise the first live design's own card (a crawler
 * may come back long after), and 404 when neither design is live.
 */
async function readCard({ admin, slug }: { admin: SupabaseClient; slug: string }) {
  const { row, error } = await readState({ admin, slug, viewerId: null })

  if (error) {
    return dbFailed({ fn: 'flp_matchup_state', error })
  }

  if (!row) {
    return matchupMissing()
  }

  const card = currentMatchupCard({ row })

  if (card) {
    const { data } = await admin.storage.from(BUCKET).download(card.path)

    if (data) {
      const bytes = await data.arrayBuffer()

      if ((await sha256Hex({ bytes })) === card.sha256) {
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': data.type || 'image/jpeg',
            'Cache-Control': PUBLIC_CACHE_CONTROL,
            'X-Content-Type-Options': 'nosniff',
            'X-Robots-Tag': PUBLIC_ROBOTS,
          },
        })
      }

      console.error('flp matchup card hash mismatch')
    }
  }

  const live = row.live_a ? row.slug_a : row.live_b ? row.slug_b : null
  return live ? readPublicCard({ admin, slug: live, search: new URLSearchParams() }) : matchupMissing()
}

export async function handleMatchups({
  request,
  env,
  path,
  checks,
}: {
  request: Request
  env: FlpServerEnv
  /** The path after `public/matchups`: [], [slug], [slug, 'pick'] or [slug, 'card']. */
  path: string[]
  checks: MatchupServerChecks
}): Promise<Response> {
  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const [slug, action, ...rest] = path

  if (!slug) {
    return request.method === 'POST' ? createMatchup({ request, env, admin, checks }) : methodNotAllowed()
  }

  if (!isMatchupSlug(slug) || rest.length > 0 || (action && action !== 'pick' && action !== 'card')) {
    return matchupMissing()
  }

  if (action === 'pick') {
    return request.method === 'POST' ? pickSide({ request, env, admin, slug, checks }) : methodNotAllowed()
  }

  if (action === 'card') {
    if (request.method === 'POST') {
      return storeCard({ request, env, admin, slug, checks })
    }

    return request.method === 'GET' ? readCard({ admin, slug }) : methodNotAllowed()
  }

  if (request.method !== 'GET') {
    return methodNotAllowed()
  }

  // Signed out reads too; a stale token reads as signed out, as on the vote count.
  const user = await checks.verifiedUser({ request, admin })
  const { row, error } = await readState({ admin, slug, viewerId: user?.userId ?? null })

  if (error) {
    return dbFailed({ fn: 'flp_matchup_state', error })
  }

  return row ? viewResponse({ admin, row, signedIn: Boolean(user) }) : matchupMissing()
}
