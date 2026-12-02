/**
 * A publication's slug, the `:slug` in `/s/:slug`. Two forms are live:
 *
 * - the original 16 hex characters (`3f9a1c22b7e04d11`), which every
 *   publication before readable links has and keeps for life;
 * - the readable form new publications get (`midnight-bloom-k3f9`): the
 *   title in lowercase ASCII words, a hyphen and a four-character suffix.
 *
 * The database chooses the slug (`flp_new_slug`) and checks this same shape
 * (supabase/migrations/20261202120000_flp_readable_slugs.sql).
 */
export const PUBLICATION_SLUG_SOURCE = '(?:[a-f0-9]{16}|[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4})'

const SLUG = new RegExp(`^${PUBLICATION_SLUG_SOURCE}$`)
const SLUG_MAX_LENGTH = 48

export function isPublicationSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= SLUG_MAX_LENGTH && SLUG.test(value)
}

/** The slug in a share link's path (`/s/<slug>`, trailing slash allowed), or null. */
export function slugFromSharePath(pathname: string) {
  const match = pathname.match(new RegExp(`^/s/(${PUBLICATION_SLUG_SOURCE})/?$`))
  return match && isPublicationSlug(match[1]) ? match[1] : null
}
