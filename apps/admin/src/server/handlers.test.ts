import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test } from 'vitest'

import { type AdminConfig, adminConfig, handleAdminRequest } from './handlers.ts'

type Rows = {
  admins: string[]
  counts: Record<string, number>
  users: number
  failAdminCheck?: boolean
  /** Inserts fail, as if the admin log were unreachable. */
  failWrites?: boolean
  tables?: Record<string, unknown[]>
  /** What each rpc answers; anything not listed gets the moderation stand-in. */
  rpcs?: Record<string, unknown[]>
}

type Call = { kind: 'rpc'; fn: string; args: Record<string, unknown> } | { kind: 'read'; table: string } | { kind: 'write'; table: string; row: Record<string, unknown> }

/**
 * A stand-in for the service client: tokens are user ids, `none` is invalid.
 * Table reads answer `rows.tables[table]` whatever the filters; every read
 * and rpc is recorded in `calls`, so a test can prove nothing was touched.
 */
function stub(rows: Rows, calls: Call[] = []) {
  const authUsers = [
    { id: 'u1', email: 'ann@example.com', created_at: '2026-11-01T00:00:00Z', last_sign_in_at: null },
    { id: 'u2', email: 'bob@example.com', created_at: '2026-11-20T00:00:00Z', last_sign_in_at: '2026-11-21T00:00:00Z' },
  ]

  return {
    auth: {
      getUser: async (token: string) =>
        token === 'none' ? { data: { user: null }, error: { message: 'bad' } } : { data: { user: { id: token, email: `${token}@example.com` } }, error: null },
      admin: {
        listUsers: async () => {
          calls.push({ kind: 'read', table: 'auth.users' })
          return { data: { users: authUsers, total: rows.users }, error: null }
        },
        getUserById: async (id: string) => ({ data: { user: authUsers.find((user) => user.id === id) ?? null }, error: null }),
      },
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ kind: 'rpc', fn, args })
      const result = { data: rows.rpcs && fn in rows.rpcs ? rows.rpcs[fn] : { slug: 'a'.repeat(16), reason: 'r', held_by: 'x', held_at: 'now', cleared_by: null, cleared_at: null }, error: null }
      return { single: async () => result, then: (resolve: (value: typeof result) => unknown) => resolve(result) }
    },
    from: (table: string) => {
      if (table === 'admins') {
        return {
          select: () => ({
            eq: (_column: string, id: string) => ({
              maybeSingle: async () =>
                rows.failAdminCheck ? { data: null, error: { code: '500' } } : { data: rows.admins.includes(id) ? { user_id: id } : null, error: null },
            }),
          }),
        }
      }

      calls.push({ kind: 'read', table })
      const data = rows.tables?.[table] ?? []
      const result = { data, count: rows.counts[table] ?? data.length, error: null }
      const query: Record<string, unknown> = {
        then: (resolve: (value: typeof result) => unknown) => resolve(result),
        maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
      }

      for (const method of ['select', 'eq', 'in', 'is', 'ilike', 'order', 'limit', 'range']) {
        query[method] = () => query
      }

      query.insert = (row: Record<string, unknown>) => {
        calls.push({ kind: 'write', table, row })
        const written = { data: null, error: rows.failWrites ? { code: '500' } : null }
        return { then: (resolve: (value: typeof written) => unknown) => resolve(written) }
      }

      return query
    },
  } as unknown as SupabaseClient
}

const DESIGN = '11111111-1111-4111-8111-111111111111'
const REPORT = '22222222-2222-4222-8222-222222222222'

const rows: Rows = { admins: ['boss'], counts: { designs: 12, publications: 5, publication_reports: 2 }, users: 40 }
const config: AdminConfig = {
  siteUrl: 'https://site.example',
  posthogUrl: 'https://posthog.example/dashboard/1',
  aiBudgetUsd: 50,
  signals: { sentry: null, posthog: null, kv: null, github: null },
}
const SLUG = 'a'.repeat(16)
const OPEN_REPORT = { publication_reports: [{ slug: SLUG, comment_id: null, reason: 'spam', status: 'open' }], publications: [{ owner_id: 'u1' }] }
const writes = (calls: Call[]) => calls.filter((entry) => entry.kind === 'write')

function siteHealth(body: unknown, status = 200): typeof fetch {
  return (async () => Response.json(body, { status })) as unknown as typeof fetch
}

function call(
  path: string,
  token?: string,
  { method = 'GET', data = rows, body, calls, fetchImpl, origin }: { method?: string; data?: Rows; body?: unknown; calls?: Call[]; fetchImpl?: typeof fetch; origin?: string } = {},
) {
  const headers: Record<string, string> = {}

  if (token) headers.Authorization = `Bearer ${token}`
  if (origin) headers.Origin = origin

  return handleAdminRequest({
    client: stub(data, calls),
    config,
    fetchImpl: fetchImpl ?? siteHealth({ ok: true, flags: { VITE_AI_ASSIST: true, FLP_AI_ASSIST: false } }),
    request: new Request(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
  })
}

/** Every route the admin answers, each method it takes, with a valid body. */
const EVERY_ROUTE: { path: string; method: string; body?: unknown }[] = [
  { path: '/api/me', method: 'GET' },
  { path: '/api/overview', method: 'GET' },
  { path: '/api/users', method: 'GET' },
  { path: '/api/users?q=ann', method: 'GET' },
  { path: '/api/designs', method: 'GET' },
  { path: '/api/designs', method: 'POST', body: { action: 'unpublish', designId: DESIGN } },
  { path: '/api/reports', method: 'GET' },
  { path: '/api/reports', method: 'POST', body: { id: REPORT, action: 'dismiss' } },
  { path: '/api/reports', method: 'POST', body: { id: REPORT, action: 'hide' } },
  { path: '/api/health', method: 'GET' },
  { path: '/api/flags', method: 'GET' },
  { path: '/api/validation?section=funnel', method: 'GET' },
  { path: '/api/validation?section=feedback&from=2026-11-01&to=2026-12-06&format=csv', method: 'GET' },
  { path: '/api/users?q=ann&page=2', method: 'GET' },
  { path: `/api/user?id=${DESIGN}`, method: 'GET' },
  { path: '/api/ai?from=2026-11-01', method: 'GET' },
  { path: '/api/holds', method: 'GET' },
  { path: '/api/holds', method: 'POST', body: { action: 'clear', slug: SLUG } },
  { path: '/api/votes', method: 'GET' },
  { path: '/api/audit', method: 'GET' },
  { path: '/api/limits?from=2026-12-01', method: 'GET' },
  { path: '/api/trends', method: 'GET' },
  { path: '/api/signals', method: 'GET' },
]

describe('the admin API gate', () => {
  test('refuses anyone not signed in', async () => {
    expect((await call('/api/me')).status).toBe(401)
    expect((await call('/api/overview', 'none')).status).toBe(401)
  })

  test.each(EVERY_ROUTE)('$method $path: a signed-in non-admin gets 403, no data, and nothing is read or changed', async ({ path, method, body }) => {
    const calls: Call[] = []
    const response = await call(path, 'someone', { method, body, calls })

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: { code: 'forbidden', message: 'This account is not an admin' } })
    expect(calls).toEqual([])
  })

  test.each(EVERY_ROUTE)('$method $path: signed out gets 401', async ({ path, method, body }) => {
    expect((await call(path, undefined, { method, body })).status).toBe(401)
  })

  test('refuses when the admin check itself fails', async () => {
    expect((await call('/api/overview', 'boss', { data: { ...rows, failAdminCheck: true } })).status).toBe(503)
  })

  test('refuses a cross-origin write, even from an admin', async () => {
    const calls: Call[] = []
    const response = await call('/api/designs', 'boss', { method: 'POST', body: { action: 'unpublish', designId: DESIGN }, calls, origin: 'https://evil.example' })
    expect(response.status).toBe(403)
    expect(calls).toEqual([])
  })

  test('unknown routes are 404 and wrong methods 405', async () => {
    expect((await call('/api/overview', 'boss', { method: 'POST' })).status).toBe(405)
    expect((await call('/api/users', 'boss', { method: 'DELETE' })).status).toBe(405)
    expect((await call('/api/nothing', 'boss')).status).toBe(404)
  })
})

describe('the admin panels', () => {
  test('me: the email, the site and the PostHog link', async () => {
    const me = await call('/api/me', 'boss')
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ email: 'boss@example.com', siteUrl: config.siteUrl, posthogUrl: config.posthogUrl })
  })

  test('overview: the counts', async () => {
    const overview = await call('/api/overview', 'boss')
    expect(await overview.json()).toEqual({ users: 40, designs: 12, publications: 5, openReports: 2 })
    expect(overview.headers.get('cache-control')).toBe('no-store')
  })

  test('users: searched and paged in SQL', async () => {
    const calls: Call[] = []
    const userRows = [{ id: 'u1', email: 'ann@example.com', created_at: '2026-11-01T00:00:00Z', last_sign_in_at: null, display_name: 'Ann', handle: 'ann', designs: 2, total: 51 }]
    const body = await (await call('/api/users?q=%20ANN%20&page=2', 'boss', { data: { ...rows, rpcs: { flp_admin_users: userRows } }, calls })).json()
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_admin_users', args: { p_query: 'ANN', p_limit: 50, p_offset: 50 } })
    expect(body).toMatchObject({ total: 51, page: 2, pageSize: 50, users: [{ id: 'u1', email: 'ann@example.com', displayName: 'Ann', designs: 2 }] })

    const empty = await (await call('/api/users?page=nope', 'boss', { data: { ...rows, rpcs: { flp_admin_users: [] } } })).json()
    expect(empty).toMatchObject({ total: 0, page: 1, users: [] })
  })

  test('user: one account in full, 404 when there is none, 400 for a bad id', async () => {
    const detail = { account: { id: DESIGN }, usage: { designs: 3 } }
    const found = await call(`/api/user?id=${DESIGN}`, 'boss', { data: { ...rows, rpcs: { flp_admin_user_detail: detail as unknown as unknown[] } } })
    expect(await found.json()).toEqual(detail)
    expect((await call(`/api/user?id=${DESIGN}`, 'boss', { data: { ...rows, rpcs: { flp_admin_user_detail: null as unknown as unknown[] } } })).status).toBe(404)
    expect((await call('/api/user?id=u1', 'boss')).status).toBe(400)
  })

  test('ai: the range goes to SQL and the budget comes from the admin settings', async () => {
    const calls: Call[] = []
    const usage = { totals: { calls: 1 }, days: [], models: [], top: [], monthMicros: 2_000_000 }
    const body = await (await call('/api/ai?from=2026-12-01&to=2026-12-07', 'boss', { data: { ...rows, rpcs: { flp_admin_ai_usage: usage as unknown as unknown[] } }, calls })).json()
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_admin_ai_usage', args: { p_from: '2026-12-01T00:00:00.000Z', p_to: '2026-12-08T00:00:00.000Z' } })
    expect(body).toMatchObject({ range: { from: '2026-12-01', to: '2026-12-07' }, monthMicros: 2_000_000, budgetMicros: 50_000_000 })
    expect((await call('/api/ai?from=2026-13-01', 'boss')).status).toBe(400)
  })

  test('holds: clearing one lifts it and is logged', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: { publications: [{ owner_id: 'u1' }] } }
    const response = await call('/api/holds', 'boss', { method: 'POST', body: { action: 'clear', slug: SLUG }, data, calls })
    expect(response.status).toBe(200)
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_clear_moderation_hold', args: { p_slug: SLUG, p_cleared_by: 'admin: boss@example.com' } })
    expect(writes(calls)).toEqual([
      {
        kind: 'write',
        table: 'admin_actions',
        row: { admin_id: 'boss', admin_email: 'boss@example.com', action: 'hold_clear', target_type: 'publication', target_id: SLUG, detail: { ownerId: 'u1' } },
      },
    ])
    expect((await call('/api/holds', 'boss', { method: 'POST', body: { action: 'clear', slug: 'Bad Slug!' } })).status).toBe(400)
  })

  test('holds and votes: listed with titles and emails', async () => {
    const data = {
      ...rows,
      tables: {
        moderation_holds: [{ slug: SLUG, reason: 'Report: spam', held_by: 'admin: x', held_at: '2026-12-01T00:00:00Z', cleared_by: null, cleared_at: null }],
        vote_audit: [{ slug: SLUG, voter_id: 'u2', flag: 'vote-burst', detail: '9 in 10 min', created_at: '2026-12-02T00:00:00Z' }],
        publications: [{ slug: SLUG, title: 'Red tee', owner_id: 'u1' }],
      },
      rpcs: { flp_admin_emails: [{ id: 'u1', email: 'ann@example.com' }, { id: 'u2', email: 'bob@example.com' }] },
    }
    const holds = await (await call('/api/holds', 'boss', { data })).json()
    expect(holds.holds).toEqual([expect.objectContaining({ slug: SLUG, title: 'Red tee', ownerId: 'u1', ownerEmail: 'ann@example.com' })])
    const votes = await (await call('/api/votes', 'boss', { data })).json()
    expect(votes.flags).toEqual([expect.objectContaining({ voterId: 'u2', voterEmail: 'bob@example.com', title: 'Red tee', flag: 'vote-burst' })])
  })

  test('limits: the range goes to SQL', async () => {
    const calls: Call[] = []
    const answer = { total: 3, byDay: [], byBucket: [], topAccounts: [], topAddresses: [], atQuota: [], deletions: { accounts: 0, designs: 1, recent: [] } }
    const body = await (await call('/api/limits?from=2026-12-01&to=2026-12-07', 'boss', { data: { ...rows, rpcs: { flp_admin_refusals: answer as unknown as unknown[] } }, calls })).json()
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_admin_refusals', args: { p_from: '2026-12-01T00:00:00.000Z', p_to: '2026-12-08T00:00:00.000Z' } })
    expect(body).toMatchObject({ total: 3, deletions: { designs: 1 } })
  })

  test('trends: the last 30 UTC days, with numbers as numbers', async () => {
    const calls: Call[] = []
    const day = { day: '2026-12-08', signups: 1, designs_created: 0, saves: 0, publishes: 0, votes: 0, comments: 0, matchup_picks: 0, uploads: 0, upload_bytes: '2048', ai_calls: 0, ai_cost_micros: '15', refusals: 0, deletions: 0 }
    const body = await (await call('/api/trends', 'boss', { data: { ...rows, rpcs: { flp_admin_daily: [day] } }, calls })).json()
    const args = (calls.find((entry) => entry.kind === 'rpc') as unknown as { args: { p_from: string; p_to: string } }).args
    expect((Date.parse(args.p_to) - Date.parse(args.p_from)) / 86_400_000).toBe(29)
    expect(body.days[0]).toMatchObject({ upload_bytes: 2048, ai_cost_micros: 15 })
  })

  test('signals: every source says what to set when it is off', async () => {
    const body = await (await call('/api/signals', 'boss')).json()
    expect(body.sentry).toEqual({ state: 'off', needs: ['SENTRY_API_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT'] })
    expect(body.counters.state).toBe('off')
    expect(body.ci).toEqual({ state: 'off', needs: ['FLV_GITHUB_TOKEN', 'FLV_GITHUB_REPO'] })
  })

  test('audit: the admin log, newest first, paged', async () => {
    const data = {
      ...rows,
      tables: { admin_actions: [{ id: 1, admin_email: 'boss@example.com', action: 'unpublish', target_type: 'design', target_id: DESIGN, detail: {}, created_at: '2026-12-08T00:00:00Z' }] },
    }
    const body = await (await call('/api/audit?page=1', 'boss', { data })).json()
    expect(body).toMatchObject({ page: 1, actions: [{ id: 1, adminEmail: 'boss@example.com', action: 'unpublish', targetId: DESIGN }] })
  })

  test('designs: unpublish names the admin on the publication and in the log', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: { designs: [{ owner_id: 'u1', visibility: 'published' }] } }
    const response = await call('/api/designs', 'boss', { method: 'POST', body: { action: 'unpublish', designId: DESIGN }, data, calls })
    expect(response.status).toBe(200)
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_revoke_publication_operator', args: { p_design_id: DESIGN, p_operator: 'admin: boss@example.com' } })
    expect(writes(calls)).toEqual([
      { kind: 'write', table: 'admin_actions', row: expect.objectContaining({ action: 'unpublish', target_type: 'design', target_id: DESIGN, detail: { ownerId: 'u1' } }) },
    ])
  })

  test('designs: paged', async () => {
    const body = await (await call('/api/designs?page=3', 'boss')).json()
    expect(body).toMatchObject({ page: 3, pageSize: 50 })
  })

  test('designs: unpublishing a private design is a 409, and a bad body a 400', async () => {
    const data = { ...rows, tables: { designs: [{ owner_id: 'u1', visibility: 'private' }] } }
    expect((await call('/api/designs', 'boss', { method: 'POST', body: { action: 'unpublish', designId: DESIGN }, data })).status).toBe(409)
    expect((await call('/api/designs', 'boss', { method: 'POST', body: { action: 'delete', designId: DESIGN } })).status).toBe(400)
  })

  test('reports: hide on a design report takes it down, then closes the report as actioned', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: OPEN_REPORT }
    const response = await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'hide' }, data, calls })
    expect(response.status).toBe(200)
    const rpcs = calls.filter((entry) => entry.kind === 'rpc').map((entry) => (entry as { fn: string }).fn)
    expect(rpcs).toEqual(['flp_take_down_publication', 'flp_resolve_report'])
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_resolve_report', args: { p_id: REPORT, p_status: 'actioned', p_operator: 'admin: boss@example.com' } })
    expect(writes(calls)).toEqual([
      {
        kind: 'write',
        table: 'admin_actions',
        row: expect.objectContaining({ action: 'report_hide', target_type: 'report', target_id: REPORT, detail: { slug: SLUG, commentId: null, reason: 'spam', ownerId: 'u1' } }),
      },
    ])
  })

  test('reports: hide on a comment report hides the comment', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: { ...OPEN_REPORT, publication_reports: [{ slug: SLUG, comment_id: 'c1', reason: 'offensive', status: 'open' }] } }
    await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'hide' }, data, calls })
    expect(calls.filter((entry) => entry.kind === 'rpc').map((entry) => (entry as { fn: string }).fn)).toEqual(['flp_hide_comment_operator', 'flp_resolve_report'])
  })

  test('reports: dismiss closes it without hiding anything', async () => {
    const calls: Call[] = []
    await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'dismiss' }, data: { ...rows, tables: OPEN_REPORT }, calls })
    expect(calls.filter((entry) => entry.kind === 'rpc')).toEqual([
      { kind: 'rpc', fn: 'flp_resolve_report', args: { p_id: REPORT, p_status: 'dismissed', p_operator: 'admin: boss@example.com' } },
    ])
    expect(writes(calls).map((entry) => (entry as unknown as { row: { action: string } }).row.action)).toEqual(['report_dismiss'])
  })

  test('reports: a closed or missing report is a 404 and nothing is logged', async () => {
    const calls: Call[] = []
    const response = await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'dismiss' }, calls })
    expect(response.status).toBe(404)
    expect(writes(calls)).toEqual([])
  })

  test('health: the site answer and the hosted-check record', async () => {
    const body = await (await call('/api/health', 'boss', { fetchImpl: siteHealth({ ok: false, supabase: 'unreachable' }, 503) })).json()
    expect(body.site).toEqual({ reached: true, status: 503, body: { ok: false, supabase: 'unreachable' } })
    expect(body.hosted === null || typeof body.hosted.verdict === 'string').toBe(true)
  })

  test('flags: as the site reports them, unknown when it doesn’t', async () => {
    const on = await (await call('/api/flags', 'boss')).json()
    expect(on.flags).toEqual([
      { name: 'VITE_AI_ASSIST', on: true, side: 'browser' },
      { name: 'FLP_AI_ASSIST', on: false, side: 'server' },
    ])

    const many = await (await call('/api/flags', 'boss', { fetchImpl: siteHealth({ ok: true, flags: { VITE_FLP_TRIMS: false, FLP_COMMUNITY: true, 'bad name': true } }) })).json()
    expect(many.flags.map((flag: { name: string }) => flag.name)).toEqual(['VITE_FLP_TRIMS', 'FLP_COMMUNITY'])

    const old = await (await call('/api/flags', 'boss', { fetchImpl: siteHealth({ ok: true }) })).json()
    expect(old.flags.every((flag: { on: unknown }) => flag.on === null)).toBe(true)
    expect(old.message).toMatch(/doesn’t report flags/)
  })
})

describe('the Validation view', () => {
  const funnel = [
    { step: 'signed_up', label: 'Signed up', accounts: 10, main: true, ord: 1 },
    { step: 'created_design', label: 'Created a design', accounts: 6, main: true, ord: 2 },
    { step: 'published', label: 'Published a design', accounts: 3, main: true, ord: 3 },
    { step: 'voted', label: 'Voted', accounts: 4, main: false, ord: 5 },
  ]

  test('funnel: the steps for the range, which reaches SQL as whole UTC days', async () => {
    const calls: Call[] = []
    const response = await call('/api/validation?section=funnel&from=2026-11-01&to=2026-11-30', 'boss', { data: { ...rows, rpcs: { flp_admin_funnel: funnel } }, calls })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.range).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(body.steps).toHaveLength(4)
    expect(body.steps[0]).toEqual({ step: 'signed_up', label: 'Signed up', accounts: 10, main: true })
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_admin_funnel', args: { p_from: '2026-11-01T00:00:00.000Z', p_to: '2026-12-01T00:00:00.000Z' } })
  })

  test('funnel as CSV: a file download with percentages', async () => {
    const response = await call('/api/validation?section=funnel&format=csv', 'boss', { data: { ...rows, rpcs: { flp_admin_funnel: funnel } } })
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="flv-funnel-start-to-now.csv"')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const lines = (await response.text()).replace('\uFEFF', '').trim().split('\r\n')
    expect(lines[0]).toBe('step,label,accounts,pct_of_signups,pct_of_previous_step,in_main_funnel')
    expect(lines[2]).toBe('created_design,Created a design,6,60,60,true')
    expect(lines[3]).toBe('published,Published a design,3,30,50,true')
    expect(lines[4]).toBe('voted,Voted,4,40,,false')
  })

  test('feedback: the average, the spread and the answers', async () => {
    const data = {
      ...rows,
      rpcs: {
        flp_admin_app_feedback_ratings: [
          { rating: 1, answers: 0 },
          { rating: 2, answers: 1 },
          { rating: 3, answers: 0 },
          { rating: 4, answers: 2 },
          { rating: 5, answers: 0 },
        ],
        flp_admin_app_feedback: [
          { id: 'f1', created_at: '2026-12-06T10:00:00Z', rating: 4, message: '=HYPERLINK("x")', route: '/create', garment: 'tee', viewport_width: 1366, viewport_height: 768, account_id: 'u1', contact_email: 'ann@example.com' },
        ],
      },
    }
    const body = await (await call('/api/validation?section=feedback', 'boss', { data })).json()
    expect(body).toMatchObject({ total: 3, average: 3.3 })
    expect(body.items[0]).toMatchObject({ viewport: '1366×768', contactEmail: 'ann@example.com', route: '/create' })

    const csv = await (await call('/api/validation?section=feedback&format=csv', 'boss', { data })).text()
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  })

  test('wear: the overall share and the tags pivoted by answer', async () => {
    const data = {
      ...rows,
      rpcs: {
        flp_admin_wear_by_design: [
          { slug: 'a', title: 'A', status: 'published', answers: 4, would_wear: 3, top_tags: ['fit'], notes: 1, latest_at: '2026-12-01T00:00:00Z' },
          { slug: 'b', title: 'B', status: 'revoked', answers: 2, would_wear: 0, top_tags: [], notes: 0, latest_at: '2026-11-01T00:00:00Z' },
        ],
        flp_admin_wear_tags: [
          { tag: 'fit', would_wear: false, answers: 2 },
          { tag: 'fit', would_wear: true, answers: 1 },
          { tag: 'colour', would_wear: true, answers: 1 },
        ],
      },
    }
    const wear = await (await call('/api/validation?section=wear', 'boss', { data })).json()
    expect(wear.overall).toEqual({ answers: 6, wouldWear: 3 })
    const tags = await (await call('/api/validation?section=wear-tags', 'boss', { data })).json()
    expect(tags.tags).toEqual([
      { tag: 'fit', withYes: 1, withNo: 2 },
      { tag: 'colour', withYes: 1, withNo: 0 },
    ])
  })

  test('a bad section or date is a 400, and nothing is read', async () => {
    for (const path of [
      '/api/validation',
      '/api/validation?section=everything',
      '/api/validation?section=funnel&from=2026-13-01',
      '/api/validation?section=funnel&from=2026-12-02&to=2026-12-01',
      "/api/validation?section=funnel&to=2026-12-01';drop",
    ]) {
      const calls: Call[] = []
      const response = await call(path, 'boss', { calls })
      expect(response.status, path).toBe(400)
      expect(calls.filter((entry) => entry.kind === 'rpc'), path).toEqual([])
    }
  })
})

describe('the admin log', () => {
  const funnel = [{ step: 'signed_up', label: 'Signed up', accounts: 1, main: true, ord: 1 }]

  test('a CSV export is recorded before the file is sent', async () => {
    const calls: Call[] = []
    const response = await call('/api/validation?section=funnel&from=2026-11-01&format=csv', 'boss', { data: { ...rows, rpcs: { flp_admin_funnel: funnel } }, calls })
    expect(response.status).toBe(200)
    expect(writes(calls)).toEqual([
      {
        kind: 'write',
        table: 'admin_actions',
        row: { admin_id: 'boss', admin_email: 'boss@example.com', action: 'export', target_type: 'export', target_id: 'funnel', detail: { section: 'funnel', from: '2026-11-01', to: null } },
      },
    ])
  })

  test('no record, no export', async () => {
    const response = await call('/api/validation?section=funnel&format=csv', 'boss', { data: { ...rows, failWrites: true, rpcs: { flp_admin_funnel: funnel } } })
    expect(response.status).toBe(502)
    expect(response.headers.get('content-type')).not.toMatch(/csv/)
  })

  test('a write that happened still answers ok when the record fails', async () => {
    const data = { ...rows, failWrites: true, tables: { designs: [{ owner_id: 'u1', visibility: 'published' }] } }
    const response = await call('/api/designs', 'boss', { method: 'POST', body: { action: 'unpublish', designId: DESIGN }, data })
    expect(response.status).toBe(200)
  })

  test('reading the JSON view is not an export', async () => {
    const calls: Call[] = []
    await call('/api/validation?section=funnel', 'boss', { data: { ...rows, rpcs: { flp_admin_funnel: funnel } }, calls })
    expect(writes(calls)).toEqual([])
  })
})

describe('adminConfig', () => {
  test('keeps only http(s) URLs, without a trailing slash', () => {
    expect(adminConfig({ FLV_SITE_URL: 'https://site.example/', FLV_POSTHOG_URL: 'javascript:alert(1)' })).toMatchObject({ siteUrl: 'https://site.example', posthogUrl: null, aiBudgetUsd: null })
  })

  test('reads the AI budget only when it is a number', () => {
    expect(adminConfig({ FLP_AI_MONTHLY_BUDGET_USD: '25.5' }).aiBudgetUsd).toBe(25.5)
    expect(adminConfig({ FLP_AI_MONTHLY_BUDGET_USD: 'lots' }).aiBudgetUsd).toBeNull()
    expect(adminConfig({ FLP_AI_MONTHLY_BUDGET_USD: '-1' }).aiBudgetUsd).toBeNull()
  })
})
