import type { PublicProfile } from './flp-api/publication'

export type ProfileDesign = PublicProfile['designs'][number]

export const LOOKBOOK_ORDERS = [
  { id: 'newest', label: 'Newest' },
  { id: 'votes', label: 'Most voted' },
] as const

export type LookbookOrder = (typeof LOOKBOOK_ORDERS)[number]['id']

/** A profile's lookbook order: newest first, or most voted (newest first within a tie). */
export function orderLookbook({ designs, order }: { designs: readonly ProfileDesign[]; order: LookbookOrder }) {
  const newest = [...designs].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug))
  return order === 'votes' ? newest.sort((a, b) => b.votes - a.votes) : newest
}
