/** A design's counted head-to-head record (`compare.ts`). */
type Record = { won: number; lost: number }

/**
 * Whether a design is on Ranking yet: one rule for Ranking itself
 * (`rankActive`), Vote's Yours row and the lines that say when a design
 * joins (review of #556: Yours said "with its first counted vote" while
 * Ranking also ranked a design with a matchup and no vote). Without a
 * record (an older server), votes alone.
 */
export function isRanked({ votes, picks }: { votes: number; picks?: Record }) {
  return votes > 0 || (picks !== undefined && picks.won + picks.lost > 0)
}

/** What puts a design on Ranking, said the same everywhere. */
export const JOINS_RANKING_WITH = 'its first counted vote or matchup'
