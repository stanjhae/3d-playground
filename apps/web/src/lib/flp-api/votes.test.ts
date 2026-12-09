import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../auth/supabase-client.ts', () => ({
  getSupabaseClient: () => null,
  authConfigured: () => true,
  AUTH_REQUIRED: true,
}))

const { useSessionStore } = await import('../auth/session-store.ts')
const { VOTE_RULE, castVote, getVoteState, optimisticVote, pendingVoteLabel, retractVote, voteCountLabel, voteCountsLater } =
  await import('./votes.ts')
const { handleFlpRequest } = await import('./server.ts')

/** Account votes on a published design (V1). */

function respond(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), { status })
}

const SLUG = 'abcdef0123456789'

describe('vote state', () => {
  beforeEach(() => {
    useSessionStore.setState({ status: 'signed-out', account: null, accessToken: null, accountEpoch: 0 })
  })

  test('signed out reads the count without a token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respond(200, { count: 3, voted: false }))

    expect(await getVoteState({ slug: SLUG, fetchImpl })).toEqual({ ok: true, data: { count: 3, voted: false } })
    expect(fetchImpl).toHaveBeenCalledWith(`/api/flp/public/${SLUG}/vote`)
  })

  test('signed out, an unpublished design and an outage read differently', async () => {
    const missing = await getVoteState({ slug: SLUG, fetchImpl: vi.fn().mockResolvedValue(respond(404)) })
    const outage = await getVoteState({ slug: SLUG, fetchImpl: vi.fn().mockResolvedValue(respond(500)) })
    const offline = await getVoteState({ slug: SLUG, fetchImpl: vi.fn().mockRejectedValue(new TypeError('offline')) })

    expect([missing, outage, offline].map((result) => (result.ok ? 'ok' : result.code))).toEqual([
      'not_found',
      'internal',
      'network',
    ])
  })

  test('signed in reads, casts and retracts with the session token', async () => {
    useSessionStore.setState({
      status: 'signed-in',
      account: { userId: 'voter', email: null },
      accessToken: 'token-a',
    })
    const fetchImpl = vi.fn().mockImplementation(async () => respond(200, { count: 1, voted: true }))

    await getVoteState({ slug: SLUG, fetchImpl })
    await castVote({ slug: SLUG, fetchImpl })
    await retractVote({ slug: SLUG, fetchImpl })

    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.headers.Authorization])).toEqual([
      [`/api/flp/public/${SLUG}/vote`, 'GET', 'Bearer token-a'],
      [`/api/flp/public/${SLUG}/vote`, 'POST', 'Bearer token-a'],
      [`/api/flp/public/${SLUG}/vote`, 'DELETE', 'Bearer token-a'],
    ])
  })

  test('casting signed out never reaches the server', async () => {
    const fetchImpl = vi.fn()

    expect(await castVote({ slug: SLUG, fetchImpl })).toMatchObject({ ok: false, code: 'unauthenticated' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('the vote button', () => {
  test('flips voted and moves the count by one, never below zero', () => {
    expect(optimisticVote({ state: { count: 4, voted: false } })).toEqual({ count: 5, voted: true })
    expect(optimisticVote({ state: { count: 5, voted: true } })).toEqual({ count: 4, voted: false })
    expect(optimisticVote({ state: { count: 0, voted: true } })).toEqual({ count: 0, voted: false })
  })

  test('taking back a held vote leaves the count, which never had it', () => {
    expect(optimisticVote({ state: { count: 3, voted: true, countsFrom: '2026-11-17T12:00:00.000Z' } })).toEqual({ count: 3, voted: false, pending: 0 })
  })

  test('a new account’s vote goes beside the count, never into it (tester pass 3)', () => {
    const votesCountFrom = new Date(Date.now() + 20 * 3_600_000).toISOString()

    // The share page used to jump to "1 vote" while Ranking said 0.
    expect(optimisticVote({ state: { count: 0, voted: false, pending: 0, votesCountFrom } })).toEqual({
      count: 0,
      voted: true,
      pending: 1,
      countsFrom: votesCountFrom,
      votesCountFrom,
    })
    expect(optimisticVote({ state: { count: 0, voted: true, pending: 1, countsFrom: votesCountFrom, votesCountFrom } })).toEqual({
      count: 0,
      voted: false,
      pending: 0,
      votesCountFrom,
    })
  })

  test('says held votes next to the count, and nothing when there are none', () => {
    expect(pendingVoteLabel({ pending: 0 })).toBeNull()
    expect(pendingVoteLabel({ pending: 2 })).toBe('+2 pending (counts within 24 h)')
    expect(VOTE_RULE).toMatch(/count once the account is a day old/)
  })

  test('says when a new account\'s vote starts counting, in one short line', () => {
    // Local times, as the voter's day is their own.
    const now = new Date(2026, 10, 16, 12, 0)
    expect(voteCountsLater({ countsFrom: new Date(2026, 10, 17, 9, 30).toISOString(), now })).toBe('Counts on the ranking from tomorrow.')
    expect(voteCountsLater({ countsFrom: new Date(2026, 10, 16, 23, 10).toISOString(), now })).toBe('Counts on the ranking later today.')
  })

  test('names the count', () => {
    expect([0, 1, 2].map((count) => voteCountLabel({ count }))).toEqual(['0 votes', '1 vote', '2 votes'])
  })
})

describe('vote routes before the database', () => {
  const env = { url: 'http://127.0.0.1:1', publishableKey: 'p', secretKey: 's' }

  test('casting from another origin is refused', async () => {
    const response = await handleFlpRequest({
      env,
      request: new Request(`https://flp.example/api/flp/public/${SLUG}/vote`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      }),
    })

    expect(response.status).toBe(403)
  })

  test.each(['POST', 'DELETE'])('%s without a session is 401', async (method) => {
    const response = await handleFlpRequest({
      env,
      request: new Request(`https://flp.example/api/flp/public/${SLUG}/vote`, { method }),
    })

    expect(response.status).toBe(401)
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('unauthenticated')
  })

  test('other methods are not allowed', async () => {
    const response = await handleFlpRequest({
      env,
      request: new Request(`https://flp.example/api/flp/public/${SLUG}/vote`, { method: 'PATCH' }),
    })

    expect(response.status).toBe(405)
  })
})
