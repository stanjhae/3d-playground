import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test, vi } from 'vitest'

import { countDeltas, readCi, readCounters, readPosthog, readSentry, readWaitlist, signalsConfig, signalsPanel, thresholdChecks, weekOf } from './signals.ts'

const kv = { url: 'https://kv.example', token: 't' }

/** A fetch that answers by URL and, for KV, by command. */
function stubFetch(answers: (url: string, body: unknown) => { status?: number; body: unknown; headers?: Record<string, string> }) {
  const calls: { url: string; init?: RequestInit }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const answer = answers(url, init?.body ? JSON.parse(String(init.body)) : null)
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: answer.headers })
  }) as unknown as typeof fetch
  return { impl, calls }
}

describe('settings', () => {
  test('each source is on only with all it needs, and only over https', () => {
    expect(signalsConfig({})).toEqual({ sentry: null, posthog: null, kv: null, github: null })
    const on = signalsConfig({
      SENTRY_API_TOKEN: 's', SENTRY_ORG: 'o', SENTRY_PROJECT: 'p',
      FLV_POSTHOG_API_KEY: 'k', FLV_POSTHOG_PROJECT_ID: '42',
      KV_REST_API_URL: 'https://kv.example', KV_REST_API_READ_ONLY_TOKEN: 'ro', KV_REST_API_TOKEN: 'rw',
      FLV_GITHUB_TOKEN: 'g', FLV_GITHUB_REPO: 'owner/repo',
    })
    expect(on.sentry?.apiUrl).toBe('https://sentry.io')
    expect(on.posthog?.host).toBe('https://eu.posthog.com')
    expect(on.kv?.token).toBe('ro')
    expect(on.github?.repo).toBe('owner/repo')
    expect(signalsConfig({ KV_REST_API_URL: 'http://kv.example', KV_REST_API_TOKEN: 'x' }).kv).toBeNull()
    expect(signalsConfig({ FLV_GITHUB_TOKEN: 'g', FLV_GITHUB_REPO: '../evil' }).github).toBeNull()
    expect(signalsConfig({ FLV_POSTHOG_API_KEY: 'k', FLV_POSTHOG_PROJECT_ID: '1/../2' }).posthog).toBeNull()
  })
})

describe('the operations thresholds', () => {
  const check = (deltas: Record<string, number>, id: string) => thresholdChecks(deltas).find((entry) => entry.id === id)!

  test('slow saves alert above 5%, and too few samples are not judged', () => {
    expect(check({ 'save_ack:lt100': 90, 'save_ack:lt2500': 10 }, 'save_ack').state).toBe('alert')
    expect(check({ 'save_ack:lt100': 96, 'save_ack:lt2500': 4 }, 'save_ack').state).toBe('ok')
    expect(check({ 'save_ack:lt100': 10, 'save_ack:gte2500': 10 }, 'save_ack').state).toBe('too_few')
    expect(check({ 'save_ack:lt100': 98, 'save_ack:gte2500': 2 }, 'save_ack_severe').state).toBe('alert')
  })

  test('web vitals and publishing', () => {
    expect(check({ 'lcp:good': 70, 'lcp:poor': 30 }, 'lcp').state).toBe('alert')
    expect(check({ 'cls:good': 95, 'cls:poor': 5 }, 'cls').state).toBe('ok')
    expect(check({ publish_succeeded: 90, publish_failed: 10 }, 'publish')).toMatchObject({ state: 'alert', detail: '10.0% of 100 (alert above 5%)' })
    expect(check({}, 'publish').state).toBe('too_few')
    expect(check({ recovery_offered: 3, design_saved: 40 }, 'recovery').state).toBe('look')
  })

  test('deltas never go below zero, and new counters count from zero', () => {
    expect(countDeltas({ a: 5, b: 2, c: 1 }, { a: 3, b: 4 })).toEqual({ a: 2, b: 0, c: 1 })
  })

  test('weeks start on Monday, UTC', () => {
    expect(weekOf('2026-12-06T23:00:00Z')).toBe('2026-11-30')
    expect(weekOf('2026-12-07T00:00:00Z')).toBe('2026-12-07')
  })
})

describe('the sources', () => {
  test('Sentry: issues of the last 24 hours, with event counts from the stats', async () => {
    const { impl, calls } = stubFetch(() => ({
      body: [{ title: 'TypeError: x', level: 'error', userCount: 3, lastSeen: '2026-12-08T10:00:00Z', permalink: 'https://sentry.io/i/1', stats: { '24h': [[1, 2], [2, 5]] } }],
      headers: { 'X-Hits': '7' },
    }))
    const body = await readSentry({ config: { token: 's', org: 'o', project: 'p', apiUrl: 'https://sentry.io' }, fetchImpl: impl })
    expect(body).toEqual({ unresolved: 7, events24h: 7, issues: [{ title: 'TypeError: x', level: 'error', events24h: 7, users: 3, lastSeen: '2026-12-08T10:00:00Z', link: 'https://sentry.io/i/1' }] })
    expect(calls[0]!.url).toContain('/api/0/projects/o/p/issues/?query=is%3Aunresolved&statsPeriod=24h')
    expect(new Headers(calls[0]!.init?.headers).get('authorization')).toBe('Bearer s')
  })

  test('PostHog: the top events of the week', async () => {
    const { impl, calls } = stubFetch(() => ({ body: { results: [['$pageview', 120], ['publish_succeeded', 4]] } }))
    const body = await readPosthog({ config: { apiKey: 'k', projectId: '42', host: 'https://eu.posthog.com' }, fetchImpl: impl })
    expect(body.events).toEqual([{ event: '$pageview', count: 120 }, { event: 'publish_succeeded', count: 4 }])
    expect(calls[0]!.url).toBe('https://eu.posthog.com/api/projects/42/query/')
  })

  test('waitlist: a count and join weeks, never the addresses', async () => {
    const { impl } = stubFetch((_url, command) => {
      const [name] = command as string[]
      if (name === 'GET') return { body: { result: JSON.stringify(['a@x.test', 'b@x.test', 'c@x.test']) } }
      return { body: { result: ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z'] } }
    })
    const body = await readWaitlist({ config: kv, fetchImpl: impl })
    expect(body).toEqual({ total: 3, undated: 1, weeks: [{ week: '2026-11-30', joined: 2 }] })
    expect(JSON.stringify(body)).not.toContain('@')
  })

  test('counters: against the latest earlier snapshot, and today’s is kept once', async () => {
    const { impl } = stubFetch(() => ({ body: { result: JSON.stringify({ publish_succeeded: 30, publish_failed: 5 }) } }))
    const upsert = vi.fn(async () => ({ error: null }))
    const query = {
      select: () => query,
      lt: () => query,
      order: () => query,
      limit: () => query,
      maybeSingle: async () => ({ data: { day: '2026-12-07', counts: { publish_succeeded: 10, publish_failed: 1 } }, error: null }),
      upsert,
    }
    const client = { from: () => query } as unknown as SupabaseClient
    const body = await readCounters({ config: kv, fetchImpl: impl, client, now: new Date('2026-12-08T09:00:00Z') })
    expect(body.since).toBe('2026-12-07')
    expect(body.deltas).toEqual({ publish_succeeded: 20, publish_failed: 4 })
    expect(body.checks.find((entry) => entry.id === 'publish')!.state).toBe('alert')
    expect(upsert).toHaveBeenCalledWith({ day: '2026-12-08', counts: { publish_succeeded: 30, publish_failed: 5 } }, { onConflict: 'day', ignoreDuplicates: true })
  })

  test('GitHub: the last run of each workflow', async () => {
    const { impl } = stubFetch((url) => ({
      body: { workflow_runs: [{ status: 'completed', conclusion: url.includes('synthetic') ? 'success' : 'failure', created_at: '2026-12-08T03:17:00Z', html_url: 'https://github.com/o/r/actions/runs/1' }] },
    }))
    const body = await readCi({ config: { token: 'g', repo: 'o/r' }, fetchImpl: impl })
    expect(body.runs.map((run) => [run.workflow, run.conclusion])).toEqual([['synthetic.yml', 'success'], ['backup.yml', 'failure']])
  })

  test('one failing source doesn’t spoil the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { impl } = stubFetch((url) => (url.includes('sentry') ? { status: 500, body: {} } : { body: { workflow_runs: [] } }))
    const body = await signalsPanel({
      config: { sentry: { token: 's', org: 'o', project: 'p', apiUrl: 'https://sentry.io' }, posthog: null, kv: null, github: { token: 'g', repo: 'o/r' } },
      client: {} as SupabaseClient,
      fetchImpl: impl,
    })
    expect(body.sentry).toEqual({ state: 'error', message: 'Sentry didn’t answer' })
    expect(body.ci.state).toBe('ok')
    expect(body.posthog.state).toBe('off')
  })
})
