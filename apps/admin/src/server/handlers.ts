import { type Caller, type ServiceEnv, isAdmin, serviceClient, serviceEnv, userFromRequest } from '@flv/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'

import {
  PanelError,
  type ReportAction,
  actOnReport,
  aiUsage,
  clearHold,
  flagsPanel,
  healthPanel,
  limitsPanel,
  listActions,
  listDesigns,
  listHolds,
  listReports,
  listUsers,
  listVoteFlags,
  parsePage,
  recordAction,
  trends,
  unpublishDesign,
  userDetail,
} from './panels.ts'
import {
  designDetail,
  feed,
  hideComment,
  holdDesign,
  listComments,
  listMatchups,
  parseBefore,
  parseCommentState,
  parseKinds,
  parseQuery,
  search as searchEverything,
  storagePanel,
  unhideComment,
  userActivity,
} from './explore.ts'
import { type SignalsConfig, signalsConfig, signalsPanel } from './signals.ts'
import { csvFilename, parseRange, parseSection, parseTopic, rangeArgs, readSection, sectionTable, toCsv } from './validation.ts'

/**
 * The admin app's server side. Every route needs a signed-in account that is
 * in `public.admins`; anything else gets 401 or 403 and no data. All reads
 * use the service role, so this file is the only gate: keep every route
 * behind `requireAdmin`.
 */

/** Each count is null when it couldn't be read: one failing count doesn't blank the others. */
export type Overview = {
  users: number | null
  designs: number | null
  publications: number | null
  openReports: number | null
}

/** Admin server settings beyond Supabase: where the site and PostHog are. */
export type AdminConfig = {
  /** The public site's origin, for its health route and links to share pages. */
  siteUrl: string | null
  /** A PostHog dashboard to link to. */
  posthogUrl: string | null
  /** The site's FLP_AI_MONTHLY_BUDGET_USD, set on the admin too, to show spend against it. */
  aiBudgetUsd: number | null
  /** Sentry, PostHog, KV and GitHub, each optional (`signals.ts`). */
  signals: SignalsConfig
}

export function adminConfig(source: Record<string, string | undefined> = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}): AdminConfig {
  const url = (value: string | undefined) => (value && /^https?:\/\//.test(value) ? value.replace(/\/+$/, '') : null)
  const budget = Number(source.FLP_AI_MONTHLY_BUDGET_USD)
  return {
    siteUrl: url(source.FLV_SITE_URL),
    posthogUrl: url(source.FLV_POSTHOG_URL),
    aiBudgetUsd: source.FLP_AI_MONTHLY_BUDGET_USD && Number.isFinite(budget) && budget >= 0 ? budget : null,
    signals: signalsConfig(source),
  }
}

type Deps = {
  env?: ServiceEnv | null
  /** Tests pass a stub; otherwise a service-role client for `env`. */
  client?: SupabaseClient
  config?: AdminConfig
  /** Tests stub the site's health route here. */
  fetchImpl?: typeof fetch
}

/** Every route, and the methods it answers. Anything else is 404 or 405. */
export const ROUTES: Record<string, readonly string[]> = {
  '/api/me': ['GET'],
  '/api/overview': ['GET'],
  '/api/users': ['GET'],
  '/api/designs': ['GET', 'POST'],
  '/api/reports': ['GET', 'POST'],
  '/api/health': ['GET'],
  '/api/flags': ['GET'],
  '/api/validation': ['GET'],
  '/api/user': ['GET'],
  '/api/ai': ['GET'],
  '/api/holds': ['GET', 'POST'],
  '/api/votes': ['GET'],
  '/api/audit': ['GET'],
  '/api/limits': ['GET'],
  '/api/trends': ['GET'],
  '/api/signals': ['GET'],
  '/api/search': ['GET'],
  '/api/design': ['GET'],
  '/api/comments': ['GET', 'POST'],
  '/api/feed': ['GET'],
  '/api/matchups': ['GET'],
  '/api/storage': ['GET'],
  '/api/user-activity': ['GET'],
}

const MAX_BODY_BYTES = 4096
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const REPORT_ACTIONS: readonly ReportAction[] = ['dismiss', 'action', 'hide']
const SLUG = /^[a-z0-9-]{1,80}$/
const COMMENT_ACTIONS = ['hide', 'unhide'] as const
/** A takedown's reason, as the moderation records keep it. */
const MAX_REASON = 500

function json(status: number, body: unknown) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

const error = (status: number, code: string, message: string) => json(status, { error: { code, message } })

/** The admin behind a request, or the response that refuses it. */
async function requireAdmin({
  request,
  client,
}: {
  request: Request
  client: SupabaseClient
}): Promise<{ refused: Response } | { caller: Caller }> {
  const caller = await userFromRequest({ client, request })

  if (!caller) {
    return { refused: error(401, 'unauthorized', 'Sign in first') }
  }

  let allowed: boolean

  try {
    allowed = await isAdmin({ client, userId: caller.id })
  } catch (failure) {
    console.error('admin check failed', { message: failure instanceof Error ? failure.message : 'unknown' })
    return { refused: error(503, 'unavailable', 'The admin check isn’t working right now. Try again later.') }
  }

  return allowed ? { caller } : { refused: error(403, 'forbidden', 'This account is not an admin') }
}

async function count({ client, table, filter }: { client: SupabaseClient; table: string; filter?: [string, string] }) {
  let query = client.from(table).select('*', { count: 'exact', head: true })

  if (filter) {
    query = query.eq(filter[0], filter[1])
  }

  const { count: total, error: failed } = await query

  if (failed) {
    throw new Error(`${table} count failed: ${failed.code ?? 'unknown'}`)
  }

  return total ?? 0
}

async function overview(client: SupabaseClient): Promise<Overview> {
  const settled = await Promise.allSettled([
    client.auth.admin.listUsers({ page: 1, perPage: 1 }).then(({ data, error: failed }) => {
      if (failed) {
        throw new Error(`user count failed: ${failed.message}`)
      }

      return (data as { total?: number }).total ?? data.users.length
    }),
    count({ client, table: 'designs' }),
    count({ client, table: 'publications', filter: ['status', 'published'] }),
    count({ client, table: 'publication_reports', filter: ['status', 'open'] }),
  ])

  const [users, designs, publications, openReports] = settled.map((result) => {
    if (result.status === 'fulfilled') return result.value
    console.error('overview count failed', { message: result.reason instanceof Error ? result.reason.message : 'unknown' })
    return null
  })

  return { users: users ?? null, designs: designs ?? null, publications: publications ?? null, openReports: openReports ?? null }
}

/** An account or design id from the query string, or a 400. */
function requireUuid(search: URLSearchParams, name: string, what: string) {
  const value = search.get(name) ?? ''

  if (!UUID.test(value)) {
    throw new PanelError(400, 'invalid', `Send ?${name}=<${what}>`)
  }

  return value
}

/** A small JSON object body, or null. */
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text()

  if (text.length > MAX_BODY_BYTES) {
    return null
  }

  try {
    const value = JSON.parse(text) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Who did it, as the moderation records name an operator (at most 80 characters). */
function operatorName(caller: Caller) {
  return `admin: ${caller.email ?? caller.id}`.slice(0, 80)
}

/**
 * Records a write that has already happened. The action stands either way,
 * so a failed record is logged loudly rather than turned into an error.
 */
async function logDone(client: SupabaseClient, caller: Caller, entry: Omit<Parameters<typeof recordAction>[0], 'client' | 'admin'>) {
  try {
    await recordAction({ client, admin: { id: caller.id, email: caller.email ?? null }, ...entry })
  } catch (failure) {
    console.error('admin log write failed', { action: entry.action, message: failure instanceof Error ? failure.message : 'unknown' })
  }
}

async function route({
  pathname,
  request,
  caller,
  client,
  config,
  fetchImpl,
}: {
  pathname: string
  request: Request
  caller: Caller
  client: SupabaseClient
  config: AdminConfig
  fetchImpl?: typeof fetch
}): Promise<Response> {
  const search = new URL(request.url).searchParams

  if (pathname === '/api/me') {
    return json(200, { email: caller.email, siteUrl: config.siteUrl, posthogUrl: config.posthogUrl })
  }

  if (pathname === '/api/overview') {
    return json(200, await overview(client))
  }

  if (pathname === '/api/users') {
    return json(200, await listUsers({ client, query: parseQuery(search.get('q')), page: parsePage(search.get('page')) }))
  }

  if (pathname === '/api/user') {
    return json(200, await userDetail({ client, id: requireUuid(search, 'id', 'account id') }))
  }

  if (pathname === '/api/user-activity') {
    return json(200, await userActivity({ client, id: requireUuid(search, 'id', 'account id') }))
  }

  if (pathname === '/api/search') {
    return json(200, await searchEverything({ client, query: parseQuery(search.get('q'), { required: true }) }))
  }

  if (pathname === '/api/design') {
    const slug = search.get('slug')

    if (slug !== null) {
      if (!SLUG.test(slug)) {
        return error(400, 'invalid', 'Send ?id=<design id> or ?slug=<link>')
      }

      return json(200, await designDetail({ client, slug }))
    }

    return json(200, await designDetail({ client, id: requireUuid(search, 'id', 'design id') }))
  }

  if (pathname === '/api/comments' && request.method === 'GET') {
    return json(
      200,
      await listComments({ client, state: parseCommentState(search.get('state')), query: parseQuery(search.get('q')), page: parsePage(search.get('page')) }),
    )
  }

  if (pathname === '/api/feed') {
    return json(200, await feed({ client, before: parseBefore(search.get('before')), kinds: parseKinds(search.get('kinds')) }))
  }

  if (pathname === '/api/matchups') {
    return json(200, await listMatchups({ client, page: parsePage(search.get('page')) }))
  }

  if (pathname === '/api/storage') {
    return json(200, await storagePanel({ client }))
  }

  if (pathname === '/api/ai') {
    const range = parseRange(search)
    return json(200, { range, ...(await aiUsage({ client, args: rangeArgs(range), budgetUsd: config.aiBudgetUsd })) })
  }

  if (pathname === '/api/limits') {
    const range = parseRange(search)
    return json(200, { range, ...(await limitsPanel({ client, args: rangeArgs(range) })) })
  }

  if (pathname === '/api/trends') {
    return json(200, await trends({ client }))
  }

  if (pathname === '/api/signals') {
    return json(200, await signalsPanel({ config: config.signals, client, fetchImpl }))
  }

  if (pathname === '/api/votes') {
    return json(200, { flags: await listVoteFlags({ client }) })
  }

  if (pathname === '/api/audit') {
    return json(200, await listActions({ client, page: parsePage(search.get('page')) }))
  }

  if (pathname === '/api/holds' && request.method === 'GET') {
    return json(200, { holds: await listHolds({ client }) })
  }

  if (pathname === '/api/health') {
    return json(200, await healthPanel({ siteUrl: config.siteUrl, fetchImpl }))
  }

  if (pathname === '/api/flags') {
    return json(200, await flagsPanel({ siteUrl: config.siteUrl, fetchImpl }))
  }

  if (pathname === '/api/validation') {
    const section = parseSection(search.get('section'))
    const range = parseRange(search)
    const topic = section === 'feedback' ? parseTopic(search) : null
    const body = await readSection({ client, section, range, topic })

    if (search.get('format') === 'csv') {
      // Exports can carry emails: no record, no file.
      await recordAction({
        client,
        admin: { id: caller.id, email: caller.email ?? null },
        action: 'export',
        targetType: 'export',
        targetId: section,
        detail: { section, from: range.from, to: range.to },
      })

      return new Response(toCsv(sectionTable(section, body)), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${csvFilename({ section, range })}"`,
          'Cache-Control': 'no-store',
        },
      })
    }

    return json(200, { range, ...body })
  }

  if (pathname === '/api/designs' && request.method === 'GET') {
    return json(200, await listDesigns({ client, query: parseQuery(search.get('q')), published: search.get('published') === '1', page: parsePage(search.get('page')) }))
  }

  if (pathname === '/api/reports' && request.method === 'GET') {
    return json(200, { reports: await listReports({ client }) })
  }

  const body = await readBody(request)

  if (pathname === '/api/designs') {
    if ((body?.action !== 'unpublish' && body?.action !== 'hold') || typeof body.designId !== 'string' || !UUID.test(body.designId)) {
      return error(400, 'invalid', 'Send { action: "unpublish" | "hold", designId }')
    }

    if (body.action === 'hold') {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : ''

      if (!reason || reason.length > MAX_REASON) {
        return error(400, 'invalid', `Say why, in 1 to ${MAX_REASON} characters`)
      }

      const { slug, ownerId } = await holdDesign({ client, designId: body.designId, reason, operator: operatorName(caller) })
      await logDone(client, caller, { action: 'hold', targetType: 'design', targetId: body.designId, detail: { ownerId, slug, reason } })
      return json(200, { ok: true })
    }

    const { ownerId } = await unpublishDesign({ client, designId: body.designId, operator: operatorName(caller) })
    await logDone(client, caller, { action: 'unpublish', targetType: 'design', targetId: body.designId, detail: { ownerId } })
    return json(200, { ok: true })
  }

  if (pathname === '/api/comments') {
    const action = body?.action as (typeof COMMENT_ACTIONS)[number]

    if (!body || typeof body.id !== 'string' || !UUID.test(body.id) || !COMMENT_ACTIONS.includes(action)) {
      return error(400, 'invalid', 'Send { id, action: "hide" | "unhide" }')
    }

    const info = action === 'hide' ? await hideComment({ client, id: body.id, operator: operatorName(caller) }) : await unhideComment({ client, id: body.id })
    await logDone(client, caller, { action: action === 'hide' ? 'comment_hide' : 'comment_unhide', targetType: 'comment', targetId: body.id, detail: info })
    return json(200, { ok: true })
  }

  if (pathname === '/api/holds') {
    if (body?.action !== 'clear' || typeof body.slug !== 'string' || !SLUG.test(body.slug)) {
      return error(400, 'invalid', 'Send { action: "clear", slug }')
    }

    const { ownerId } = await clearHold({ client, slug: body.slug, operator: operatorName(caller) })
    await logDone(client, caller, { action: 'hold_clear', targetType: 'publication', targetId: body.slug, detail: { ownerId } })
    return json(200, { ok: true })
  }

  const action = body?.action as ReportAction

  if (!body || typeof body.id !== 'string' || !UUID.test(body.id) || !REPORT_ACTIONS.includes(action)) {
    return error(400, 'invalid', 'Send { id, action: "dismiss" | "action" | "hide" }')
  }

  const report = await actOnReport({ client, id: body.id, action, operator: operatorName(caller) })
  await logDone(client, caller, { action: `report_${action}` as const, targetType: 'report', targetId: body.id, detail: report })
  return json(200, { ok: true })
}

export async function handleAdminRequest({ request, env = serviceEnv(), client, config = adminConfig(), fetchImpl }: { request: Request } & Deps) {
  const { pathname } = new URL(request.url)
  const methods = ROUTES[pathname]

  if (!methods) {
    return error(404, 'not_found', 'Not found')
  }

  if (!methods.includes(request.method)) {
    return error(405, 'method_not_allowed', 'Method not allowed')
  }

  // Writes carry the bearer token, so this is defence in depth against CSRF.
  const origin = request.headers.get('origin')

  if (request.method !== 'GET' && origin !== null && origin !== new URL(request.url).origin) {
    return error(403, 'cross_origin', 'Cross-origin requests are not allowed')
  }

  if (!env && !client) {
    return error(503, 'unconfigured', 'The admin server has no Supabase settings')
  }

  const service = client ?? serviceClient(env as ServiceEnv)
  const gate = await requireAdmin({ request, client: service })

  if ('refused' in gate) {
    return gate.refused
  }

  try {
    return await route({ pathname, request, caller: gate.caller, client: service, config, fetchImpl })
  } catch (failure) {
    if (failure instanceof PanelError) {
      return error(failure.status, failure.code, failure.message)
    }

    console.error('admin route failed', { pathname, message: failure instanceof Error ? failure.message : 'unknown' })
    return error(502, 'upstream', 'Couldn’t read that. Try again.')
  }
}
