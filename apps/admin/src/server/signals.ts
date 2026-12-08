import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Signals kept outside the database, read by the admin's server: Sentry's
 * unresolved issues, PostHog's top events, the site's KV counters (with the
 * difference since the day before, which docs/operations.md's thresholds
 * are written against), the waitlist's size and join times, and the last
 * runs of the scheduled site check and backup in GitHub Actions. Each is
 * optional: unset settings answer `off` with what to set, and a source that
 * fails answers `error` without spoiling the others. Called only after
 * `requireAdmin`.
 */

type Env = Record<string, string | undefined>

const TIMEOUT_MS = 4000

export type SignalsConfig = {
  sentry: { token: string; org: string; project: string; apiUrl: string } | null
  posthog: { apiKey: string; projectId: string; host: string } | null
  kv: { url: string; token: string } | null
  github: { token: string; repo: string } | null
}

const httpsUrl = (value: string | undefined, fallback: string | null = null) =>
  value && /^https:\/\//.test(value) ? value.replace(/\/+$/, '') : fallback

/** `owner/name` as GitHub allows it, and never `.` or `..` as either part. */
const githubRepo = (value: string) => /^[\w.-]+\/[\w.-]+$/.test(value) && value.split('/').every((part) => part !== '.' && part !== '..')

export function signalsConfig(source: Env): SignalsConfig {
  const sentryUrl = httpsUrl(source.SENTRY_API_URL, 'https://sentry.io')
  const posthogHost = httpsUrl(source.FLV_POSTHOG_HOST, 'https://eu.posthog.com')
  const kvUrl = httpsUrl(source.KV_REST_API_URL)
  const kvToken = source.KV_REST_API_READ_ONLY_TOKEN || source.KV_REST_API_TOKEN

  return {
    sentry:
      source.SENTRY_API_TOKEN && source.SENTRY_ORG && source.SENTRY_PROJECT && sentryUrl
        ? { token: source.SENTRY_API_TOKEN, org: source.SENTRY_ORG, project: source.SENTRY_PROJECT, apiUrl: sentryUrl }
        : null,
    posthog:
      source.FLV_POSTHOG_API_KEY && source.FLV_POSTHOG_PROJECT_ID && /^\d+$/.test(source.FLV_POSTHOG_PROJECT_ID) && posthogHost
        ? { apiKey: source.FLV_POSTHOG_API_KEY, projectId: source.FLV_POSTHOG_PROJECT_ID, host: posthogHost }
        : null,
    kv: kvUrl && kvToken ? { url: kvUrl, token: kvToken } : null,
    github:
      source.FLV_GITHUB_TOKEN && source.FLV_GITHUB_REPO && githubRepo(source.FLV_GITHUB_REPO)
        ? { token: source.FLV_GITHUB_TOKEN, repo: source.FLV_GITHUB_REPO }
        : null,
  }
}

export type Source<T> = { state: 'off'; needs: string[] } | { state: 'error'; message: string } | ({ state: 'ok' } & T)

async function read<T>(run: () => Promise<T>, what: string): Promise<Source<T>> {
  try {
    return { state: 'ok', ...(await run()) }
  } catch (failure) {
    console.error('admin signal failed', { what, message: failure instanceof Error ? failure.message : 'unknown' })
    return { state: 'error', message: `${what} didn’t answer` }
  }
}

async function fetchJson(fetchImpl: typeof fetch, url: string, init: RequestInit = {}) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })

  if (!response.ok) {
    throw new Error(`${response.status}`)
  }

  return { body: (await response.json()) as unknown, headers: response.headers }
}

// ---------------------------------------------------------------------------
// Sentry
// ---------------------------------------------------------------------------

export type SentryIssue = { title: string; level: string | null; events24h: number; users: number; lastSeen: string | null; link: string | null }
export type SentrySignal = { issues: SentryIssue[]; unresolved: number | null; events24h: number }

type RawIssue = { title?: string; level?: string; userCount?: number; lastSeen?: string; permalink?: string; stats?: { '24h'?: [number, number][] } }

/** Unresolved issues seen in the last 24 hours, most frequent first. */
export async function readSentry({ config, fetchImpl }: { config: NonNullable<SignalsConfig['sentry']>; fetchImpl: typeof fetch }): Promise<SentrySignal> {
  const url = `${config.apiUrl}/api/0/projects/${encodeURIComponent(config.org)}/${encodeURIComponent(config.project)}/issues/?query=is%3Aunresolved&statsPeriod=24h&sort=freq&limit=5`
  const { body, headers } = await fetchJson(fetchImpl, url, { headers: { Authorization: `Bearer ${config.token}` } })
  const issues = (Array.isArray(body) ? body : []) as RawIssue[]
  const hits = Number(headers.get('x-hits'))

  const shaped = issues.map((issue): SentryIssue => ({
    title: String(issue.title ?? 'Untitled issue').slice(0, 200),
    level: issue.level ?? null,
    events24h: (issue.stats?.['24h'] ?? []).reduce((sum, [, count]) => sum + (Number(count) || 0), 0),
    users: Number(issue.userCount) || 0,
    lastSeen: issue.lastSeen ?? null,
    link: typeof issue.permalink === 'string' && issue.permalink.startsWith('https://') ? issue.permalink : null,
  }))

  return { issues: shaped, unresolved: Number.isFinite(hits) && headers.has('x-hits') ? hits : null, events24h: shaped.reduce((sum, issue) => sum + issue.events24h, 0) }
}

// ---------------------------------------------------------------------------
// PostHog
// ---------------------------------------------------------------------------

export type PosthogSignal = { events: { event: string; count: number }[] }

/** The 15 most frequent events of the last 7 days (HogQL). */
export async function readPosthog({ config, fetchImpl }: { config: NonNullable<SignalsConfig['posthog']>; fetchImpl: typeof fetch }): Promise<PosthogSignal> {
  const { body } = await fetchJson(fetchImpl, `${config.host}/api/projects/${config.projectId}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: {
        kind: 'HogQLQuery',
        query: 'SELECT event, count() AS n FROM events WHERE timestamp > now() - INTERVAL 7 DAY GROUP BY event ORDER BY n DESC LIMIT 15',
      },
    }),
  })
  const rows = ((body as { results?: unknown[] })?.results ?? []) as [unknown, unknown][]

  return { events: rows.map(([event, count]) => ({ event: String(event).slice(0, 100), count: Number(count) || 0 })) }
}

// ---------------------------------------------------------------------------
// KV: counters and the waitlist
// ---------------------------------------------------------------------------

async function kvCommand({ config, fetchImpl, command }: { config: NonNullable<SignalsConfig['kv']>; fetchImpl: typeof fetch; command: string[] }) {
  const { body } = await fetchJson(fetchImpl, config.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  })
  return (body as { result?: unknown })?.result
}

function parseCounts(raw: unknown): Record<string, number> {
  try {
    const value = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter(([, count]) => typeof count === 'number' && Number.isFinite(count))) as Record<string, number>
  } catch {
    return {}
  }
}

/** Each count minus the base; a counter missing from the base counts from zero. */
export function countDeltas(current: Record<string, number>, base: Record<string, number>) {
  return Object.fromEntries(Object.entries(current).map(([name, value]) => [name, Math.max(0, value - (base[name] ?? 0))]))
}

export type Check = { id: string; label: string; detail: string; state: 'alert' | 'ok' | 'too_few' | 'look' }

const sum = (counts: Record<string, number>, names: string[]) => names.reduce((total, name) => total + (counts[name] ?? 0), 0)
const bucketTotal = (counts: Record<string, number>, prefix: string) =>
  Object.entries(counts)
    .filter(([name]) => name.startsWith(`${prefix}:`))
    .reduce((total, [, value]) => total + value, 0)
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—')
const MIN_SAMPLES = 50

/**
 * docs/operations.md's alert thresholds, applied to one window of counts.
 * Timings with fewer than 50 samples aren't judged (the buckets are too
 * coarse below that).
 */
export function thresholdChecks(deltas: Record<string, number>): Check[] {
  const checks: Check[] = []

  const ratio = ({ id, label, prefix, slow, limit, minimum = MIN_SAMPLES }: { id: string; label: string; prefix: string; slow: string[]; limit: number; minimum?: number }) => {
    const total = bucketTotal(deltas, prefix)
    const part = sum(deltas, slow.map((bucket) => `${prefix}:${bucket}`))
    checks.push({
      id,
      label,
      detail: `${pct(part, total)} of ${total} (alert above ${limit * 100}%)`,
      state: total < minimum ? 'too_few' : part / total > limit ? 'alert' : 'ok',
    })
  }

  ratio({ id: 'save_ack', label: 'Save acknowledgement p95 under 1 s', prefix: 'save_ack', slow: ['lt2500', 'gte2500'], limit: 0.05 })
  ratio({ id: 'save_ack_severe', label: 'Saves over 2.5 s', prefix: 'save_ack', slow: ['gte2500'], limit: 0.01 })
  ratio({ id: 'edit_render', label: 'Edit to render p95 under 500 ms', prefix: 'edit_render', slow: ['lt1000', 'lt2500', 'gte2500'], limit: 0.05 })
  ratio({ id: 'lcp', label: 'LCP not good', prefix: 'lcp', slow: ['needs_improvement', 'poor'], limit: 0.25 })
  ratio({ id: 'inp', label: 'INP not good', prefix: 'inp', slow: ['needs_improvement', 'poor'], limit: 0.25 })
  ratio({ id: 'cls', label: 'CLS poor', prefix: 'cls', slow: ['poor'], limit: 0.1 })

  const published = sum(deltas, ['publish_succeeded', 'publish_failed'])
  checks.push({
    id: 'publish',
    label: 'Publish failures',
    detail: `${pct(deltas.publish_failed ?? 0, published)} of ${published} (alert above 5%)`,
    state: published === 0 ? 'too_few' : (deltas.publish_failed ?? 0) / published > 0.05 ? 'alert' : 'ok',
  })

  checks.push({
    id: 'recovery',
    label: 'Recovery offered against saves',
    detail: `${deltas.recovery_offered ?? 0} offered, ${deltas.design_saved ?? 0} saved: compare with the day before`,
    state: 'look',
  })

  return checks
}

export type CountersSignal = {
  totals: Record<string, number>
  deltas: Record<string, number>
  /** The UTC day the deltas start from, or null when there is no earlier snapshot (deltas are totals). */
  since: string | null
  checks: Check[]
}

/**
 * The KV counters now, against the latest snapshot from an earlier UTC day.
 * The first read of each day keeps today's snapshot.
 */
export async function readCounters({
  config,
  fetchImpl,
  client,
  now = new Date(),
}: {
  config: NonNullable<SignalsConfig['kv']>
  fetchImpl: typeof fetch
  client: SupabaseClient
  now?: Date
}): Promise<CountersSignal> {
  const totals = parseCounts(await kvCommand({ config, fetchImpl, command: ['GET', 'flv:assumptions'] }))
  const today = now.toISOString().slice(0, 10)

  const base = await client
    .from('ops_counter_snapshots')
    .select('day, counts')
    .lt('day', today)
    .order('day', { ascending: false })
    .limit(1)
    .maybeSingle<{ day: string; counts: Record<string, number> }>()

  if (base.error) {
    throw new Error(`snapshot read: ${base.error.code ?? 'unknown'}`)
  }

  const kept = await client.from('ops_counter_snapshots').upsert({ day: today, counts: totals }, { onConflict: 'day', ignoreDuplicates: true })

  if (kept.error) {
    console.error('counter snapshot not kept', { code: kept.error.code })
  }

  const deltas = countDeltas(totals, base.data?.counts ?? {})
  return { totals, deltas, since: base.data?.day ?? null, checks: thresholdChecks(deltas) }
}

/** Monday of the UTC week a time falls in, as YYYY-MM-DD. */
export function weekOf(iso: string) {
  const date = new Date(iso)
  const day = (date.getUTCDay() + 6) % 7
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day)).toISOString().slice(0, 10)
}

/** How many entries a stored JSON list has; 0 when it isn't one. */
function listLength(raw: unknown) {
  try {
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    return Array.isArray(parsed) ? parsed.length : 0
  } catch {
    return 0
  }
}

export type WaitlistSignal = { total: number; undated: number; weeks: { week: string; joined: number }[] }

/** How many are on the waitlist and when they joined, by week. Addresses never leave this function. */
export async function readWaitlist({ config, fetchImpl }: { config: NonNullable<SignalsConfig['kv']>; fetchImpl: typeof fetch }): Promise<WaitlistSignal> {
  const [list, times] = await Promise.all([
    kvCommand({ config, fetchImpl, command: ['GET', 'flv:waitlist'] }),
    kvCommand({ config, fetchImpl, command: ['HVALS', 'flv:waitlist:joined'] }),
  ])
  const total = listLength(list)

  const dated = (Array.isArray(times) ? times : []).filter((value): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value)))
  const weeks = new Map<string, number>()

  for (const time of dated) {
    const week = weekOf(time)
    weeks.set(week, (weeks.get(week) ?? 0) + 1)
  }

  return {
    total,
    undated: Math.max(0, total - dated.length),
    weeks: [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([week, joined]) => ({ week, joined })),
  }
}

// ---------------------------------------------------------------------------
// GitHub Actions
// ---------------------------------------------------------------------------

export type WorkflowRun = { workflow: string; label: string; status: string | null; conclusion: string | null; at: string | null; link: string | null }
export type CiSignal = { runs: WorkflowRun[] }

const WORKFLOWS = [
  { file: 'synthetic.yml', label: 'Scheduled site check (every 15 min)' },
  { file: 'backup.yml', label: 'Nightly backup' },
]

/** The last run of the scheduled site check and of the nightly backup. */
export async function readCi({ config, fetchImpl }: { config: NonNullable<SignalsConfig['github']>; fetchImpl: typeof fetch }): Promise<CiSignal> {
  const runs = await Promise.all(
    WORKFLOWS.map(async ({ file, label }): Promise<WorkflowRun> => {
      const { body } = await fetchJson(fetchImpl, `https://api.github.com/repos/${config.repo}/actions/workflows/${file}/runs?per_page=1`, {
        headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'flv-admin' },
      })
      const run = ((body as { workflow_runs?: Record<string, unknown>[] })?.workflow_runs ?? [])[0]
      return {
        workflow: file,
        label,
        status: typeof run?.status === 'string' ? run.status : null,
        conclusion: typeof run?.conclusion === 'string' ? run.conclusion : null,
        at: typeof run?.created_at === 'string' ? run.created_at : null,
        link: typeof run?.html_url === 'string' && run.html_url.startsWith('https://github.com/') ? run.html_url : null,
      }
    }),
  )
  return { runs }
}

// ---------------------------------------------------------------------------

export type SignalsPanel = {
  sentry: Source<SentrySignal>
  posthog: Source<PosthogSignal>
  counters: Source<CountersSignal>
  waitlist: Source<WaitlistSignal>
  ci: Source<CiSignal>
}

export async function signalsPanel({ config, client, fetchImpl = fetch }: { config: SignalsConfig; client: SupabaseClient; fetchImpl?: typeof fetch }): Promise<SignalsPanel> {
  const off = (needs: string[]) => ({ state: 'off' as const, needs })
  const [sentry, posthog, counters, waitlist, ci] = await Promise.all([
    config.sentry ? read(() => readSentry({ config: config.sentry!, fetchImpl }), 'Sentry') : off(['SENTRY_API_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT']),
    config.posthog ? read(() => readPosthog({ config: config.posthog!, fetchImpl }), 'PostHog') : off(['FLV_POSTHOG_API_KEY', 'FLV_POSTHOG_PROJECT_ID']),
    config.kv ? read(() => readCounters({ config: config.kv!, fetchImpl, client }), 'The KV counters') : off(['KV_REST_API_URL', 'KV_REST_API_READ_ONLY_TOKEN']),
    config.kv ? read(() => readWaitlist({ config: config.kv!, fetchImpl }), 'The waitlist') : off(['KV_REST_API_URL', 'KV_REST_API_READ_ONLY_TOKEN']),
    config.github ? read(() => readCi({ config: config.github!, fetchImpl }), 'GitHub Actions') : off(['FLV_GITHUB_TOKEN', 'FLV_GITHUB_REPO']),
  ])
  return { sentry, posthog, counters, waitlist, ci }
}
