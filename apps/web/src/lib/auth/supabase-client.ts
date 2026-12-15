import { AuthClient, type GoTrueClient } from '@supabase/auth-js'

import { AUTH_STORAGE_KEY } from './storage-key'

/**
 * Browser Supabase client. Only the public URL and publishable key are
 * read here; service-role credentials live on the server (F08 #143).
 * Local values come from `supabase start` (see .env.example).
 */

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as
  | string
  | undefined

export { AUTH_STORAGE_KEY }

/**
 * The studio requires a session wherever Supabase is configured (PRD:
 * Create opens email entry). `VITE_FLP_REQUIRE_AUTH=false` opts out, e.g.
 * for a guest-only demo build. See docs/auth.md.
 */
export const AUTH_REQUIRED =
  Boolean(url && publishableKey) && import.meta.env.VITE_FLP_REQUIRE_AUTH !== 'false'

/**
 * The browser only signs in and holds a session: data goes through /api
 * with the access token. So it carries Supabase's auth client alone, not
 * the whole supabase-js client with Postgres, Realtime and Storage, which
 * the landing would download for nothing (about 32 KiB gzip, P4).
 */
export type BrowserSupabase = { auth: GoTrueClient }

/** As supabase-js 2.118 sends it, so the auth server's logs read the same. */
const CLIENT_INFO = 'supabase-js/2.118.0; runtime=web'

let client: BrowserSupabase | null = null

function withTrailingSlash(value: string) {
  return value.endsWith('/') ? value : `${value}/`
}

export function authConfigured() {
  return Boolean(url && publishableKey)
}

export function getSupabaseClient(): BrowserSupabase | null {
  if (!authConfigured()) {
    return null
  }

  // What createClient(url, key, { auth }) builds for `client.auth`.
  client ??= {
    auth: new AuthClient({
      url: new URL('auth/v1', withTrailingSlash((url as string).trim())).href,
      headers: {
        Authorization: `Bearer ${publishableKey as string}`,
        apikey: publishableKey as string,
        'X-Client-Info': CLIENT_INFO,
      },
      storageKey: AUTH_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'implicit',
      hasCustomAuthorizationHeader: false,
    }),
  }

  return client
}
