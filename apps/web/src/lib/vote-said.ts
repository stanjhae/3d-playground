import { voteCountLabel, voteCountsLater } from './flp-api/votes'

/**
 * What a vote just did, for the vote button's status line, so a screen
 * reader hears it (workstream K, 6 Dec): counted, saved to count later, or
 * taken back, and the count now. The number beside the button changes
 * silently otherwise.
 */
export function voteSaid({ voted, count, countsFrom }: { voted: boolean; count: number; countsFrom?: string | null }) {
  const tally = voteCountLabel({ count })

  if (!voted) {
    return `Vote taken back. ${tally}.`
  }

  // Thanks first, as on screen (beginner audit, 10 Dec); a held vote's wait in the same short words as the line under it.
  return countsFrom ? `Voted, thanks! ${voteCountsLater({ countsFrom })}` : `Voted, thanks! ${tally}.`
}
