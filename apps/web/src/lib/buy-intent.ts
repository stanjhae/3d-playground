import type { FeedbackAnswer, FeedbackSize, PriceBand } from './flp-api/feedback.ts'

/**
 * What a feedback save sends for the buying questions ("What would you
 * pay?", "Your size"). With them on (`BUY_INTENT`), the answers as given.
 * With them off, nothing is asked: a new answer sends size null and the
 * "no price given" band (`skip`, since the API and table need a band), and
 * an earlier answer keeps what it had, so turning the questions off never
 * rewrites stored data.
 */
export function buyingAnswers({
  buyIntent,
  chosen,
  previous,
}: {
  buyIntent: boolean
  chosen: { priceBand: PriceBand | null; size: FeedbackSize | null }
  previous: FeedbackAnswer | null
}): { priceBand: PriceBand | null; size: FeedbackSize | null } {
  if (buyIntent) {
    return chosen
  }

  return { priceBand: previous?.priceBand ?? 'skip', size: previous?.size ?? null }
}
