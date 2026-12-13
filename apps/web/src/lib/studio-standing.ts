import { type MatchupRecord, rankActive } from './flp-api/compare'
import { WAITING_FIRST_VOTE } from './flp-api/votes'
import { isRanked } from './ranking-rule'

/** "1st", "2nd", "3rd", "4th", "11th", "21st": a place as people say it. */
export function ordinal({ rank }: { rank: number }) {
  const lastTwo = rank % 100
  const last = rank % 10
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? 'th' : last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'
  return `${rank}${suffix}`
}

/**
 * A published design's place in Ranking on its My Studio card: "5th", or
 * "Tied 5th" when others share it. It read "=5 on the board" in red, which
 * a beginner took for an error (beta audit, 10 Dec).
 */
export function standingLabel({ rank, tied }: { rank: number; tied: boolean }) {
  return tied ? `Tied ${ordinal({ rank })}` : ordinal({ rank })
}

/**
 * A published design's standing on its My Studio card: its place, or null
 * while it isn't on Ranking yet. `votes` are counted ones, `pending` held
 * (from accounts under a day old).
 */
export type Standing = { rank: number | null; votes: number; pending: number; tied: boolean }

type BoardRow = { slug: string; votes: number; rank: number; tied: boolean; pending: number; picks?: MatchupRecord }

/**
 * Each design's standing from the public board, by the rule Ranking itself
 * uses (`rankActive`, `isRanked`): a design with no counted vote and no
 * matchup has no place, though the server numbers it (beta check, 13 Dec:
 * My Studio said "Tied 4th · 0 votes" for a design Ranking listed as
 * waiting). The ranked are numbered among themselves, as Ranking shows them.
 */
export function standingsFromBoard({ board }: { board: readonly BoardRow[] }) {
  const { ranked } = rankActive({ designs: board })
  const places = new Map(ranked.filter((entry) => isRanked(entry)).map((entry) => [entry.slug, entry]))

  return new Map<string, Standing>(
    board.map((entry) => {
      const place = places.get(entry.slug)
      return [entry.slug, { rank: place?.rank ?? null, tied: place?.tied ?? false, votes: entry.votes, pending: entry.pending }]
    }),
  )
}

/**
 * What a My Studio card says of its place: "Tied 4th", or Ranking's own
 * "Waiting for its first vote or matchup" before it is ranked. Nothing for
 * a design not in Vote (private or link-only), which can't be ranked.
 */
export function standingLine({ visibility, standing }: { visibility: string; standing: Standing | undefined }) {
  if (visibility !== 'published' || !standing) {
    return null
  }

  return standing.rank === null ? WAITING_FIRST_VOTE : standingLabel({ rank: standing.rank, tied: standing.tied })
}
