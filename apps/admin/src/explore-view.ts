import { actionLabel, formatBytes, formatUsd } from './insights-view.ts'
import type { FeedEvent } from './server/explore.ts'
import type { FeedKind } from './server/explore-shared.ts'

/**
 * Pure helpers for the 360° views: the hash links to a design and to a
 * search, and how each feed event reads. Kept apart from the components so
 * they are unit-tested.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SLUG = /^[a-z0-9-]{1,80}$/

/** The hash link to one design's page, by its id or by its publication's link. */
export const designHash = (idOrSlug: string) => `#design/${idOrSlug}`

/** The design in a `#design/<id or link>` hash, or null. */
export function designFromHash(hash: string): { id: string } | { slug: string } | null {
  const match = /^#?design\/(.+)$/.exec(hash)
  if (!match) return null
  const value = match[1]!
  if (UUID.test(value)) return { id: value }
  return SLUG.test(value) ? { slug: value } : null
}

/** The admin route for a design's page. */
export function designPath(target: { id: string } | { slug: string }) {
  return 'id' in target ? `/api/design?id=${target.id}` : `/api/design?slug=${encodeURIComponent(target.slug)}`
}

export const searchHash = (query: string) => `#search/${encodeURIComponent(query.trim())}`

/** The text in a `#search/<text>` hash, or null; a hash that won't decode is null. */
export function searchFromHash(hash: string) {
  const match = /^#?search\/(.*)$/.exec(hash)
  if (!match) return null

  try {
    const query = decodeURIComponent(match[1]!).trim()
    return query ? query.slice(0, 200) : null
  } catch {
    return null
  }
}

/** How the feed names each kind, for its filter. */
export const FEED_LABELS: Record<FeedKind, string> = {
  signup: 'Sign-ups',
  design: 'Designs started',
  publish: 'Publishes',
  unpublish: 'Withdrawals',
  vote: 'Votes',
  comment: 'Comments',
  report: 'Reports',
  matchup: 'Matchups',
  pick: 'This or that picks',
  follow: 'Follows',
  feedback: 'Feedback',
  upload: 'Uploads',
  ai: 'AI calls',
  deletion: 'Deletions',
  admin: 'Admin actions',
}

const str = (value: unknown) => (typeof value === 'string' ? value : null)
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/**
 * What an event says after its actor: "voted for", "commented on", "signed
 * up". `subject` is whether the design's title follows; `note` is anything
 * after it (a comment's text, a report's reason, a cost).
 */
export function describeEvent(event: Pick<FeedEvent, 'kind' | 'detail'>): { verb: string; subject: boolean; note: string | null } {
  const detail = event.detail

  switch (event.kind) {
    case 'signup':
      return { verb: 'signed up', subject: false, note: null }
    case 'design':
      return { verb: str(detail.remixOf) ? 'remixed a design into' : 'started', subject: true, note: null }
    case 'publish':
      return { verb: detail.status === 'unlisted' ? 'shared by link only' : 'published', subject: true, note: null }
    case 'unpublish': {
      const by = str(detail.by)
      return by && by !== 'owner' ? { verb: 'Taken off the board:', subject: true, note: `by ${by}` } : { verb: 'withdrew', subject: true, note: null }
    }
    case 'vote':
      return { verb: 'voted for', subject: true, note: null }
    case 'comment':
      return { verb: 'commented on', subject: true, note: `${detail.hidden ? '(hidden) ' : ''}“${str(detail.body) ?? ''}”` }
    case 'report':
      return { verb: detail.onComment ? 'reported a comment on' : 'reported', subject: true, note: [str(detail.reason), str(detail.status)].filter(Boolean).join(' · ') || null }
    case 'matchup':
      return { verb: 'set up a matchup with', subject: true, note: str(detail.matchup) }
    case 'pick':
      return { verb: 'picked', subject: true, note: str(detail.matchup) ? `in matchup ${str(detail.matchup)}` : null }
    case 'follow':
      return { verb: 'followed someone', subject: false, note: null }
    case 'feedback': {
      const rating = num(detail.rating)
      const message = str(detail.message)
      return { verb: 'sent feedback', subject: false, note: [rating !== null ? `${rating}/5` : null, message ? `“${message}”` : null, str(detail.route)].filter(Boolean).join(' · ') || null }
    }
    case 'upload': {
      const bytes = num(detail.bytes)
      return { verb: 'uploaded a file', subject: false, note: [str(detail.mime), bytes !== null ? formatBytes(bytes) : null, detail.status !== 'ready' ? str(detail.status) : null].filter(Boolean).join(' · ') || null }
    }
    case 'ai': {
      const cost = num(detail.costMicros)
      return { verb: 'asked the AI assist', subject: false, note: [str(detail.model), str(detail.outcome), cost !== null ? formatUsd(cost) : null].filter(Boolean).join(' · ') || null }
    }
    case 'deletion':
      return {
        verb: detail.what === 'account' ? 'An account was deleted' : 'deleted a design',
        subject: false,
        note: detail.by === 'operator' ? 'by an operator' : null,
      }
    case 'admin': {
      const action = str(detail.action)
      const label = action ? actionLabel(action) : 'acted'
      const onDesign = detail.targetType === 'design' || detail.targetType === 'publication'
      return { verb: `${label.charAt(0).toLowerCase()}${label.slice(1)}${onDesign ? ':' : ''}`, subject: onDesign, note: onDesign ? null : str(detail.targetId) }
    }
  }
}

/** The feed route for a filter and a cursor. */
export function feedPath({ kinds, before }: { kinds: FeedKind[]; before: string | null }) {
  const params = new URLSearchParams()
  if (kinds.length) params.set('kinds', kinds.join(','))
  if (before) params.set('before', before)
  const query = params.toString()
  return query ? `/api/feed?${query}` : '/api/feed'
}

/** Who hid a comment, in words: "its author", "the design's owner", or the operator. */
export function hiddenByLabel(hiddenBy: string | null) {
  if (!hiddenBy) return null
  if (hiddenBy === 'author') return 'its author'
  if (hiddenBy === 'owner') return 'the design’s owner'
  return hiddenBy.replace(/^operator: /, '')
}

/** Whether an admin can show a hidden comment again: only ones an operator hid. */
export const operatorHid = (hiddenBy: string | null) => Boolean(hiddenBy?.startsWith('operator: '))
