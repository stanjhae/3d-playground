import { ModerationError, hideCommentAsOperator, takeDownPublication } from '@flv/moderation'
import type { SupabaseClient } from '@supabase/supabase-js'

import { COMMENT_STATES, type CommentState, FEED_KINDS, type FeedKind } from './explore-shared.ts'
import { type AdminAction, LIST_LIMIT, PanelError } from './panels.ts'

export { COMMENT_STATES, type CommentState, FEED_KINDS, type FeedKind }

/**
 * The admin's 360° reads and the actions that go with them: one search over
 * everything, one design in full, every comment, a feed of what is
 * happening, matchups, storage and one account's activity (migration
 * `20261210130000_flp_admin_360.sql`). Like panels.ts, every function gets
 * the service-role client and must only run after `requireAdmin`.
 */

function failed(what: string, error: { code?: string; message?: string } | null) {
  return new Error(`${what} failed: ${error?.code ?? error?.message ?? 'unknown'}`)
}

/** The longest search the admin sends to SQL. */
export const MAX_QUERY = 200

/** A search box's text: trimmed, at most MAX_QUERY characters, or a 400. */
export function parseQuery(value: string | null, { required = false } = {}) {
  const query = (value ?? '').trim()

  if (query.length > MAX_QUERY) {
    throw new PanelError(400, 'invalid', `Search for at most ${MAX_QUERY} characters`)
  }

  if (required && !query) {
    throw new PanelError(400, 'invalid', 'Send ?q=<what to look for>')
  }

  return query
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export type SearchResults = {
  users: { id: string; email: string | null; displayName: string | null; handle: string | null; createdAt: string }[]
  designs: { id: string; title: string; visibility: string; ownerId: string; ownerEmail: string | null; updatedAt: string }[]
  publications: { slug: string; title: string | null; status: string; designId: string | null; ownerId: string; ownerEmail: string | null; updatedAt: string }[]
  comments: { id: string; slug: string; body: string; authorId: string; authorEmail: string | null; createdAt: string; hidden: boolean; designId: string | null }[]
  matchups: { slug: string; slugA: string; slugB: string; creatorId: string; createdAt: string }[]
  reports: { id: string; slug: string; reason: string; status: string; createdAt: string; designId: string | null }[]
}

/** Accounts, designs, links, comments, matchups and reports matching `query`, a few of each. */
export async function search({ client, query }: { client: SupabaseClient; query: string }): Promise<SearchResults> {
  const { data, error } = await client.rpc('flp_admin_search', { p_query: query, p_limit: 8 })

  if (error) {
    throw failed('search', error)
  }

  return data as SearchResults
}

// ---------------------------------------------------------------------------
// One design
// ---------------------------------------------------------------------------

export type DesignDetail = {
  design: {
    id: string
    title: string
    description: string
    visibility: 'private' | 'published' | 'unlisted'
    headSeq: number | null
    createdAt: string
    updatedAt: string
    remixedFromSlug: string | null
    remixedFromSeq: number | null
    remixedFromDesignId: string | null
  }
  owner: { id: string; email: string | null; displayName: string | null; handle: string | null } | null
  publication: {
    slug: string
    status: 'published' | 'unlisted' | 'revoked'
    versionSeq: number | null
    title: string | null
    displayName: string | null
    publishedAt: string | null
    revokedAt: string | null
    revokedBy: string | null
    licence: string
    allowRemix: boolean
  } | null
  hold: { reason: string; heldBy: string; heldAt: string; clearedBy: string | null; clearedAt: string | null } | null
  counts: {
    versions: number
    versionBytes: number
    renders: number
    votes: number
    colourwayPicks: number
    wearAnswers: number
    wouldWear: number
    comments: number
    hiddenComments: number
    comparisonWins: number
    matchupPicks: number
    remixes: number
    openReports: number
  }
  versions: { seq: number; kind: string; label: string | null; bytes: number; restoredFromSeq: number | null; createdAt: string }[]
  votes: { voterId: string; email: string | null; createdAt: string }[]
  comments: AdminComment[]
  reports: {
    id: string
    reason: string
    note: string | null
    status: 'open' | 'dismissed' | 'actioned'
    commentId: string | null
    reporterId: string | null
    reporterEmail: string | null
    createdAt: string
    resolvedAt: string | null
    resolvedBy: string | null
  }[]
  matchups: { slug: string; otherSlug: string; otherTitle: string | null; otherDesignId: string | null; creatorId: string; createdAt: string; picksFor: number; picksAgainst: number }[]
  remixes: { designId: string; title: string; ownerId: string; ownerEmail: string | null; createdAt: string }[]
  adminActions: AdminAction[]
}

export type AdminComment = {
  id: string
  authorId: string
  authorEmail: string | null
  body: string
  createdAt: string
  hiddenAt: string | null
  hiddenBy: string | null
}

/** The design a publication link belongs to, or null. */
async function designForSlug({ client, slug }: { client: SupabaseClient; slug: string }) {
  const { data, error } = await client.from('publications').select('design_id').eq('slug', slug).maybeSingle<{ design_id: string | null }>()

  if (error) {
    throw failed('publication read', error)
  }

  return data?.design_id ?? null
}

/** One design in full, by its id or by its publication's link. */
export async function designDetail({ client, id, slug }: { client: SupabaseClient; id?: string; slug?: string }): Promise<DesignDetail> {
  const designId = id ?? (slug ? await designForSlug({ client, slug }) : null)

  if (!designId) {
    throw new PanelError(404, 'not_found', slug ? 'No design has that link (it may have been deleted)' : 'No design has that id')
  }

  const { data, error } = await client.rpc('flp_admin_design_detail', { p_design_id: designId })

  if (error) {
    throw failed('design detail', error)
  }

  if (!data) {
    throw new PanelError(404, 'not_found', 'No design has that id')
  }

  return data as DesignDetail
}

/**
 * Takes a design down and holds its link, without a report: it leaves the
 * board, its link stops working and the owner can't publish it again until
 * an admin clears the hold. Works on a design already withdrawn.
 */
export async function holdDesign({ client, designId, reason, operator }: { client: SupabaseClient; designId: string; reason: string; operator: string }) {
  const { data, error } = await client.from('publications').select('slug, owner_id').eq('design_id', designId).maybeSingle<{ slug: string; owner_id: string }>()

  if (error) {
    throw failed('publication read', error)
  }

  if (!data) {
    throw new PanelError(409, 'never_published', 'That design has never been published, so there is no link to hold')
  }

  try {
    await takeDownPublication({ admin: client, slug: data.slug, reason, heldBy: operator })
  } catch (failure) {
    if (failure instanceof ModerationError) {
      throw failure.code === 'not_found' ? new PanelError(404, 'not_found', failure.message) : new PanelError(422, failure.code, failure.message)
    }

    throw failure
  }

  return { slug: data.slug, ownerId: data.owner_id }
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

export function parseCommentState(value: string | null): CommentState {
  if (value === null || value === '') return 'all'

  if (!COMMENT_STATES.includes(value as CommentState)) {
    throw new PanelError(400, 'invalid', `state is one of ${COMMENT_STATES.join(', ')}`)
  }

  return value as CommentState
}

export type CommentRow = AdminComment & { slug: string; title: string | null; designId: string | null; authorHandle: string | null; openReports: number }

type RawComment = {
  id: string
  slug: string
  title: string | null
  design_id: string | null
  author_id: string
  author_email: string | null
  author_handle: string | null
  body: string
  created_at: string
  hidden_at: string | null
  hidden_by: string | null
  open_reports: number
  total: number
}

/** Comments newest first, one page at a time. */
export async function listComments({ client, state, query, page }: { client: SupabaseClient; state: CommentState; query: string; page: number }) {
  const { data, error } = await client.rpc('flp_admin_comments', { p_state: state, p_query: query, p_limit: LIST_LIMIT, p_offset: (page - 1) * LIST_LIMIT })

  if (error) {
    throw failed('comments', error)
  }

  const rows = data as RawComment[]

  return {
    total: rows[0]?.total ?? 0,
    page,
    pageSize: LIST_LIMIT,
    comments: rows.map((row): CommentRow => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      designId: row.design_id,
      authorId: row.author_id,
      authorEmail: row.author_email,
      authorHandle: row.author_handle,
      body: row.body,
      createdAt: row.created_at,
      hiddenAt: row.hidden_at,
      hiddenBy: row.hidden_by,
      openReports: row.open_reports,
    })),
  }
}

/** A comment's link and author, for the admin log; 404 when there is none. */
async function commentInfo({ client, id }: { client: SupabaseClient; id: string }) {
  const { data, error } = await client.from('publication_comments').select('slug, author_id').eq('id', id).maybeSingle<{ slug: string; author_id: string }>()

  if (error) {
    throw failed('comment read', error)
  }

  if (!data) {
    throw new PanelError(404, 'not_found', 'No comment has that id')
  }

  return { slug: data.slug, ownerId: data.author_id }
}

/** Hides a comment for everyone, as an operator. Hiding a hidden comment changes nothing. */
export async function hideComment({ client, id, operator }: { client: SupabaseClient; id: string; operator: string }) {
  const info = await commentInfo({ client, id })

  try {
    await hideCommentAsOperator({ admin: client, commentId: id, hiddenBy: operator })
  } catch (failure) {
    if (failure instanceof ModerationError) {
      throw failure.code === 'not_found' ? new PanelError(404, 'not_found', failure.message) : new PanelError(422, failure.code, failure.message)
    }

    throw failure
  }

  return info
}

/** Shows a comment an operator hid. One its author or the design's owner took down stays down (409). */
export async function unhideComment({ client, id }: { client: SupabaseClient; id: string }) {
  const info = await commentInfo({ client, id })
  const { error } = await client.rpc('flp_unhide_comment_operator', { p_comment_id: id })

  if (error) {
    if (error.code === 'FL404') throw new PanelError(404, 'not_found', 'No comment has that id')
    if (error.code === 'FL409') throw new PanelError(409, 'not_operator', 'Its author or the design’s owner took it down: only they can')
    throw failed('unhide', error)
  }

  return info
}

// ---------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------


export const FEED_PAGE = 100

/** `?kinds=vote,comment`: known kinds only, or null for all. */
export function parseKinds(value: string | null): FeedKind[] | null {
  if (!value) return null
  const kinds = [...new Set(value.split(','))]

  if (kinds.length > FEED_KINDS.length || !kinds.every((kind) => FEED_KINDS.includes(kind as FeedKind))) {
    throw new PanelError(400, 'invalid', `kinds are any of ${FEED_KINDS.join(', ')}`)
  }

  return kinds as FeedKind[]
}

/** `?before=<ISO time>`: the feed's cursor, or null for now. */
export function parseBefore(value: string | null) {
  if (!value) return null
  const time = Date.parse(value)

  if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(value) || Number.isNaN(time)) {
    throw new PanelError(400, 'invalid', 'before is an ISO time, e.g. 2026-12-10T12:00:00Z')
  }

  return new Date(time).toISOString()
}

export type FeedEvent = {
  kind: FeedKind
  at: string
  actorId: string | null
  actorEmail: string | null
  designId: string | null
  slug: string | null
  title: string | null
  detail: Record<string, unknown>
}

type RawEvent = { kind: FeedKind; at: string; actor_id: string | null; actor_email: string | null; design_id: string | null; slug: string | null; title: string | null; detail: Record<string, unknown> }

/**
 * The latest events before `before`, newest first, and the cursor for the
 * next page (the last event's time; null when this page wasn't full).
 */
export async function feed({ client, before, kinds }: { client: SupabaseClient; before: string | null; kinds: FeedKind[] | null }) {
  const { data, error } = await client.rpc('flp_admin_feed', { p_before: before, p_limit: FEED_PAGE, p_kinds: kinds })

  if (error) {
    throw failed('feed', error)
  }

  const events = (data as RawEvent[]).map((row): FeedEvent => ({
    kind: row.kind,
    at: row.at,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    designId: row.design_id,
    slug: row.slug,
    title: row.title,
    detail: row.detail ?? {},
  }))

  return { events, next: events.length === FEED_PAGE ? events.at(-1)!.at : null }
}

// ---------------------------------------------------------------------------
// Matchups
// ---------------------------------------------------------------------------

export type MatchupSide = { slug: string; title: string | null; designId: string | null; picks: number }
export type AdminMatchup = { slug: string; a: MatchupSide; b: MatchupSide; creatorId: string; creatorEmail: string | null; createdAt: string }

type RawMatchup = {
  slug: string
  slug_a: string
  title_a: string | null
  design_a: string | null
  picks_a: number
  slug_b: string
  title_b: string | null
  design_b: string | null
  picks_b: number
  creator_id: string
  creator_email: string | null
  created_at: string
  total: number
}

/** Matchups newest first, each side with its picks. */
export async function listMatchups({ client, page }: { client: SupabaseClient; page: number }) {
  const { data, error } = await client.rpc('flp_admin_matchups', { p_limit: LIST_LIMIT, p_offset: (page - 1) * LIST_LIMIT })

  if (error) {
    throw failed('matchups', error)
  }

  const rows = data as RawMatchup[]

  return {
    total: rows[0]?.total ?? 0,
    page,
    pageSize: LIST_LIMIT,
    matchups: rows.map((row): AdminMatchup => ({
      slug: row.slug,
      a: { slug: row.slug_a, title: row.title_a, designId: row.design_a, picks: row.picks_a },
      b: { slug: row.slug_b, title: row.title_b, designId: row.design_b, picks: row.picks_b },
      creatorId: row.creator_id,
      creatorEmail: row.creator_email,
      createdAt: row.created_at,
    })),
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

export type StoragePanel = {
  /** Null when the database wouldn't show Supabase's own record. */
  buckets: { bucket: string; objects: number; bytes: number }[] | null
  uploads: { status: string; count: number; bytes: number }[]
  patternMeshes: { count: number; ready: number; bytes: number }
  versions: { count: number; bytes: number }
  renders: { count: number; ready: number }
  thumbnails: number
  topAccounts: { accountId: string; email: string | null; uploads: number; bytes: number }[]
}

export async function storagePanel({ client }: { client: SupabaseClient }): Promise<StoragePanel> {
  const { data, error } = await client.rpc('flp_admin_storage')

  if (error) {
    throw failed('storage', error)
  }

  return data as StoragePanel
}

// ---------------------------------------------------------------------------
// One account's activity
// ---------------------------------------------------------------------------

type Linked = { slug: string; title: string | null; designId: string | null; createdAt: string }

export type UserActivity = {
  profilePublic: boolean
  follows: {
    followers: number
    following: number
    recentFollowers: { id: string; email: string | null; createdAt: string }[]
    recentFollowing: { id: string; email: string | null; createdAt: string }[]
  }
  comments: (Linked & { id: string; body: string; hiddenAt: string | null; hiddenBy: string | null })[]
  votes: Linked[]
  uploads: {
    byStatus: { status: string; count: number; bytes: number }[]
    recent: { id: string; status: string; mime: string; bytes: number | null; width: number | null; height: number | null; rejection: string | null; createdAt: string }[]
  }
  patternMeshes: { count: number; bytes: number }
  matchups: { slug: string; slugA: string; slugB: string; createdAt: string }[]
  matchupPicks: number
  wearAnswers: number
  feedback: { id: string; rating: number | null; message: string | null; route: string | null; createdAt: string }[]
  refusals: { kind: string; bucket: string; count: number; lastAt: string }[]
  ai: { model: string; outcome: string; costMicros: number; createdAt: string }[]
  deletedDesigns: { by: string; detail: Record<string, unknown>; createdAt: string }[]
}

export async function userActivity({ client, id }: { client: SupabaseClient; id: string }): Promise<UserActivity> {
  const { data, error } = await client.rpc('flp_admin_user_activity', { p_user_id: id })

  if (error) {
    throw failed('user activity', error)
  }

  if (!data) {
    throw new PanelError(404, 'not_found', 'No account has that id')
  }

  return data as UserActivity
}
