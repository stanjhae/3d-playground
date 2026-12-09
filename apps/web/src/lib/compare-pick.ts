/**
 * Compare two, signed out (growth review, 6 Dec): a visitor sees the pair
 * and picks before signing in. The pick rides through sign-in in the
 * return path and is recorded once they're back; the server still decides
 * whether it counts (an account, a pair it would show them).
 */

import { matchedPairs } from './flp-api/compare'

export type ComparePick ={ left: string; right: string; chosen: string }

/** A published design's slug: what the share page's URL carries. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/i

/** The pick carried in /vote's search, when it is a whole, well-formed one. */
export function pendingPick({ search }: { search: Record<string, unknown> }): ComparePick | null {
  const { left, right, chosen } = search

  if (typeof left !== 'string' || typeof right !== 'string' || typeof chosen !== 'string') {
    return null
  }

  if (!SLUG.test(left) || !SLUG.test(right) || left === right || (chosen !== left && chosen !== right)) {
    return null
  }

  return { left, right, chosen }
}

/** Where sign-in sends the visitor back to, with their pick. */
export function pickReturnPath({ pick }: { pick: ComparePick }) {
  const query = new URLSearchParams({ mode: 'compare', left: pick.left, right: pick.right, chosen: pick.chosen })

  return `/vote?${query}`
}

/**
 * Signed out there is no account to have seen designs, so the pairs come
 * from the public feed in its order (designs that need votes, newest
 * first), each within one garment where it can be, else one family
 * (`matchedPairs`, as the signed-in pair). `round` steps on to the next
 * pair, for "Show two others", and comes round again after the last.
 */
export function guestPair<T extends { slug: string; garmentId: string }>({ designs, round = 0 }: { designs: readonly T[]; round?: number }) {
  const pairs = matchedPairs({ designs })

  if (pairs.length === 0) {
    return null
  }

  const [left, right] = pairs[round % pairs.length]!
  return { left, right }
}

/** How many different pairs "Show two others" steps through. */
export function guestPairCount({ designs }: { designs: readonly { slug: string; garmentId: string }[] }) {
  return matchedPairs({ designs }).length
}
