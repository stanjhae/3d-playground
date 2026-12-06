/**
 * Compare two, signed out (growth review, 6 Dec): a visitor sees the pair
 * and picks before signing in. The pick rides through sign-in in the
 * return path and is recorded once they're back; the server still decides
 * whether it counts (an account, a pair it would show them).
 */

export type ComparePick = { left: string; right: string; chosen: string }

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
 * Signed out there is no account to have seen designs, so the pair is the
 * first two of the public feed: designs that need votes, newest first.
 * `round` steps on to the next two, for "Show two others".
 */
export function guestPair<T extends { slug: string }>({ designs, round = 0 }: { designs: readonly T[]; round?: number }) {
  if (designs.length < 2) {
    return null
  }

  const start = (round * 2) % designs.length
  const left = designs[start]!
  const right = designs[(start + 1) % designs.length]!

  return left.slug === right.slug ? null : { left, right }
}
