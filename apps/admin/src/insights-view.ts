import type { DateRange } from './server/validation.ts'

/**
 * Pure helpers for the account, AI spend, moderation and admin log views:
 * money, sizes, paging and the hash links between tabs. Kept apart from the
 * components so they are unit-tested.
 */

/** Millionths of a dollar as dollars: cents from $1 up, a tenth of a cent below. */
export function formatUsd(micros: number) {
  const dollars = micros / 1_000_000
  return dollars !== 0 && Math.abs(dollars) < 1 ? `$${dollars.toFixed(3)}` : `$${dollars.toFixed(2)}`
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** `used` out of `cap` as a whole percent for a bar, 0 to 100. */
export function share(used: number, cap: number) {
  return cap > 0 ? Math.max(0, Math.min(100, Math.round((used / cap) * 100))) : 0
}

/** "51–100 of 230 accounts", or a plain count when everything fits on one page. */
export function pageLabel({ page, pageSize, shown, total, noun }: { page: number; pageSize: number; shown: number; total: number; noun: [string, string] }) {
  if (page === 1 && shown === total) {
    return `${total} ${total === 1 ? noun[0] : noun[1]}`
  }

  if (shown === 0) {
    return `No ${noun[1]} on this page`
  }

  const first = (page - 1) * pageSize + 1
  return `${first}–${first + shown - 1} of ${total} ${noun[1]}`
}

export function hasNextPage({ page, pageSize, total }: { page: number; pageSize: number; total: number }) {
  return page * pageSize < total
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The hash link to one account's page. */
export const userHash = (id: string) => `#user/${id}`

/** The account id in a `#user/<id>` hash, or null. */
export function userFromHash(hash: string) {
  const match = /^#?user\/(.+)$/.exec(hash)
  return match && UUID.test(match[1]!) ? match[1]! : null
}

export function aiPath(range: DateRange) {
  const params = new URLSearchParams()
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)
  const query = params.toString()
  return query ? `/api/ai?${query}` : '/api/ai'
}

const ACTION_LABELS: Record<string, string> = {
  unpublish: 'Unpublished a design',
  report_dismiss: 'Dismissed a report',
  report_action: 'Resolved a report',
  report_hide: 'Hid reported content',
  hold_clear: 'Cleared a hold',
  export: 'Downloaded a CSV',
  hold: 'Took a design down and held it',
  comment_hide: 'Hid a comment',
  comment_unhide: 'Showed a comment again',
}

export const actionLabel = (action: string) => ACTION_LABELS[action] ?? action

/** Compact numbers for tiles: 1,284 / 12.9K / 4.2M. */
export function compact(value: number) {
  if (Math.abs(value) < 10_000) return Math.round(value).toLocaleString('en-US')
  if (Math.abs(value) < 1_000_000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
}

export type TrendSummary = {
  series: { day: string; value: number }[]
  /** The last complete UTC day. */
  yesterday: number
  /** The average of the 7 days before it. */
  average: number
  /** Yesterday against that average: a fraction (0.25 is 25% up), or null when the average is 0. */
  change: number | null
  /** Up, down or flat, and whether that is good news for this measure. */
  direction: 'up' | 'down' | 'flat'
  tone: 'good' | 'bad' | 'neutral'
}

/**
 * One measure over the trend window: its daily series, the last complete
 * day, and how that compares with the week before it. Today is in the
 * series but not compared, since it isn't over.
 */
export function summarize<T extends { day: string }>(days: T[], value: (day: T) => number, upIsGood: boolean | null): TrendSummary {
  const series = days.map((day) => ({ day: day.day, value: value(day) }))
  const complete = series.slice(0, -1)
  const yesterday = complete.at(-1)?.value ?? 0
  const week = complete.slice(-8, -1)
  const average = week.length ? week.reduce((total, day) => total + day.value, 0) / week.length : 0
  const change = average > 0 ? (yesterday - average) / average : null
  const direction = Math.abs(yesterday - average) < 1e-9 || (change !== null && Math.abs(change) < 0.05) ? 'flat' : yesterday > average ? 'up' : 'down'
  const tone = direction === 'flat' || upIsGood === null ? 'neutral' : (direction === 'up') === upIsGood ? 'good' : 'bad'
  return { series, yesterday, average, change, direction, tone }
}

/** "+25% vs 7-day avg", "−40% vs 7-day avg", "new vs 7-day avg of 0". */
export function changeLabel(summary: Pick<TrendSummary, 'change' | 'yesterday' | 'direction'>) {
  if (summary.change === null) return summary.yesterday > 0 ? 'new against a quiet week' : 'none this week'
  if (summary.direction === 'flat') return 'level with the 7-day average'
  const percent = Math.round(Math.abs(summary.change) * 100)
  return `${summary.change > 0 ? '+' : '−'}${percent}% vs 7-day average`
}
