import { parseDsn, scrubRoute, scrubText } from './error-report.ts'

/**
 * The Sentry SDK's settings and scrubbing (O1, docs/alerts.md), kept apart
 * from the SDK itself so the entry point can read them without loading
 * it. `sentry.ts` loads the SDK in its own chunk.
 *
 * Everything goes through this site's `/api/errors` (`tunnel`), so the
 * Content-Security-Policy needs no Sentry host, ad blockers don't drop
 * reports, and Sentry only ever sees Vercel's address. Before anything
 * leaves the page, URLs lose their identifiers and query strings and
 * messages lose emails, tokens and IDs, as the small reporter does.
 */

export const SENTRY_TUNNEL = '/api/errors'

type Env = Record<string, string | boolean | undefined>

/** The browser's DSN, or null when Sentry is off for this build. */
export function sentryDsn({ env }: { env: Env }) {
  const dsn = typeof env.VITE_SENTRY_DSN === 'string' ? env.VITE_SENTRY_DSN.trim() : ''
  return env.PROD === true && parseDsn({ dsn }) ? dsn : null
}

/** A URL's path with its identifiers replaced; keeps the host for other sites. */
export function scrubUrl(url: string) {
  try {
    const parsed = new URL(url, 'https://site.invalid')
    const path = scrubRoute({ path: parsed.pathname })
    return parsed.host === 'site.invalid' || parsed.origin === globalThis.location?.origin ? path : `${parsed.origin}${path}`
  } catch {
    return scrubText({ text: url })
  }
}

type Scrubbable = {
  message?: string
  transaction?: string
  request?: { url?: string; query_string?: unknown; cookies?: unknown; headers?: Record<string, string> }
  exception?: { values?: { value?: string }[] }
  breadcrumbs?: { message?: string; data?: Record<string, unknown> }[]
  spans?: { description?: string; data?: Record<string, unknown> }[]
  user?: unknown
}

/** Strips what could identify a person or a design from an event, in place. */
export function scrubEvent<T extends Scrubbable>(event: T): T {
  if (event.message) event.message = scrubText({ text: event.message })
  if (event.transaction?.startsWith('/')) event.transaction = scrubRoute({ path: event.transaction })

  if (event.request) {
    if (event.request.url) event.request.url = scrubUrl(event.request.url)
    delete event.request.query_string
    delete event.request.cookies
    if (event.request.headers) event.request.headers = { 'User-Agent': event.request.headers['User-Agent'] ?? '' }
  }

  for (const value of event.exception?.values ?? []) {
    if (value.value) value.value = scrubText({ text: value.value })
  }

  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = scrubText({ text: crumb.message })
    if (crumb.data) scrubData(crumb.data)
  }

  for (const span of event.spans ?? []) {
    if (span.description) span.description = scrubText({ text: scrubDescription(span.description) })
    if (span.data) scrubData(span.data)
  }

  delete event.user
  return event
}

/** `GET https://x/api/flp/designs/abc?x=1` → `GET https://x/api/flp/designs/:id`. */
function scrubDescription(description: string) {
  return description.replace(/(^|\s)((?:https?:\/\/|\/)\S*)/g, (_match, space: string, url: string) => `${space}${scrubUrl(url)}`)
}

function scrubValue({ key, value }: { key: string; value: string }) {
  return /url|href|from|to|path|target/i.test(key) && /^(https?:\/\/|\/)/.test(value) ? scrubUrl(value) : scrubText({ text: value })
}

function scrubData(data: Record<string, unknown>) {
  for (const [key, value] of Object.entries(data)) {
    if (typeof value !== 'string') continue
    data[key] = scrubValue({ key, value })
  }
}

/** A span as the SDK streams it (`StreamedSpanJSON`): attributes are plain values or `{ value }`. */
type StreamedSpanLike = { name?: string; attributes?: Record<string, unknown> }

/**
 * Strips identifiers from a span before it leaves (`beforeSendSpan`). With
 * span streaming, the SDK's default, spans skip `beforeSendTransaction`, so
 * without this a fetch span carried its raw URL in its name and in
 * `url.full` / `url.path` (beta audit P2-3: share slugs, and design ids and
 * handles when signed in).
 */
export function scrubSpan<T extends StreamedSpanLike>(span: T): T {
  if (span.name) span.name = scrubText({ text: scrubDescription(span.name) })

  const attributes = span.attributes ?? {}

  for (const [key, raw] of Object.entries(attributes)) {
    if (typeof raw === 'string') {
      attributes[key] = scrubValue({ key, value: raw })
    } else if (raw && typeof raw === 'object' && typeof (raw as { value?: unknown }).value === 'string') {
      const holder = raw as { value: string }
      holder.value = scrubValue({ key, value: holder.value })
    }
  }

  return span
}

/**
 * Spans not worth their weight: one per file the page loads (`resource.*`)
 * made a sampled page load's upload 50 to 170 KB from the visitor's
 * connection, and said nothing Web Vitals don't.
 */
export const IGNORE_SPANS = [{ op: /^resource\./ }]

/** Noise that says nothing about this site's code, as the small reporter skips. */
export const IGNORE_ERRORS = [/^Script error\.?$/, /ResizeObserver loop/, /^AbortError/]

/** The options for `Sentry.init`, less the integrations, which need the SDK. */
export function sentryOptions({
  dsn,
  env,
  replay,
}: {
  dsn: string
  env: Env
  /** Record a replay around an error. Off when the browser asks not to be tracked. */
  replay: boolean
}) {
  return {
    dsn,
    tunnel: SENTRY_TUNNEL,
    release: typeof env.VITE_SENTRY_RELEASE === 'string' ? env.VITE_SENTRY_RELEASE : undefined,
    environment: typeof env.VITE_SENTRY_ENVIRONMENT === 'string' ? env.VITE_SENTRY_ENVIRONMENT : 'production',
    // No user, cookies, headers, bodies or query strings (SDK 11's defaults collect them).
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false },
    // A tenth of page loads and navigations; every trace is too many for the free plan.
    tracesSampleRate: 0.1,
    // Trace headers only on this site's own API, never on Supabase or PostHog.
    tracePropagationTargets: [/^\/api\//],
    // No replay of ordinary visits; a replay only of the moments around an error.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: replay ? 1 : 0,
    ignoreErrors: IGNORE_ERRORS,
    denyUrls: [/^(chrome|moz|safari(-web)?)-extension:\/\//],
    beforeSend: <T extends Scrubbable>(event: T) => scrubEvent(event),
    // Spans stream (the SDK's default), so they are scrubbed one by one, not as a transaction.
    beforeSendSpan: <T extends StreamedSpanLike>(span: T) => scrubSpan(span),
    ignoreSpans: IGNORE_SPANS,
    beforeBreadcrumb: <T extends { category?: string }>(crumb: T) => (crumb.category === 'console' ? null : crumb),
  }
}

