import { afterEach, beforeEach, describe, expect, test } from 'vitest'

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
})
