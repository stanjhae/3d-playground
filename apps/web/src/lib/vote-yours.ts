import { JOINS_RANKING_WITH, isRanked } from './ranking-rule'

/**
 * Vote's "Yours" row (client clip 15, 11 Dec): a published design seemed to
 * vanish because the feed leaves your own designs out, Ranking lists a
 * design only after its first counted vote or matchup, and a first publish is
 * link-only. Each of your live designs says where it is and why.
 */

export type OwnDesignState = {
  /** In Vote (published to everyone), not link-only. */
  listed: boolean
  /** All three pictures made: until then it is on no list. */
  ready: boolean
  /** Counted votes. */
  votes: number
  /** Counted head-to-head picks, when the server could read them. */
  picks?: { won: number; lost: number }
}

export const YOURS_COPY = {
  heading: 'Yours',
  intro: 'Your live designs. You can’t vote on your own, so they aren’t in the list below.',
  linkOnly: 'Link only: not in Vote, so it can’t get votes.',
  linkOnlyAction: 'Put it in Vote from My Studio.',
  notReady: 'Its pictures are still being made. It joins Vote when they are ready.',
  waiting: `In Vote. It joins Ranking with ${JOINS_RANKING_WITH}.`,
  ranked: 'In Vote and Ranking.',
} as const

/** Where one of your designs is, in one line. */
export function ownDesignNote({ listed, ready, votes, picks }: OwnDesignState) {
  if (!listed) {
    return YOURS_COPY.linkOnly
  }

  if (!ready) {
    return YOURS_COPY.notReady
  }

  // The rule Ranking itself uses (`ranking-rule.ts`).
  return isRanked({ votes, picks }) ? YOURS_COPY.ranked : YOURS_COPY.waiting
}
