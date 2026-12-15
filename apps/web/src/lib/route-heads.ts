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

/** The parts of Vite's build manifest (`build.manifest`) that `routePreloads` reads. */
export type BuildManifest = Record<string, { file: string; imports?: string[]; isEntry?: boolean }>

/**
 * `<link rel="modulepreload">` for the route's own code and every chunk it
 * imports, the entry left out (its script tag already loads it).
 *
 * Without them the browser learnt of Vote's code only once the 164 KiB
 * entry had run. On a throttled phone that held the route past the
 * router's 300 ms pending threshold, and the pending screen then stays for
 * at least 500 ms, so Vote's heading and first pictures waited for it:
 * LCP 2.6–2.7 s (LCP work, 13 Dec). Null when the manifest has no such
 * route, so the build can refuse rather than ship a page without them.
 */
export function routePreloads({ manifest, path }: { manifest: BuildManifest; path: HeadRoute }) {
  const route = manifest[`src/routes/${path.slice(1)}.tsx?tsr-split=component`]

  if (!route) {
    return null
  }

  const files: string[] = []
  const seen = new Set<string>()
  const visit = (key: string) => {
    const chunk = manifest[key]

    if (!chunk || chunk.isEntry || seen.has(key)) {
      return
    }

    seen.add(key)
    files.push(chunk.file)
    chunk.imports?.forEach(visit)
  }
  visit(`src/routes/${path.slice(1)}.tsx?tsr-split=component`)

  return files.map((file) => `<link rel="modulepreload" crossorigin href="/${file}" />`).join('\n')
}

/** Where `vote.html`'s boot script is served from: `/assets/vote-boot-<hash>.js`. */
export function bootScriptFile({ hash }: { hash: string }) {
  return `assets/vote-boot-${hash}.js`
}

/**
 * Puts Vote's boot script (`src/lib/vote-boot-feed.ts`) ahead of the app's
 * entry script, so it is asked for first: it is ~1 KiB, the entry ~170 KiB,
 * and it starts the feed and the top picture. `async`, so it runs as soon as
 * it arrives, not after the entry. Null when the shell has no entry script,
 * so the build can refuse rather than ship a page without it.
 */
export function withBootScript({ html, file }: { html: string; file: string }) {
  const entry = /<script type="module" crossorigin src="\/assets\/index-[\w-]+\.js"><\/script>/

  if (!entry.test(html)) {
    return null
  }

  return html.replace(entry, (tag) => `<script type="module" async src="/${file}"></script>\n    ${tag}`)
}
