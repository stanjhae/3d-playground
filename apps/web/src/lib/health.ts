import packageJson from '../../package.json' with { type: 'json' }
import { environmentName, releaseName } from './error-tunnel.ts'

/**
 * `GET /api/health` (O1): which build is live and whether it can reach
 * its Supabase project. The check is Supabase Auth's own health route,
 * which touches no table, so the synthetic check (every 15 minutes) costs
 * nothing that matters. Never cached.
 */

type Env = Record<string, string | undefined>

export type SupabaseHealth = 'ok' | 'unreachable' | 'not_configured'

const SUPABASE_TIMEOUT_MS = 3000

/**
 * The feature flags this deployment runs with, as on or off, for the admin's
 * read-only flag panel. Nothing new is revealed: the `VITE_` ones are baked
 * into the public bundle, and whether a server feature exists can be seen
 * by calling it. The values themselves (keys, limits) are never sent.
 *
 * Each flag is read the way the code that uses it reads it: most are on
 * only when `'true'`; a few are on unless `'false'`; request limits are on
 * anywhere on Vercel or with `FLP_REQUEST_LIMITS=on`.
 */
const onWhenTrue = (value: string | undefined) => value === 'true'
const onUnlessFalse = (value: string | undefined) => value !== 'false'

export const HEALTH_FLAG_RULES = {
  // Server
  FLP_AI_ASSIST: (env: Env) => onWhenTrue(env.FLP_AI_ASSIST),
  FLP_COMMUNITY: (env: Env) => onWhenTrue(env.FLP_COMMUNITY),
  FLP_REQUEST_LIMITS: (env: Env) => Boolean(env.VERCEL_ENV) || env.FLP_REQUEST_LIMITS === 'on',
  // Browser build
  VITE_AI_ASSIST: (env: Env) => onWhenTrue(env.VITE_AI_ASSIST),
  VITE_COMMUNITY: (env: Env) => onWhenTrue(env.VITE_COMMUNITY),
  VITE_FLP_REQUIRE_AUTH: (env: Env) => onUnlessFalse(env.VITE_FLP_REQUIRE_AUTH),
  VITE_FLP_MOOD_BOARD: (env: Env) => onWhenTrue(env.VITE_FLP_MOOD_BOARD),
  VITE_FLP_TRIMS: (env: Env) => onWhenTrue(env.VITE_FLP_TRIMS),
  VITE_FLP_PATTERN_BUILD: (env: Env) => onWhenTrue(env.VITE_FLP_PATTERN_BUILD),
  VITE_FLP_PATTERN_IMPORT: (env: Env) => onWhenTrue(env.VITE_FLP_PATTERN_IMPORT),
  VITE_FLP_CONCEPT: (env: Env) => onWhenTrue(env.VITE_FLP_CONCEPT),
  VITE_FLP_BUY_INTENT: (env: Env) => onWhenTrue(env.VITE_FLP_BUY_INTENT),
  VITE_FLP_MATCHUPS: (env: Env) => onWhenTrue(env.VITE_FLP_MATCHUPS),
  VITE_FLP_SKETCH: (env: Env) => onWhenTrue(env.VITE_FLP_SKETCH),
  VITE_FLP_PAPER_CAPTURE: (env: Env) => onWhenTrue(env.VITE_FLP_PAPER_CAPTURE),
  VITE_FLP_SHOOT: (env: Env) => onWhenTrue(env.VITE_FLP_SHOOT),
  VITE_FLP_LANDING_DEMO: (env: Env) => onWhenTrue(env.VITE_FLP_LANDING_DEMO),
  VITE_FLP_STRAIN_MAP: (env: Env) => onWhenTrue(env.VITE_FLP_STRAIN_MAP),
  VITE_FLP_FIGURE_DRAPE: (env: Env) => onUnlessFalse(env.VITE_FLP_FIGURE_DRAPE),
  VITE_SHAPE_ALL_GARMENTS: (env: Env) => onWhenTrue(env.VITE_SHAPE_ALL_GARMENTS),
  VITE_FABRIC_IMPORT: (env: Env) => onWhenTrue(env.VITE_FABRIC_IMPORT),
} as const

export const HEALTH_FLAGS = Object.keys(HEALTH_FLAG_RULES) as (keyof typeof HEALTH_FLAG_RULES)[]

export type HealthFlags = Record<keyof typeof HEALTH_FLAG_RULES, boolean>

export function healthFlags({ env }: { env: Env }): HealthFlags {
  return Object.fromEntries(HEALTH_FLAGS.map((key) => [key, HEALTH_FLAG_RULES[key](env)])) as HealthFlags
}

export async function checkSupabase({
  env,
  fetchImpl = fetch,
}: {
  env: Env
  fetchImpl?: typeof fetch
}): Promise<SupabaseHealth> {
  const url = env.SUPABASE_URL?.replace(/\/+$/, '')
  const key = env.SUPABASE_PUBLISHABLE_KEY

  if (!url || !key) {
    return 'not_configured'
  }

  try {
    const response = await fetchImpl(`${url}/auth/v1/health`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    })

    return response.ok ? 'ok' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}

export async function handleHealthRequest({
  request,
  env = (globalThis as { process?: { env?: Env } }).process?.env ?? {},
  fetchImpl = fetch,
}: {
  request: Request
  env?: Env
  fetchImpl?: typeof fetch
}) {
  const headers = { 'Cache-Control': 'no-store' }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json({ error: 'Not found' }, { status: 404, headers })
  }

  const supabase = await checkSupabase({ env, fetchImpl })
  // A deploy without Supabase (local, CI) is healthy as far as it goes;
  // one that has it configured but can't reach it is not.
  const ok = supabase !== 'unreachable'

  return Response.json(
    {
      ok,
      version: packageJson.version,
      commit: releaseName({ env }),
      environment: environmentName({ env }),
      supabase,
      errorTracking: env.SENTRY_DSN ? 'on' : 'off',
      flags: healthFlags({ env }),
    },
    { status: ok ? 200 : 503, headers },
  )
}
