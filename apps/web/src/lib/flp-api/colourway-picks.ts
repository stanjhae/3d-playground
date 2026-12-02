import { apiError, type ApiError } from './contract.ts'

/**
 * Favourite colourway (2 Dec): on a design that offers colourways, a
 * signed-in account picks the one it likes best. Separate from the vote.
 * The totals are public, like the vote count; which account picked what is not.
 */

/** What the share page shows: picks per colourway the live version offers, and the caller's own. */
export type ColourwayPickView = {
  /** Picks for each colourway id the published version offers, 0 included. */
  counts: Record<string, number>
  total: number
  /** The caller's pick while the version still offers it; null signed out or with none. */
  pick: string | null
  /** The caller's own design: no picking, only the totals. */
  own: boolean
}

/** The body of POST /public/:slug/colourway, checked against the ids the version offers. */
export function parseColourwayPick({ value, offered }: { value: unknown; offered: readonly string[] }):
  | { ok: true; colourwayId: string }
  | { ok: false; error: ApiError } {
  const colourwayId = value && typeof value === 'object' ? (value as Record<string, unknown>).colourwayId : undefined

  if (typeof colourwayId !== 'string' || !offered.includes(colourwayId)) {
    return { ok: false, error: apiError({ code: 'invalid', message: 'Pick one of this design’s colourways' }) }
  }

  return { ok: true, colourwayId }
}

/** The view from stored counts: only colourways still offered, in their order. */
export function colourwayPickView({
  offered,
  rows,
  pick,
  own,
}: {
  offered: readonly string[]
  rows: ReadonlyArray<{ colourway_id: string; picks: number }>
  pick: string | null
  own: boolean
}): ColourwayPickView {
  const counts = Object.fromEntries(offered.map((id) => [id, 0]))

  for (const row of rows) {
    if (row.colourway_id in counts) {
      counts[row.colourway_id] = row.picks
    }
  }

  return {
    counts,
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    pick: pick && offered.includes(pick) ? pick : null,
    own,
  }
}

/** "3 picks", "1 pick". */
export function pickCountLabel({ count }: { count: number }) {
  return `${count} ${count === 1 ? 'pick' : 'picks'}`
}
