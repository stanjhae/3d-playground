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
