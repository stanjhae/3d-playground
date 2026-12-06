import { isPublicationSlug } from '../publication-slug.ts'
import { apiError, type ApiError } from './contract.ts'
import type { PublicDesign } from './publication.ts'

/**
 * This or that (collaborator feedback, 5 Dec, point 11): two published
 * designs head to head under a short link, `/m/<slug>`. Anyone can open
 * it; a signed-in account picks one side, once. The counts show only after
 * the viewer picked, so they can't sway the pick
 * (supabase/migrations/20261206090000_flp_matchups.sql).
 *
 * Pure, so the API server, the page and the tests share it.
 */

/** 8 characters without the look-alikes (no i, l, o, 0, 1). Must match the migration. */
export const MATCHUP_SLUG_SOURCE = '[abcdefghjkmnpqrstuvwxyz23456789]{8}'

const MATCHUP_SLUG = new RegExp(`^${MATCHUP_SLUG_SOURCE}$`)

export function isMatchupSlug(value: unknown): value is string {
  return typeof value === 'string' && MATCHUP_SLUG.test(value)
}

/** The page's path, `/m/<slug>`. */
export function matchupPath({ slug }: { slug: string }) {
  return `/m/${slug}`
}

/** The slug in a matchup link's path (`/m/<slug>`, trailing slash allowed), or null. */
export function slugFromMatchupPath(pathname: string) {
  const match = pathname.match(new RegExp(`^/m/(${MATCHUP_SLUG_SOURCE})/?$`))
  return match?.[1] ?? null
}

export type MatchupSideKey = 'left' | 'right'

/** One side: the design while it is live, else null ("no longer published"). */
export type MatchupSide = { slug: string; design: PublicDesign | null; own: boolean }

/** Counts and whole percentages that add up to 100 (0 and 0 with no picks). */
export type MatchupResults = {
  left: { count: number; percent: number }
  right: { count: number; percent: number }
  total: number
}

/** What GET /public/matchups/:slug returns. */
export type MatchupView = {
  slug: string
  left: MatchupSide
  right: MatchupSide
  /** A design was unpublished or removed: no more picks, results for everyone. */
  ended: boolean
  /** The viewer's pick, the chosen side; null signed out or not yet picked. */
  picked: MatchupSideKey | null
  /** Signed in, not picked yet, and at least one side isn't their own. */
  canPick: boolean
  /** Only once the viewer has picked, can't pick or the matchup ended; null before. */
  results: MatchupResults | null
}

/** Whole percentages that add up to 100; the larger remainder gets the spare point. */
export function matchupResults({ left, right }: { left: number; right: number }): MatchupResults {
  const total = left + right

  if (total === 0) {
    return { left: { count: 0, percent: 0 }, right: { count: 0, percent: 0 }, total: 0 }
  }

  const leftPercent = Math.round((left / total) * 100)

  return {
    left: { count: left, percent: leftPercent },
    right: { count: right, percent: 100 - leftPercent },
    total,
  }
}

/**
 * Whether the viewer sees the counts: after their pick, or when they can't
 * pick at all (both designs are theirs, or the matchup ended). Signed out,
 * not yet: the counts wait for a pick.
 */
export function resultsVisible({
  picked,
  ended,
  ownLeft,
  ownRight,
}: {
  picked: MatchupSideKey | null
  ended: boolean
  ownLeft: boolean
  ownRight: boolean
}) {
  return picked !== null || ended || (ownLeft && ownRight)
}

/** The row `flp_matchup_state` / `flp_pick_matchup` returns. */
export type MatchupStateRow = {
  slug: string
  slug_a: string
  slug_b: string
  created_at: string
  live_a: boolean
  live_b: boolean
  own_a: boolean
  own_b: boolean
  picks_a: number
  picks_b: number
  picked: string | null
  card_path: string | null
  card_sha256: string | null
  card_seq_a: number | null
  card_seq_b: number | null
  seq_a: number | null
  seq_b: number | null
}

/**
 * The public view from the stored state and each side's live design (null
 * when unpublished, removed or missing a view). The counts are left out
 * until `resultsVisible`, so the API never hands them over early.
 */
export function matchupView({
  row,
  left,
  right,
  signedIn,
}: {
  row: MatchupStateRow
  left: PublicDesign | null
  right: PublicDesign | null
  signedIn: boolean
}): MatchupView {
  const ended = !row.live_a || !row.live_b || !left || !right
  const picked: MatchupSideKey | null = row.picked === row.slug_a ? 'left' : row.picked === row.slug_b ? 'right' : null
  const visible = resultsVisible({ picked, ended, ownLeft: row.own_a, ownRight: row.own_b })

  return {
    slug: row.slug,
    left: { slug: row.slug_a, design: row.live_a ? left : null, own: row.own_a },
    right: { slug: row.slug_b, design: row.live_b ? right : null, own: row.own_b },
    ended,
    picked,
    canPick: signedIn && !ended && picked === null && !(row.own_a && row.own_b),
    results: visible ? matchupResults({ left: row.picks_a, right: row.picks_b }) : null,
  }
}

/** The stored card while it still shows the live versions of both designs, else null. */
export function currentMatchupCard({ row }: { row: MatchupStateRow }) {
  if (!row.card_path || !row.card_sha256 || !row.live_a || !row.live_b) {
    return null
  }

  return row.card_seq_a === row.seq_a && row.card_seq_b === row.seq_b
    ? { path: row.card_path, sha256: row.card_sha256 }
    : null
}

/** Our stable URL for the matchup's card; the versions in it change when either design is republished. */
export function matchupCardPath({ slug, seqA, seqB }: { slug: string; seqA: number; seqB: number }) {
  return `/api/flp/public/matchups/${slug}/card?v=${seqA}.${seqB}`
}

const invalid = (message: string) => ({ ok: false as const, error: apiError({ code: 'invalid', message }) })

/** The body of POST /public/matchups: `{ left, right }`, two different publication slugs. */
export function parseCreateMatchup({ value }: { value: unknown }):
  | { ok: true; left: string; right: string }
  | { ok: false; error: ApiError } {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

  if (!record || !isPublicationSlug(record.left) || !isPublicationSlug(record.right)) {
    return invalid('Choose two published designs')
  }

  if (record.left === record.right) {
    return invalid('Choose two different designs')
  }

  return { ok: true, left: record.left, right: record.right }
}

/** The body of POST /public/matchups/:slug/pick: `{ side }`, left or right. */
export function parseMatchupPick({ value }: { value: unknown }): { ok: true; side: MatchupSideKey } | { ok: false; error: ApiError } {
  const side = value && typeof value === 'object' ? (value as Record<string, unknown>).side : undefined
  return side === 'left' || side === 'right' ? { ok: true, side } : invalid('Pick one of the two designs')
}

/** The body of POST /public/matchups/:slug/card: `{ data }`, base64 image bytes. */
export function parseMatchupCard({ value }: { value: unknown }): { ok: true; data: string } | { ok: false; error: ApiError } {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>).data : undefined
  return typeof data === 'string' && data.length > 0 ? { ok: true, data } : invalid('Expected base64 image data')
}

/** The card's place in storage, in the creator's own folder so it goes with their account. */
export function matchupCardStoragePath({
  creatorId,
  slug,
  sha256,
  mimeType,
}: {
  creatorId: string
  slug: string
  sha256: string
  mimeType: 'image/png' | 'image/jpeg'
}) {
  return `${creatorId}/matchups/${slug}/og-${sha256.slice(0, 16)}.${mimeType === 'image/png' ? 'png' : 'jpg'}`
}

/** "3 picks", "1 pick". */
export function matchupPickLabel({ count }: { count: number }) {
  return `${count} ${count === 1 ? 'pick' : 'picks'}`
}
