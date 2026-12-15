import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useSessionStore } from './auth/session-store'
import type { getVoteFeed } from './flp-api/votes'
import { PREFETCH_MAX_AGE_MS, prefetchVoteFeed, takePrefetchedVoteFeed } from './vote-feed-prefetch'

type Read = typeof getVoteFeed

function fakeRead() {
  const calls: Array<Parameters<Read>[0]> = []
  const read = ((options: Parameters<Read>[0]) => {
    calls.push(options)
    return Promise.resolve({ ok: true, data: { designs: [], next: null } })
  }) as unknown as Read
  return { read, calls }
}

const initial = useSessionStore.getState()

beforeEach(() => {
  useSessionStore.setState({ status: 'signed-out', accountEpoch: 1 })
  // Drop anything an earlier test left waiting.
  takePrefetchedVoteFeed({ garmentId: null })
})

afterEach(() => {
  useSessionStore.setState(initial, true)
})

describe('vote feed prefetch', () => {
  test('hands the feed the first page it asked for, once', () => {
    const { read, calls } = fakeRead()
    prefetchVoteFeed({ now: 1_000, read })
    expect(calls).toEqual([{ garmentId: null }])

    expect(takePrefetchedVoteFeed({ garmentId: null, now: 2_000 })).not.toBeNull()
    expect(takePrefetchedVoteFeed({ garmentId: null, now: 2_000 })).toBeNull()
  })

  test('waits while the session is still loading', () => {
    useSessionStore.setState({ status: 'loading' })
    const { read, calls } = fakeRead()
    prefetchVoteFeed({ now: 1_000, read })
    expect(calls).toEqual([])
    expect(takePrefetchedVoteFeed({ garmentId: null, now: 1_000 })).toBeNull()
  })

  test('asks once for the same session', () => {
    const { read, calls } = fakeRead()
    prefetchVoteFeed({ now: 1_000, read })
    prefetchVoteFeed({ now: 1_500, read })
    expect(calls).toHaveLength(1)
  })

  test('is not used for a filtered feed, another account or when stale', () => {
    const { read } = fakeRead()

    prefetchVoteFeed({ now: 1_000, read })
    expect(takePrefetchedVoteFeed({ garmentId: 'hoodie', now: 1_000 })).toBeNull()

    prefetchVoteFeed({ now: 1_000, read })
    useSessionStore.setState({ status: 'signed-in', accountEpoch: 2 })
    expect(takePrefetchedVoteFeed({ garmentId: null, now: 1_000 })).toBeNull()

    prefetchVoteFeed({ now: 1_000, read })
    expect(takePrefetchedVoteFeed({ garmentId: null, now: 1_000 + PREFETCH_MAX_AGE_MS })).toBeNull()
  })

  test('a visitor takes the boot script’s request instead of asking again', async () => {
    const response = Promise.resolve(new Response(JSON.stringify({ designs: [], next: null })))
    const { read, calls } = fakeRead()
    prefetchVoteFeed({ now: 1_000, read, boot: () => ({ at: 900, response }) })

    expect(calls).toHaveLength(1)
    expect(calls[0]!.garmentId).toBeNull()
    expect(await calls[0]!.fetchImpl!('/api/flp/public/feed')).toBe(await response)
  })

  test('a signed-in viewer, or a stale boot request, asks itself', () => {
    const boot = vi.fn(() => ({ at: 0, response: Promise.resolve(new Response('{}')) }))
    const { read, calls } = fakeRead()

    useSessionStore.setState({ status: 'signed-in', accountEpoch: 2 })
    prefetchVoteFeed({ now: 1_000, read, boot })
    expect(boot).not.toHaveBeenCalled()
    expect(calls[0]!.fetchImpl).toBeUndefined()
    takePrefetchedVoteFeed({ garmentId: null, now: 1_000 })

    useSessionStore.setState({ status: 'signed-out', accountEpoch: 3 })
    prefetchVoteFeed({ now: PREFETCH_MAX_AGE_MS + 1, read, boot })
    expect(boot).toHaveBeenCalledTimes(1)
    expect(calls[1]!.fetchImpl).toBeUndefined()
  })
})
