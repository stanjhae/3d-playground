import type { PublicProfile } from '../../lib/flp-api/publication'
import { remixReturnPath } from '../../lib/remix-copy'

/**
 * "Made in the studio": finished designs authored in the studio as
 * fixtures (`e2e/fixtures/showcase/<id>.json`, made and pictured by
 * `e2e/landing-showcase.spec.ts`). Each is published on a site by the
 * showcase account, `@flv-studio`; the landing finds its page there by
 * title, so a site the fixtures aren't published on yet still shows the
 * pictures and offers Start creating instead.
 */
export const SHOWCASE_HANDLE = 'flv-studio'

export type ShowcaseDesign = {
  id: string
  title: string
  garment: string
  /** What the picture shows, for a screen reader. */
  alt: string
}

export const SHOWCASE_DESIGNS: readonly ShowcaseDesign[] = [
  {
    id: 'sunday-club',
    title: 'Sunday Club',
    garment: 'Tee',
    alt: 'A navy and cream striped T-shirt with a gold laurel wreath and the words SUNDAY CLUB on the chest',
  },
  {
    id: 'night-garden',
    title: 'Night Garden',
    garment: 'Hoodie',
    alt: 'A black hoodie with a red rose, a green sprig and Night Garden in script',
  },
  {
    id: 'harbour-check',
    title: 'Harbour Check',
    garment: 'Zip jacket',
    alt: 'A blue and white check zip jacket with an anchor and the word HARBOUR on the chest',
  },
  {
    id: 'ember-slip',
    title: 'Ember',
    garment: 'Slip',
    alt: 'A deep red silk slip dress with flames rising from the hem',
  },
  {
    id: 'paisley-weekend',
    title: 'Paisley Weekend',
    garment: 'Shirt & skirt',
    alt: 'A sage green shirt and skirt with red and blue paisley across the front',
  },
  {
    id: 'varsity-26',
    title: 'Varsity 26',
    garment: 'Tee',
    alt: 'A burgundy T-shirt with a varsity patch, a gold star and the number 26 in white',
  },
]

/** A design's picture: 4:5, baked at 480 × 600 from the studio's own still. */
export const SHOWCASE_PICTURE = { width: 480, height: 600, src: (id: string) => `/landing/showcase-${id}.webp` }

/** "Sunday Club" and "sunday club " are the same design. */
function titleKey(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, ' ')
}

export type ShowcaseLinks = { page: string; remix: string }

/**
 * Each showcase design's page and Remix on this site, from the showcase
 * account's published designs: the newest published under the same title.
 * Remix opens the design's page ready to copy it (`?remix=1`, which a
 * signed-in visitor's page acts on at once); signed out, it goes through
 * sign-in first and comes back to do so (`RemixButton`).
 */
export function showcaseLinks({
  designs,
  profile,
  signedIn,
}: {
  designs: readonly ShowcaseDesign[]
  profile: Pick<PublicProfile, 'designs'> | null
  signedIn: boolean
}): Record<string, ShowcaseLinks> {
  const published = new Map<string, { slug: string; publishedAt: string }>()

  for (const design of profile?.designs ?? []) {
    const key = titleKey(design.title)
    const known = published.get(key)

    if (!known || design.publishedAt > known.publishedAt) {
      published.set(key, { slug: design.slug, publishedAt: design.publishedAt })
    }
  }

  const links: Record<string, ShowcaseLinks> = {}

  for (const design of designs) {
    const found = published.get(titleKey(design.title))

    if (!found) continue
    const remix = remixReturnPath({ slug: found.slug })
    links[design.id] = {
      page: `/s/${encodeURIComponent(found.slug)}`,
      remix: signedIn ? remix : `/sign-in?returnTo=${encodeURIComponent(remix)}`,
    }
  }

  return links
}
