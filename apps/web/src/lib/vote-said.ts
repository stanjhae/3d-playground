import { voteCountLabel, voteCountsLater } from './flp-api/votes'

/**
 * What a vote just did, for the vote button's status line, so a screen
 * reader hears it (workstream K, 6 Dec): counted, saved to count later, or
 * taken back, and the count now. The number beside the button changes
 * silently otherwise.
 */
export function voteSaid({ voted, count, countsFrom, now }: { voted: boolean; count: number; countsFrom?: string | null; now?: Date }) {
  const tally = voteCountLabel({ count })

  if (!voted) {
    return `Vote taken back. ${tally}.`
  }

  return countsFrom ? `${voteCountsLater({ countsFrom, now })} ${tally} counted so far.` : `Vote counted. ${tally}.`
}
