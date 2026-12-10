import { afterEach, describe, expect, test, vi } from 'vitest'

import type { PublicLimiter } from '../rate-limit'
import { authOutage, handleFlpRequest } from './server'

/**
 * An Auth outage is not a sign-out (tech pass, Dec 2026): a token Auth
 * couldn't check is a 503, so the browser keeps its session; a token Auth
 * refuses is still a 401. Without a database: `fetch` stands in for Auth
 * and PostgREST.
 */

const ENV = { url: 'https://db.example', publishableKey: 'pk', secretKey: 'sk' }
const USER_ID = '00000000-0000-4000-8000-0000000000aa'
const allow: PublicLimiter = async () => ({ allowed: true })

type Route = (url: URL, init?: RequestInit) => Response | Promise<Response>

function stubFetch({ auth, rest = () => Response.json(null, { status: 201 }) }: { auth: Route; rest?: Route }) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    return url.pathname.startsWith('/auth/v1/') ? auth(url, init) : rest(url, init)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function signedIn({ path, method = 'GET', body }: { path: string; method?: string; body?: unknown }) {
  return new Request(`https://flp.example/api/flp/${path}`, {
    method,
    headers: { Authorization: 'Bearer token-a', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('an Auth outage', () => {
  test.each([
    ['unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['a 502', () => new Response('<html>Bad gateway</html>', { status: 502 })],
    ['a 500 with JSON', () => Response.json({ code: 500, msg: 'unexpected' }, { status: 500 })],
  ])('(%s) is a 503 the browser retries, not a 401 that signs it out', async (_label, auth) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stubFetch({ auth })

    for (const request of [
      signedIn({ path: 'designs' }),
      signedIn({ path: 'public/compare' }),
      signedIn({ path: 'public/abcdef0123456789/vote', method: 'POST' }),
    ]) {
      const response = await handleFlpRequest({ env: ENV, request, limiter: allow })

      expect(response.status, request.url).toBe(503)
      expect(response.headers.get('retry-after')).toBe('30')
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await errorCode(response)).toBe('unavailable')
    }
  })

  test('a read anyone may make answers as signed out instead', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = stubFetch({
      auth: () => Promise.reject(new TypeError('fetch failed')),
      rest: () => Response.json([]),
    })
    const response = await handleFlpRequest({ env: ENV, request: signedIn({ path: 'public/feed' }), limiter: allow })

    expect(response.status).not.toBe(503)
    const feed = fetchMock.mock.calls.find(([input]) => String(input).includes('/rpc/flp_vote_feed'))
    expect(JSON.parse(String(feed?.[1]?.body))).toMatchObject({ p_viewer_id: null })
  })

  test('a token Auth refuses is still a 401', async () => {
    stubFetch({ auth: () => Response.json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, { status: 403 }) })
    const response = await handleFlpRequest({ env: ENV, request: signedIn({ path: 'designs' }), limiter: allow })

    expect(response.status).toBe(401)
    expect(await errorCode(response)).toBe('unauthenticated')
  })

  test('only a failure that says nothing about the token counts', () => {
    expect(authOutage({ error: { name: 'AuthRetryableFetchError', status: 0 } })).toBe(true)
    expect(authOutage({ error: { name: 'AuthUnknownError' } })).toBe(true)
    expect(authOutage({ error: { name: 'AuthApiError', status: 503 } })).toBe(true)
    expect(authOutage({ error: { name: 'AuthApiError', status: 401 } })).toBe(false)
    expect(authOutage({ error: { name: 'AuthApiError', status: 403 } })).toBe(false)
    expect(authOutage({ error: { name: 'AuthSessionMissingError', status: 400 } })).toBe(false)
  })
})

describe('Compare two', () => {
  test.each(['POST'])('%s takes from the account’s vote limit before anything is read or stored', async (method) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = stubFetch({
      auth: () => Response.json({ id: USER_ID, aud: 'authenticated', email: 'picker@example.com' }),
      // The limiter says wait 7 s; the refusal log takes anything.
      rest: (url) =>
        url.pathname === '/rest/v1/rpc/flp_take_token' ? Response.json(7) : Response.json(null, { status: 201 }),
    })
    const response = await handleFlpRequest({
      env: ENV,
      request: signedIn({
        path: 'public/compare',
        method,
        ...(method === 'POST' ? { body: { left: 'a', right: 'b', chosen: 'a' } } : {}),
      }),
      limiter: allow,
    })

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('7')
    expect(await errorCode(response)).toBe('rate_limited')

    const asked = fetchMock.mock.calls.map(([input]) => new URL(String(input instanceof Request ? input.url : input)).pathname)
    const limit = fetchMock.mock.calls.find(([input]) => String(input).includes('/rpc/flp_take_token'))

    expect(JSON.parse(String(limit?.[1]?.body))).toMatchObject({ p_owner_id: USER_ID, p_bucket: 'vote' })
    expect(asked).not.toContain('/rest/v1/rpc/flp_vote_feed')
    expect(asked).not.toContain('/rest/v1/publication_comparisons')
    expect(asked).not.toContain('/rest/v1/publication_impressions')
  })
})
