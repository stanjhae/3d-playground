import { useSessionStore } from './auth/session-store'
import { getVoteFeed } from './flp-api/votes'

/**
 * The Vote feed's first page, asked for while the page's code is still
 * downloading (P4, 6 Dec).
 *
 * On a throttled phone the feed request waited for the Vote chunk and its
 * 18 small dependencies, then for React to mount, so the first picture
 * (Vote's largest paint) started about 2.1 s in, for an LCP of 2.5 s. The
 * route's loader starts it as soon as the session is known, and the feed
 * takes that answer instead of asking again, if it is still the right one:
 * the same account (`accountEpoch` and status), unfiltered, and fresh.
 */

type Prefetched = {
  epoch: number
  status: string
  at: number
  result: ReturnType<typeof getVoteFeed>
}

/** Older than this, the feed asks again: votes may have moved it. */
export const PREFETCH_MAX_AGE_MS = 15_000

let prefetched: Prefetched | null = null

/** Starts the unfiltered first page for this session, unless one is already waiting. */
export function prefetchVoteFeed({ now = Date.now(), read = getVoteFeed }: { now?: number; read?: typeof getVoteFeed } = {}) {
  const { status, accountEpoch } = useSessionStore.getState()

  if (status === 'loading') {
    return
  }

  if (prefetched && prefetched.epoch === accountEpoch && prefetched.status === status && now - prefetched.at < PREFETCH_MAX_AGE_MS) {
    return
  }

  prefetched = { epoch: accountEpoch, status, at: now, result: read({ garmentId: null }) }
}

/**
 * The prefetched first page, once, if it matches what the feed is about to
 * ask for; otherwise null and the feed asks itself.
 */
export function takePrefetchedVoteFeed({ garmentId, now = Date.now() }: { garmentId: string | null; now?: number }) {
  const waiting = prefetched
  prefetched = null

  if (!waiting || garmentId !== null || now - waiting.at >= PREFETCH_MAX_AGE_MS) {
    return null
  }

  const { status, accountEpoch } = useSessionStore.getState()
  return waiting.epoch === accountEpoch && waiting.status === status ? waiting.result : null
}
