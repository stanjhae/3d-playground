import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test } from 'vitest'

import { type AdminConfig, adminConfig, handleAdminRequest } from './handlers.ts'

type Rows = {
  admins: string[]
  counts: Record<string, number>
  users: number
  failAdminCheck?: boolean
  tables?: Record<string, unknown[]>
  /** What each rpc answers; anything not listed gets the moderation stand-in. */
  rpcs?: Record<string, unknown[]>
}

type Call = { kind: 'rpc'; fn: string; args: Record<string, unknown> } | { kind: 'read'; table: string }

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
      const result = { data: rows.rpcs?.[fn] ?? { slug: 'a'.repeat(16), reason: 'r', held_by: 'x', held_at: 'now', cleared_by: null, cleared_at: null }, error: null }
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

      for (const method of ['select', 'eq', 'in', 'is', 'ilike', 'order', 'limit']) {
        query[method] = () => query
      }

      return query
    },
  } as unknown as SupabaseClient
}

const DESIGN = '11111111-1111-4111-8111-111111111111'
const REPORT = '22222222-2222-4222-8222-222222222222'

const rows: Rows = { admins: ['boss'], counts: { designs: 12, publications: 5, publication_reports: 2 }, users: 40 }
const config: AdminConfig = { siteUrl: 'https://site.example', posthogUrl: 'https://posthog.example/dashboard/1' }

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

  test('users: newest first, searchable, with design counts', async () => {
    const data = { ...rows, tables: { designs: [{ owner_id: 'u1' }, { owner_id: 'u1' }, { owner_id: 'u2' }], profiles: [{ owner_id: 'u1', display_name: 'Ann', handle: 'ann' }] } }
    const all = await (await call('/api/users', 'boss', { data })).json()
    expect(all.users.map((user: { id: string }) => user.id)).toEqual(['u2', 'u1'])
    expect(all.users[1]).toMatchObject({ email: 'ann@example.com', createdAt: '2026-11-01T00:00:00Z', displayName: 'Ann', designs: 2 })

    const found = await (await call('/api/users?q=ANN', 'boss', { data })).json()
    expect(found).toMatchObject({ total: 1, users: [{ id: 'u1' }] })
  })

  test('designs: unpublish revokes as the owner', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: { designs: [{ owner_id: 'u1', visibility: 'published' }] } }
    const response = await call('/api/designs', 'boss', { method: 'POST', body: { action: 'unpublish', designId: DESIGN }, data, calls })
    expect(response.status).toBe(200)
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_revoke_publication', args: { p_owner_id: 'u1', p_design_id: DESIGN } })
  })

  test('designs: unpublishing a private design is a 409, and a bad body a 400', async () => {
    const data = { ...rows, tables: { designs: [{ owner_id: 'u1', visibility: 'private' }] } }
    expect((await call('/api/designs', 'boss', { method: 'POST', body: { action: 'unpublish', designId: DESIGN }, data })).status).toBe(409)
    expect((await call('/api/designs', 'boss', { method: 'POST', body: { action: 'delete', designId: DESIGN } })).status).toBe(400)
  })

  test('reports: hide on a design report takes it down, then closes the report as actioned', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: { publication_reports: [{ slug: 'a'.repeat(16), comment_id: null, reason: 'spam', status: 'open' }] } }
    const response = await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'hide' }, data, calls })
    expect(response.status).toBe(200)
    const rpcs = calls.filter((entry) => entry.kind === 'rpc').map((entry) => (entry as { fn: string }).fn)
    expect(rpcs).toEqual(['flp_take_down_publication', 'flp_resolve_report'])
    expect(calls).toContainEqual({ kind: 'rpc', fn: 'flp_resolve_report', args: { p_id: REPORT, p_status: 'actioned', p_operator: 'admin: boss@example.com' } })
  })

  test('reports: hide on a comment report hides the comment', async () => {
    const calls: Call[] = []
    const data = { ...rows, tables: { publication_reports: [{ slug: 'a'.repeat(16), comment_id: 'c1', reason: 'offensive', status: 'open' }] } }
    await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'hide' }, data, calls })
    expect(calls.filter((entry) => entry.kind === 'rpc').map((entry) => (entry as { fn: string }).fn)).toEqual(['flp_hide_comment_operator', 'flp_resolve_report'])
  })

  test('reports: dismiss closes it without hiding anything', async () => {
    const calls: Call[] = []
    await call('/api/reports', 'boss', { method: 'POST', body: { id: REPORT, action: 'dismiss' }, calls })
    expect(calls).toEqual([{ kind: 'rpc', fn: 'flp_resolve_report', args: { p_id: REPORT, p_status: 'dismissed', p_operator: 'admin: boss@example.com' } }])
  })

  test('health: the site answer and the hosted-check record', async () => {
    const body = await (await call('/api/health', 'boss', { fetchImpl: siteHealth({ ok: false, supabase: 'unreachable' }, 503) })).json()
    expect(body.site).toEqual({ reached: true, status: 503, body: { ok: false, supabase: 'unreachable' } })
    expect(body.hosted === null || typeof body.hosted.verdict === 'string').toBe(true)
  })

  test('flags: as the site reports them, unknown when it doesn’t', async () => {
    const on = await (await call('/api/flags', 'boss')).json()
    expect(on.flags).toEqual([
      { name: 'VITE_AI_ASSIST', on: true },
      { name: 'FLP_AI_ASSIST', on: false },
    ])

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

describe('adminConfig', () => {
  test('keeps only http(s) URLs, without a trailing slash', () => {
    expect(adminConfig({ FLV_SITE_URL: 'https://site.example/', FLV_POSTHOG_URL: 'javascript:alert(1)' })).toEqual({ siteUrl: 'https://site.example', posthogUrl: null })
  })
})
