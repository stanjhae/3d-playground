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
}

export const actionLabel = (action: string) => ACTION_LABELS[action] ?? action
