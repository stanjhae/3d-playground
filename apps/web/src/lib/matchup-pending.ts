import type { MatchupSideKey } from './flp-api/matchups.ts'

/**
 * A signed-out visitor taps a design on a matchup: picking needs an account,
 * so the tap is remembered for this tab, they sign in, and the page sends
 * the pick when they come back. One pick waits at a time, for one matchup,
 * and only for a while, so an old tap never turns into a surprise pick.
 */

const KEY = 'flp-matchup-pending-pick'

/** A remembered tap older than this is dropped (a sign-in by email code takes a few minutes). */
export const PENDING_PICK_MS = 30 * 60 * 1000

type Stored = { slug?: unknown; side?: unknown; at?: unknown }

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function rememberPendingPick({
  storage,
  slug,
  side,
  now = Date.now(),
}: {
  storage: StorageLike | null
  slug: string
  side: MatchupSideKey
  now?: number
}) {
  try {
    storage?.setItem(KEY, JSON.stringify({ slug, side, at: now }))
  } catch {
    // Storage full or blocked: they pick again after signing in.
  }
}

/** The side tapped on this matchup before signing in, once; null when none is waiting. */
export function takePendingPick({
  storage,
  slug,
  now = Date.now(),
}: {
  storage: StorageLike | null
  slug: string
  now?: number
}): MatchupSideKey | null {
  let raw: string | null

  try {
    raw = storage?.getItem(KEY) ?? null
  } catch {
    return null
  }

  if (!raw) {
    return null
  }

  let parsed: Stored | null

  try {
    parsed = JSON.parse(raw) as Stored | null
  } catch {
    parsed = null
  }

  if (parsed?.slug !== slug) {
    // Another matchup's tap stays for that page, unless it is too old to keep.
    if (!parsed || typeof parsed.at !== 'number' || now - parsed.at > PENDING_PICK_MS) {
      storage?.removeItem(KEY)
    }

    return null
  }

  storage?.removeItem(KEY)
  const fresh = typeof parsed.at === 'number' && now - parsed.at <= PENDING_PICK_MS && now >= parsed.at
  return fresh && (parsed.side === 'left' || parsed.side === 'right') ? parsed.side : null
}
