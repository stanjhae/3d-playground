import {
  ERROR_REPORT_LIMITS,
  describeError,
  parseDsn,
  parseErrorReport,
  scrubRoute,
  sentryEnvelope,
  type ErrorReport,
} from './error-report.ts'
import { type PublicLimiter, refusal, sharedLimiter } from './rate-limit.ts'

/**
 * The server half of error reporting (O1): `POST /api/errors` takes the
 * browser's reports, and {@link withErrorReporting} wraps each API
 * function. Both forward to Sentry only when `SENTRY_DSN` is set.
 */

type Env = Record<string, string | undefined>
type Fetch = typeof fetch

const FORWARD_TIMEOUT_MS = 2000

function processEnv(): Env {
  return (globalThis as { process?: { env?: Env } }).process?.env ?? {}
}

/** The build a report belongs to: Vercel's commit, else `local`. */
export function releaseName({ env }: { env: Env }) {
  return env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || 'local'
}

/** `production`, `preview` (staging) or `development`. */
export function environmentName({ env }: { env: Env }) {
  return env.VERCEL_ENV || 'development'
}

/**
 * Sends one report to Sentry. Never throws and gives up after 2 s: a
 * broken tracker must not break the request it is reporting on.
 */
export async function forwardErrorReport({
  report,
  env = processEnv(),
  fetchImpl = fetch,
}: {
  report: ErrorReport
  env?: Env
  fetchImpl?: Fetch
}) {
  const dsn = parseDsn({ dsn: env.SENTRY_DSN })

  if (!dsn) {
    return false
  }

  try {
    const response = await fetchImpl(dsn.envelopeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body: sentryEnvelope({
        report,
        dsn,
        release: releaseName({ env }),
        environment: environmentName({ env }),
        eventId: crypto.randomUUID().replaceAll('-', ''),
      }),
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    })

    return response.ok
  } catch {
    return false
  }
}

/**
 * The DSN in a Sentry envelope's first line, when it is this site's own
 * project; null for anything else, so the tunnel can't be used to send to
 * someone else's Sentry.
 */
export function envelopeTarget({ body, env }: { body: Uint8Array; env: Env }) {
  const own = parseDsn({ dsn: env.SENTRY_DSN })
  const end = body.indexOf(10)
  let header: unknown

  try {
    header = JSON.parse(new TextDecoder().decode(end === -1 ? body : body.subarray(0, end)))
  } catch {
    return null
  }

  const dsn = parseDsn({ dsn: (header as { dsn?: unknown } | null)?.dsn as string | undefined })
  return own && dsn && dsn.envelopeUrl === own.envelopeUrl && dsn.publicKey === own.publicKey ? own : null
}

/**
 * One envelope from the Sentry SDK, passed on as it is. The SDK scrubbed
 * it before sending (src/lib/sentry.ts). Sentry's own rate limit answer is
 * passed back so the SDK backs off.
 */
async function forwardEnvelope({ request, env, fetchImpl }: { request: Request; env: Env; fetchImpl: Fetch }) {
  const noStore = { 'Cache-Control': 'no-store' }
  const body = new Uint8Array(await request.arrayBuffer())

  if (body.byteLength > ERROR_REPORT_LIMITS.envelopeBytes) {
    return Response.json({ error: 'Report is too large' }, { status: 413, headers: noStore })
  }

  if (!parseDsn({ dsn: env.SENTRY_DSN })) {
    return new Response(null, { status: 202, headers: noStore })
  }

  const target = envelopeTarget({ body, env })

  if (!target) {
    return Response.json({ error: 'Report could not be read' }, { status: 400, headers: noStore })
  }

  try {
    const response = await fetchImpl(target.envelopeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      body,
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    })

    if (response.status === 429) {
      const headers = new Headers(noStore)
      for (const name of ['Retry-After', 'X-Sentry-Rate-Limits']) {
        const value = response.headers.get(name)
        if (value) headers.set(name, value)
      }
      return new Response(null, { status: 429, headers })
    }
  } catch {
    // A broken tracker must not show up as a broken page.
  }

  return new Response(null, { status: 202, headers: noStore })
}

/**
 * `POST /api/errors`: one browser report (JSON, from the small reporter),
 * or one Sentry envelope (from the SDK's `tunnel`). Answers 202 whether
 * or not it was forwarded, so the page learns nothing about the tracker.
 */
export async function handleErrorsRequest({
  request,
  env = processEnv(),
  fetchImpl = fetch,
  limiter = sharedLimiter,
}: {
  request: Request
  env?: Env
  fetchImpl?: Fetch
  limiter?: PublicLimiter
}) {
  const noStore = { 'Cache-Control': 'no-store' }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Not found' }, { status: 404, headers: noStore })
  }

  const origin = request.headers.get('origin')

  if (origin !== null && origin !== new URL(request.url).origin) {
    return Response.json({ error: 'Cross-origin reports are not accepted' }, { status: 403, headers: noStore })
  }

  // The small reporter sends JSON; the SDK sends an envelope as text/plain.
  const isReport = (request.headers.get('content-type') ?? '').startsWith('application/json')
  const decision = await limiter({ request, bucket: isReport ? 'errors' : 'sentry' })

  if (!decision.allowed) {
    return refusal({
      decision,
      limitedBody: { error: 'Too many reports' },
      unavailableBody: { error: 'Reports are not being accepted right now' },
    })
  }

  if (!isReport) {
    return forwardEnvelope({ request, env, fetchImpl })
  }

  const body = await request.text()

  if (body.length > ERROR_REPORT_LIMITS.bodyBytes) {
    return Response.json({ error: 'Report is too large' }, { status: 413, headers: noStore })
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(body)
  } catch {
    return Response.json({ error: 'Report could not be read' }, { status: 400, headers: noStore })
  }

  const report = parseErrorReport({ body: parsed })

  // Only the browser reports through here; API errors are sent directly.
  if (!report || report.source !== 'browser') {
    return Response.json({ error: 'Report could not be read' }, { status: 400, headers: noStore })
  }

  await forwardErrorReport({ report, env, fetchImpl })

  return new Response(null, { status: 202, headers: noStore })
}

type Handler = (request: Request) => Response | Promise<Response>

/**
 * Wraps an API function: a throw becomes a reported 500, and a 5xx the
 * handler returned itself (its own caught failures) is reported too.
 * The report is awaited, because Vercel may freeze the function as soon
 * as the response is returned.
 */
export function withErrorReporting(
  handler: Handler,
  { env, fetchImpl }: { env?: Env; fetchImpl?: Fetch } = {},
): Handler {
  return async (request: Request) => {
    const route = scrubRoute({ path: new URL(request.url).pathname })

    try {
      const response = await handler(request)

      if (response.status >= 500) {
        await forwardErrorReport({
          report: {
            source: 'api',
            type: 'ServerErrorResponse',
            message: `${request.method} ${route} answered ${response.status}`,
            route,
            mechanism: 'api-response',
          },
          env,
          fetchImpl,
        })
      }

      return response
    } catch (error) {
      const described = describeError({ error })
      const report = parseErrorReport({ body: { ...described, source: 'api', route, mechanism: 'api' } })

      if (report) {
        await forwardErrorReport({ report, env, fetchImpl })
      }

      return Response.json(
        { error: { code: 'internal', message: 'Something went wrong' } },
        { status: 500, headers: { 'Cache-Control': 'no-store' } },
      )
    }
  }
}
