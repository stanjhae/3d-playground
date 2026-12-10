import { beforeEach, describe, expect, test, vi } from 'vitest'

const auth = {
  refreshSession: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  onAuthStateChange: vi.fn(),
  getSession: vi.fn(),
}

vi.mock('../auth/supabase-client.ts', () => ({
  getSupabaseClient: () => ({ auth }),
  authConfigured: () => true,
  AUTH_REQUIRED: true,
}))

const { applySession, useSessionStore } = await import('../auth/session-store.ts')
const { call, listOwnedDesigns } = await import('./client.ts')

function signedInAs({ token }: { token: string }) {
  applySession({ session: { access_token: token, user: { id: 'user-a', email: 'a@example.test' } } as never })
}

function respond(status: number, body: unknown = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), { status })
}

describe('API client and an unaccepted session', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useSessionStore.setState({ status: 'loading', account: null, accessToken: null, accountEpoch: 0 })
    signedInAs({ token: 'old' })
  })

  test('a 401 renews the session once and retries with the new token', async () => {
    auth.refreshSession.mockResolvedValue({
      data: { session: { access_token: 'new', user: { id: 'user-a', email: 'a@example.test' } } },
      error: null,
    })
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(respond(401, { error: { code: 'unauthenticated' } }))
      .mockResolvedValueOnce(respond(200, { designs: [] }))

    const result = await listOwnedDesigns({ fetchImpl })

    expect(result).toEqual({ ok: true, data: { designs: [] } })
    expect(fetchImpl.mock.calls[1]?.[1]?.headers?.Authorization).toBe('Bearer new')
    expect(useSessionStore.getState()).toMatchObject({ status: 'signed-in', accessToken: 'new' })
  })

  test('when renewal fails (deleted or revoked account) the session ends', async () => {
    const { AuthApiError } = await import('@supabase/auth-js')
    auth.refreshSession.mockResolvedValue({
      data: { session: null },
      error: new AuthApiError('User from sub claim in JWT does not exist', 403, 'user_not_found'),
    })
    const fetchImpl = vi.fn().mockResolvedValue(respond(401, { error: { code: 'unauthenticated' } }))

    const result = await listOwnedDesigns({ fetchImpl })

    expect(result).toMatchObject({ ok: false, code: 'unauthenticated' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(useSessionStore.getState()).toMatchObject({ status: 'signed-out', account: null })
  })

  test('when renewal cannot reach the auth server the session stays and the call fails as network', async () => {
    const { AuthRetryableFetchError } = await import('@supabase/auth-js')
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) })
    const fetchImpl = vi.fn().mockResolvedValue(respond(401, { error: { code: 'unauthenticated' } }))

    const result = await call({ path: 'designs', method: 'POST', body: {}, fetchImpl })

    expect(result).toMatchObject({ ok: false, code: 'network' })
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(useSessionStore.getState()).toMatchObject({ status: 'signed-in', accessToken: 'old' })
  })

  test('an auth server failure (5xx) while renewing does not sign out either', async () => {
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: { message: 'Bad gateway', status: 502 } })
    const fetchImpl = vi.fn().mockResolvedValue(respond(401, { error: { code: 'unauthenticated' } }))

    const result = await call({ path: 'designs', method: 'POST', body: {}, fetchImpl })

    expect(result).toMatchObject({ ok: false, code: 'network' })
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  test('a 200 that is not JSON (a captive portal, a proxy) is a network failure, not empty data', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('<html>Sign in to Wi-Fi</html>', { status: 200 }))

    const result = await call({ path: 'designs/d1/versions', method: 'POST', body: {}, fetchImpl })

    expect(result).toMatchObject({ ok: false, code: 'network' })
  })

  test('a 204 is still ok with no data', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respond(204))

    expect(await call({ path: 'designs/d1', method: 'DELETE', fetchImpl })).toEqual({ ok: true, data: null })
  })

  test('other errors do not touch the session', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respond(404, { error: { code: 'not_found', message: 'Design not found' } }))

    await listOwnedDesigns({ fetchImpl })

    expect(auth.refreshSession).not.toHaveBeenCalled()
    expect(useSessionStore.getState().status).toBe('signed-in')
  })

  test('a read that fails for a moment is retried; a write is not', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(respond(500, { error: { code: 'internal', message: 'Something went wrong' } }))
      .mockResolvedValueOnce(respond(200, { displayName: 'Ada' }))
    const wait = vi.fn(async () => undefined)

    const read = await call<{ displayName: string }>({ path: 'profile', fetchImpl, wait })
    expect(read).toEqual({ ok: true, data: { displayName: 'Ada' } })
    expect(wait).toHaveBeenCalledTimes(1)

    const failingWrite = vi.fn().mockResolvedValue(respond(500, { error: { code: 'internal', message: 'Something went wrong' } }))
    const write = await call({ path: 'profile', method: 'POST', body: { displayName: 'Ada' }, fetchImpl: failingWrite, wait })
    expect(write).toMatchObject({ ok: false, code: 'internal' })
    expect(failingWrite).toHaveBeenCalledTimes(1)
  })
})
