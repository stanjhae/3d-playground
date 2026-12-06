import { voteCountLabel } from './flp-api/votes'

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

  // A held vote's wait is on screen beside the button (`voteCountsLater`); this says it in brief.
  return countsFrom ? `Vote saved. It counts once your account is a day old; ${tally} counted so far.` : `Vote counted. ${tally}.`
}
