import { LANDING_SEO } from './landing-copy.ts'
import { OG_IMAGE_PATH, OG_IMAGE_SIZE } from './landing-seo.ts'
import { lookCardHead } from './og-card.ts'

/**
 * The link previews of the app's public listing pages, written into their
 * own copies of the app shell at build time (`scripts/prerender-landing.mjs`,
 * `dist/vote.html` and `dist/ranking.html`, routed in vercel.json). Without
 * them a link to Vote or Ranking previewed as the generic home card, with
 * no canonical (benchmark P1-3, P2-2). Pure, so it is tested directly.
 */

export const ROUTE_HEADS = {
  '/vote': {
    title: 'Vote on new 3D fashion designs',
    description: 'Pick the designs you’d wear. Fresh tees, gowns and dresses designed in 3D by the community on Fashion Leader Vote.',
  },
  '/ranking': {
    title: 'Top 3D fashion designs this week',
    description: 'The most-voted tees, gowns and dresses designed in 3D this week, ranked by the community on Fashion Leader Vote.',
  },
} as const

export type HeadRoute = keyof typeof ROUTE_HEADS

export const HEAD_ROUTES = Object.keys(ROUTE_HEADS) as HeadRoute[]

/** The route's file in `dist/`, e.g. `/vote` → `vote.html`. */
export function routeHeadFile({ path }: { path: HeadRoute }) {
  return `${path.slice(1)}.html`
}

/** Title, description, canonical and the site card for one listing page. */
export function routeHead({ origin, path }: { origin: string; path: HeadRoute }) {
  const { title, description } = ROUTE_HEADS[path]

  return lookCardHead({
    title,
    author: '',
    description,
    descriptionMax: 200,
    imageUrl: `${origin}${OG_IMAGE_PATH}`,
    imageWidth: OG_IMAGE_SIZE.width,
    imageHeight: OG_IMAGE_SIZE.height,
    imageAlt: LANDING_SEO.imageAlt,
    pageUrl: `${origin}${path}`,
    canonical: true,
  })
}
