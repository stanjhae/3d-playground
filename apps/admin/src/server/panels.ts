import {
  ModerationError,
  type ModerationHold,
  type OpenReport,
  type VoteAuditRow,
  activeHolds,
  clearModerationHold,
  hideCommentAsOperator,
  listVoteAudit,
  openReports,
  resolveReport,
  takeDownPublication,
} from '@flv/moderation'
import type { SupabaseClient } from '@supabase/supabase-js'

import hostedSummary from './hosted-summary.gen.json' with { type: 'json' }

/**
 * What each admin panel reads and does. Every function here gets the
 * service-role client, so it must only be called after `requireAdmin`
 * (handlers.ts). Errors are thrown; the handler turns them into answers.
 */

/** How many rows a list answers with at most. */
export const LIST_LIMIT = 50
const SITE_TIMEOUT_MS = 4000

export class PanelError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function failed(what: string, error: { code?: string; message?: string } | null) {
  return new Error(`${what} failed: ${error?.code ?? error?.message ?? 'unknown'}`)
}

/** A page number from the query string: 1 and up, anything else is 1. */
export function parsePage(value: string | null) {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export type AdminUser = {
  id: string
  email: string | null
  createdAt: string
  lastSignInAt: string | null
  displayName: string | null
  handle: string | null
  designs: number
}

type UserRow = {
  id: string
  email: string | null
  created_at: string
  last_sign_in_at: string | null
  display_name: string | null
  handle: string | null
  designs: number
  total: number
}

/**
 * Accounts, newest first, whose email, name, handle or id matches `query`,
 * one page of LIST_LIMIT at a time. Searched in SQL (`flp_admin_users`), so
 * every account is reachable however many there are.
 */
export async function listUsers({ client, query, page = 1 }: { client: SupabaseClient; query: string; page?: number }) {
  const { data, error } = await client.rpc('flp_admin_users', { p_query: query.trim(), p_limit: LIST_LIMIT, p_offset: (page - 1) * LIST_LIMIT })

  if (error) {
    throw failed('user list', error)
  }

  const rows = data as UserRow[]

  return {
    total: rows[0]?.total ?? 0,
    page,
    pageSize: LIST_LIMIT,
    users: rows.map((row): AdminUser => ({
      id: row.id,
      email: row.email,
      createdAt: row.created_at,
      lastSignInAt: row.last_sign_in_at,
      displayName: row.display_name,
      handle: row.handle,
      designs: row.designs,
    })),
  }
}

export type UserDetail = {
  account: {
    id: string
    email: string | null
    createdAt: string
    lastSignInAt: string | null
    displayName: string | null
    handle: string | null
    termsVersion: string | null
    termsAcceptedAt: string | null
    admin: boolean
  }
  usage: {
    designs: number
    designCap: number
    storageBytes: number
    storageCap: number
    published: number
    votesCast: number
    votesReceived: number
    comments: number
    aiCalls: number
    aiRefused: number
    aiCostMicros: number
  }
  designs: { id: string; title: string; visibility: string; updatedAt: string; slug: string | null; status: string | null; revokedBy: string | null }[]
  reportsFiled: { id: string; slug: string; reason: string; status: string; createdAt: string }[]
  reportsReceived: { id: string; slug: string; reason: string; status: string; createdAt: string; resolvedBy: string | null }[]
  voteFlags: { slug: string; flag: string; detail: string | null; createdAt: string }[]
  adminActions: AdminAction[]
}

/** Everything about one account: usage against its limits, designs, reports, vote flags and admin actions. */
export async function userDetail({ client, id }: { client: SupabaseClient; id: string }): Promise<UserDetail> {
  const { data, error } = await client.rpc('flp_admin_user_detail', { p_user_id: id })

  if (error) {
    throw failed('user detail', error)
  }

  if (!data) {
    throw new PanelError(404, 'not_found', 'No account has that id')
  }

  return data as UserDetail
}

// ---------------------------------------------------------------------------
// Designs and publications
// ---------------------------------------------------------------------------

export type AdminDesign = {
  id: string
  title: string
  description: string
  ownerId: string
  ownerEmail: string | null
  visibility: 'private' | 'published' | 'unlisted'
  versions: number | null
  createdAt: string
  updatedAt: string
  publication: { slug: string; status: 'published' | 'unlisted' | 'revoked'; publishedAt: string | null; held: boolean } | null
}

type DesignRow = {
  id: string
  owner_id: string
  title: string
  description: string
  visibility: 'private' | 'published' | 'unlisted'
  head_seq: number | null
  created_at: string
  updated_at: string
}

type PublicationRow = { slug: string; design_id: string; status: 'published' | 'unlisted' | 'revoked'; published_at: string | null }

/**
 * Designs, last changed first. `query` matches the title or the design id;
 * `published` keeps only live publications.
 */
export async function listDesigns({ client, query, published, page = 1 }: { client: SupabaseClient; query: string; published: boolean; page?: number }) {
  let read = client
    .from('designs')
    .select('id, owner_id, title, description, visibility, head_seq, created_at, updated_at', { count: 'exact' })
    .order('updated_at', { ascending: false })
    .range((page - 1) * LIST_LIMIT, page * LIST_LIMIT - 1)

  const needle = query.trim()

  if (/^[0-9a-f-]{36}$/i.test(needle)) {
    read = read.eq('id', needle)
  } else if (needle) {
    // PostgREST pattern: escape its wildcards so a title search is literal.
    read = read.ilike('title', `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
  }

  if (published) {
    read = read.in('visibility', ['published', 'unlisted'])
  }

  const { data, error, count } = await read

  if (error) {
    throw failed('design list', error)
  }

  const rows = data as DesignRow[]
  const designIds = rows.map((row) => row.id)
  const publications = new Map<string, PublicationRow>()
  const held = new Set<string>()

  if (designIds.length > 0) {
    const pubs = await client.from('publications').select('slug, design_id, status, published_at').in('design_id', designIds)

    if (pubs.error) {
      throw failed('publications', pubs.error)
    }

    for (const row of pubs.data as PublicationRow[]) {
      publications.set(row.design_id, row)
    }

    const slugs = [...publications.values()].map((row) => row.slug)

    if (slugs.length > 0) {
      const holds = await client.from('moderation_holds').select('slug').in('slug', slugs).is('cleared_at', null)

      if (holds.error) {
        throw failed('holds', holds.error)
      }

      for (const row of holds.data as { slug: string }[]) {
        held.add(row.slug)
      }
    }
  }

  const emails = await ownerEmails({ client, ownerIds: [...new Set(rows.map((row) => row.owner_id))] })

  return {
    total: count ?? rows.length,
    page,
    pageSize: LIST_LIMIT,
    designs: rows.map((row): AdminDesign => {
      const publication = publications.get(row.id)
      return {
        id: row.id,
        title: row.title,
        description: row.description,
        ownerId: row.owner_id,
        ownerEmail: emails.get(row.owner_id) ?? null,
        visibility: row.visibility,
        versions: row.head_seq,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        publication: publication
          ? { slug: publication.slug, status: publication.status, publishedAt: publication.published_at, held: held.has(publication.slug) }
          : null,
      }
    }),
  }
}

/** Owners' emails, in one read. */
async function ownerEmails({ client, ownerIds }: { client: SupabaseClient; ownerIds: string[] }) {
  const emails = new Map<string, string | null>()

  if (ownerIds.length === 0) {
    return emails
  }

  const { data, error } = await client.rpc('flp_admin_emails', { p_ids: ownerIds })

  if (error) {
    throw failed('owner emails', error)
  }

  for (const row of data as { id: string; email: string | null }[]) {
    emails.set(row.id, row.email)
  }

  return emails
}

/**
 * Withdraws a design's publication now, as its owner could, and names the
 * operator on the publication. The owner may publish again. Answers the
 * owner and slug, for the admin log.
 */
export async function unpublishDesign({ client, designId, operator }: { client: SupabaseClient; designId: string; operator: string }) {
  const { data, error } = await client
    .from('designs')
    .select('owner_id, visibility')
    .eq('id', designId)
    .maybeSingle<{ owner_id: string; visibility: string }>()

  if (error) {
    throw failed('design read', error)
  }

  if (!data) {
    throw new PanelError(404, 'not_found', 'No design has that id')
  }

  if (data.visibility === 'private') {
    throw new PanelError(409, 'not_published', 'That design is not published')
  }

  const revoked = await client.rpc('flp_revoke_publication_operator', { p_design_id: designId, p_operator: operator })

  if (revoked.error) {
    if (revoked.error.code === 'FL409') throw new PanelError(409, 'not_published', 'That design is not published')
    if (revoked.error.code === 'FL404') throw new PanelError(404, 'not_found', 'No design has that id')
    throw failed('unpublish', revoked.error)
  }

  return { ownerId: data.owner_id }
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export type AdminReport = OpenReport & { title: string | null; publication: 'published' | 'unlisted' | 'revoked' | null }

/** The open reports queue, oldest first, with each design's title and state. */
export async function listReports({ client }: { client: SupabaseClient }): Promise<AdminReport[]> {
  const reports = await openReports({ admin: client })
  const slugs = [...new Set(reports.map((report) => report.slug))]
  const info = new Map<string, { title: string | null; status: 'published' | 'unlisted' | 'revoked' }>()

  if (slugs.length > 0) {
    const { data, error } = await client.from('publications').select('slug, title, status').in('slug', slugs)

    if (error) {
      throw failed('report designs', error)
    }

    for (const row of data as { slug: string; title: string | null; status: 'published' | 'unlisted' | 'revoked' }[]) {
      info.set(row.slug, row)
    }
  }

  return reports.map((report) => ({
    ...report,
    title: info.get(report.slug)?.title ?? null,
    publication: info.get(report.slug)?.status ?? null,
  }))
}

export type ReportAction = 'dismiss' | 'action' | 'hide'

/**
 * Closes one report. `dismiss`: nothing wrong. `action`: handled some other
 * way (the owner was told). `hide`: hides the reported comment, or takes the
 * reported design down and holds its link, then closes the report as actioned.
 */
export async function actOnReport({
  client,
  id,
  action,
  operator,
}: {
  client: SupabaseClient
  id: string
  action: ReportAction
  operator: string
}) {
  try {
    const { data, error } = await client.from('publication_reports').select('slug, comment_id, reason, status').eq('id', id).maybeSingle<{
      slug: string
      comment_id: string | null
      reason: string
      status: string
    }>()

    if (error) {
      throw failed('report read', error)
    }

    if (!data || data.status !== 'open') {
      throw new PanelError(404, 'not_found', 'No open report has that id')
    }

    if (action === 'hide') {
      if (data.comment_id) {
        await hideCommentAsOperator({ admin: client, commentId: data.comment_id, hiddenBy: operator })
      } else {
        await takeDownPublication({ admin: client, slug: data.slug, reason: `Report: ${data.reason}`, heldBy: operator })
      }
    }

    await resolveReport({ admin: client, id, status: action === 'dismiss' ? 'dismissed' : 'actioned', resolvedBy: operator })
    return { slug: data.slug, commentId: data.comment_id, reason: data.reason, ownerId: await publicationOwner({ client, slug: data.slug }) }
  } catch (failure) {
    if (failure instanceof ModerationError) {
      throw failure.code === 'not_found' ? new PanelError(404, 'not_found', failure.message) : new PanelError(422, failure.code, failure.message)
    }

    throw failure
  }
}

/** The owner of a publication, or null. */
async function publicationOwner({ client, slug }: { client: SupabaseClient; slug: string }) {
  const { data, error } = await client.from('publications').select('owner_id').eq('slug', slug).maybeSingle<{ owner_id: string }>()

  if (error) {
    throw failed('publication owner', error)
  }

  return data?.owner_id ?? null
}

// ---------------------------------------------------------------------------
// Holds and vote signs
// ---------------------------------------------------------------------------

export type AdminHold = ModerationHold & { title: string | null; ownerId: string | null; ownerEmail: string | null }

/** Takedowns still in force, newest first, with each design's title and owner. */
export async function listHolds({ client }: { client: SupabaseClient }): Promise<AdminHold[]> {
  const holds = await activeHolds({ admin: client })
  const info = await publicationInfo({ client, slugs: holds.map((hold) => hold.slug) })
  const emails = await ownerEmails({ client, ownerIds: [...new Set([...info.values()].map((row) => row.owner_id))] })

  return holds.map((hold) => {
    const row = info.get(hold.slug)
    return { ...hold, title: row?.title ?? null, ownerId: row?.owner_id ?? null, ownerEmail: row ? (emails.get(row.owner_id) ?? null) : null }
  })
}

/** Lifts a hold: the owner may publish again; nothing is republished. */
export async function clearHold({ client, slug, operator }: { client: SupabaseClient; slug: string; operator: string }) {
  try {
    await clearModerationHold({ admin: client, slug, clearedBy: operator })
  } catch (failure) {
    if (failure instanceof ModerationError) {
      throw failure.code === 'no_hold' || failure.code === 'not_found' ? new PanelError(404, 'not_found', failure.message) : new PanelError(422, failure.code, failure.message)
    }

    throw failure
  }

  return { ownerId: await publicationOwner({ client, slug }) }
}

export type AdminVoteFlag = VoteAuditRow & { voterEmail: string | null; title: string | null }

/** Recent vote-integrity signs, newest first, with the voter's email and the design's title. */
export async function listVoteFlags({ client }: { client: SupabaseClient }): Promise<AdminVoteFlag[]> {
  const rows = await listVoteAudit({ admin: client, limit: 100 })
  const info = await publicationInfo({ client, slugs: rows.map((row) => row.slug) })
  const emails = await ownerEmails({ client, ownerIds: [...new Set(rows.map((row) => row.voterId))] })

  return rows.map((row) => ({ ...row, voterEmail: emails.get(row.voterId) ?? null, title: info.get(row.slug)?.title ?? null }))
}

async function publicationInfo({ client, slugs }: { client: SupabaseClient; slugs: string[] }) {
  const info = new Map<string, { slug: string; title: string | null; owner_id: string }>()
  const unique = [...new Set(slugs)]

  if (unique.length === 0) {
    return info
  }

  const { data, error } = await client.from('publications').select('slug, title, owner_id').in('slug', unique)

  if (error) {
    throw failed('publications', error)
  }

  for (const row of data as { slug: string; title: string | null; owner_id: string }[]) {
    info.set(row.slug, row)
  }

  return info
}

// ---------------------------------------------------------------------------
// The admin log
// ---------------------------------------------------------------------------

export type AdminActionName =
  | 'unpublish'
  | 'report_dismiss'
  | 'report_action'
  | 'report_hide'
  | 'hold_clear'
  | 'export'
  | 'hold'
  | 'comment_hide'
  | 'comment_unhide'

export type AdminAction = {
  id: number
  adminEmail: string | null
  action: AdminActionName
  targetType: 'design' | 'report' | 'publication' | 'export' | 'comment'
  targetId: string | null
  detail: Record<string, unknown>
  createdAt: string
}

/** Writes one row to `admin_actions`. Throws if it can't: callers decide what a missing record means. */
export async function recordAction({
  client,
  admin,
  action,
  targetType,
  targetId,
  detail = {},
}: {
  client: SupabaseClient
  admin: { id: string; email: string | null }
  action: AdminActionName
  targetType: AdminAction['targetType']
  targetId: string | null
  detail?: Record<string, unknown>
}) {
  const { error } = await client.from('admin_actions').insert({
    admin_id: admin.id,
    admin_email: admin.email,
    action,
    target_type: targetType,
    target_id: targetId,
    detail,
  })

  if (error) {
    throw failed('admin log', error)
  }
}

/** The admin log, newest first, one page at a time. */
export async function listActions({ client, page = 1 }: { client: SupabaseClient; page?: number }) {
  const { data, error, count } = await client
    .from('admin_actions')
    .select('id, admin_email, action, target_type, target_id, detail, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * LIST_LIMIT, page * LIST_LIMIT - 1)

  if (error) {
    throw failed('admin log', error)
  }

  type Row = { id: number; admin_email: string | null; action: AdminActionName; target_type: AdminAction['targetType']; target_id: string | null; detail: Record<string, unknown>; created_at: string }

  return {
    total: count ?? 0,
    page,
    pageSize: LIST_LIMIT,
    actions: (data as Row[]).map((row): AdminAction => ({
      id: row.id,
      adminEmail: row.admin_email,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      detail: row.detail,
      createdAt: row.created_at,
    })),
  }
}

// ---------------------------------------------------------------------------
// AI spend
// ---------------------------------------------------------------------------

export type AiUsage = {
  totals: { calls: number; costMicros: number; inputTokens: number; outputTokens: number; answered: number; refused: number; failed: number; accounts: number }
  days: { day: string; calls: number; costMicros: number }[]
  models: { model: string; calls: number; inputTokens: number; outputTokens: number; costMicros: number }[]
  top: { accountId: string | null; email: string | null; calls: number; refused: number; costMicros: number }[]
  /** This calendar month's spend (UTC), whatever the range. */
  monthMicros: number
  /** FLP_AI_MONTHLY_BUDGET_USD as set on the admin server, in millionths of a dollar; null when not set. */
  budgetMicros: number | null
}

/** AI assist calls and their cost over a range of UTC days (`flp_admin_ai_usage`). */
export async function aiUsage({
  client,
  args,
  budgetUsd,
}: {
  client: SupabaseClient
  args: { p_from: string | null; p_to: string | null }
  budgetUsd: number | null
}): Promise<AiUsage> {
  const { data, error } = await client.rpc('flp_admin_ai_usage', args)

  if (error) {
    throw failed('AI usage', error)
  }

  return { ...(data as Omit<AiUsage, 'budgetMicros'>), budgetMicros: budgetUsd === null ? null : Math.round(budgetUsd * 1_000_000) }
}

// ---------------------------------------------------------------------------
// Abuse and limits
// ---------------------------------------------------------------------------

export type RefusalKind = 'rate_limited' | 'limiter_down' | 'quota' | 'ai_budget' | 'ai_paused' | 'ai_check_down'

export type LimitsPanel = {
  total: number
  byDay: { day: string; kind: RefusalKind; count: number }[]
  byBucket: { kind: RefusalKind; bucket: string; count: number; subjects: number }[]
  topAccounts: { accountId: string; email: string | null; count: number; buckets: string[] }[]
  /** Hashed signed-out callers, shortened: enough to tell them apart, never an address. */
  topAddresses: { subject: string; count: number; buckets: string[] }[]
  atQuota: { accountId: string; email: string | null; designs: number; storageBytes: number }[]
  deletions: {
    accounts: number
    designs: number
    recent: { kind: 'account' | 'design'; by: 'self' | 'operator'; detail: Record<string, unknown>; createdAt: string; ownerId: string | null }[]
  }
}

/** What the site turned away and what was deleted, over UTC days (`flp_admin_refusals`). */
export async function limitsPanel({ client, args }: { client: SupabaseClient; args: { p_from: string | null; p_to: string | null } }): Promise<LimitsPanel> {
  const { data, error } = await client.rpc('flp_admin_refusals', args)

  if (error) {
    throw failed('refusals', error)
  }

  return data as LimitsPanel
}

// ---------------------------------------------------------------------------
// Trends
// ---------------------------------------------------------------------------

export const TREND_DAYS = 30

export type TrendDay = {
  day: string
  signups: number
  designs_created: number
  saves: number
  publishes: number
  votes: number
  comments: number
  matchup_picks: number
  uploads: number
  upload_bytes: number
  ai_calls: number
  ai_cost_micros: number
  refusals: number
  deletions: number
}

/** The last 30 UTC days, today included, one row a day (`flp_admin_daily`). */
export async function trends({ client, now = new Date() }: { client: SupabaseClient; now?: Date }) {
  const to = now.toISOString().slice(0, 10)
  const from = new Date(now.getTime() - (TREND_DAYS - 1) * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await client.rpc('flp_admin_daily', { p_from: from, p_to: to })

  if (error) {
    throw failed('trends', error)
  }

  return { from, to, days: (data as TrendDay[]).map((row) => ({ ...row, upload_bytes: Number(row.upload_bytes), ai_cost_micros: Number(row.ai_cost_micros) })) }
}

// ---------------------------------------------------------------------------
// Health and flags
// ---------------------------------------------------------------------------

export type SiteHealth = {
  ok: boolean
  version?: string
  commit?: string
  environment?: string
  supabase?: string
  errorTracking?: string
  flags?: Record<string, boolean>
}

export type HostedSummary = {
  file: string
  verdict: string
  target: string | null
  app: string | null
  run: string | null
  result: string | null
  checks: { id: string; result: string }[]
} | null

export type HealthPanel = {
  siteUrl: string | null
  site: { reached: true; status: number; body: SiteHealth } | { reached: false; message: string }
  hosted: HostedSummary
}

/** The site's own `/api/health`, read from the server; null `siteUrl` when not set. */
export async function readSiteHealth({ siteUrl, fetchImpl = fetch }: { siteUrl: string | null; fetchImpl?: typeof fetch }): Promise<HealthPanel['site']> {
  if (!siteUrl) {
    return { reached: false, message: 'FLV_SITE_URL is not set on the admin server' }
  }

  try {
    const response = await fetchImpl(`${siteUrl.replace(/\/+$/, '')}/api/health`, { signal: AbortSignal.timeout(SITE_TIMEOUT_MS) })
    const body = (await response.json()) as SiteHealth
    return { reached: true, status: response.status, body }
  } catch {
    return { reached: false, message: 'The site’s health route didn’t answer' }
  }
}

export async function healthPanel({ siteUrl, fetchImpl }: { siteUrl: string | null; fetchImpl?: typeof fetch }): Promise<HealthPanel> {
  return { siteUrl, site: await readSiteHealth({ siteUrl, fetchImpl }), hosted: hostedSummary as HostedSummary }
}

/**
 * The flags the admin shows, read-only: every flag the site's health route
 * reports. A site too old to report them shows these two as unknown.
 */
export const FLAG_NAMES = ['VITE_AI_ASSIST', 'FLP_AI_ASSIST'] as const

export type FlagsPanel = {
  source: string | null
  flags: { name: string; on: boolean | null; side: 'server' | 'browser' }[]
  message: string | null
}

export async function flagsPanel({ siteUrl, fetchImpl }: { siteUrl: string | null; fetchImpl?: typeof fetch }): Promise<FlagsPanel> {
  const site = await readSiteHealth({ siteUrl, fetchImpl })
  const reported = site.reached ? site.body.flags : undefined
  const names = reported ? Object.keys(reported).filter((name) => /^[A-Z0-9_]{1,60}$/.test(name)) : [...FLAG_NAMES]

  return {
    source: siteUrl,
    flags: names
      .map((name) => ({
        name,
        on: typeof reported?.[name] === 'boolean' ? reported[name] : null,
        side: name.startsWith('VITE_') ? ('browser' as const) : ('server' as const),
      }))
      .sort((a, b) => a.side.localeCompare(b.side) || a.name.localeCompare(b.name)),
    message: !site.reached ? site.message : reported ? null : 'The site’s health route doesn’t report flags yet (deploy the site first)',
  }
}
