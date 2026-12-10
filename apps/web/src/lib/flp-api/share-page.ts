import { createClient } from '@supabase/supabase-js'

import { garmentCredit, getGarment, sideViewAlt, sideViewLabel } from '../garments.ts'
import { embeddedJson, escapeHtml, injectBeforeRoot, replaceSiteHead } from '../html-shell.ts'
import { shareCardHead, shareCardHtml } from '../og-card.ts'
import { type PublicLimiter, sharedLimiter } from '../rate-limit.ts'
import type { PublicDesign, PublishedDesign } from './publication.ts'
import {
  PUBLIC_CACHE_CONTROL,
  PUBLIC_ROBOTS,
  findPublishedDesign,
  publicDesignPayload,
  publicImagePath,
  publicShareCardPath,
  shareCardOf,
} from './publication.ts'
import { type FlpServerEnv, flpServerEnv } from './server.ts'
import { leadPicture } from '../published-pictures.ts'

/**
 * `/s/:slug` for every visitor (P04 #182, P06 #184). The app shell comes
 * back with the share card in its head, a preload for the lead picture (on
 * the figure when it was published with one, else the front view) and
 * the public payload as a JSON data block, so the first image starts
 * downloading with the app instead of after it. Crawlers read the same
 * head. Only a live publication's public fields are ever embedded; unknown,
 * revoked or unconfigured all look the same.
 */

export const PUBLIC_PAYLOAD_ELEMENT_ID = 'flp-public'
/** The pre-rendered views; `s.$slug.tsx` removes it once it has rendered. */
export const STATIC_SHARE_ELEMENT_ID = 'flp-static-share'

/**
 * The sleeve row under the three main views: two up at every width, and on
 * wider screens two-thirds wide, so each sleeve matches a main view's size.
 * `s.$slug.tsx` uses the same classes.
 */
export const SLEEVE_GRID_CLASS = 'grid grid-cols-2 gap-3 sm:mx-auto sm:w-2/3 sm:gap-4'
/** Must match `SHARE_STAGE_CLASS` in `components/share/ShareStage.tsx`: the 3D view's poster box. */
export const SHARE_STAGE_CLASS =
  'relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-flv-line bg-[linear-gradient(180deg,#efefef,#e1e1e0)] sm:mx-auto sm:aspect-[4/3] sm:self-center sm:h-[clamp(18rem,calc(100svh_-_27rem),40rem)] sm:w-auto sm:max-w-full scroll-mt-24'

type ShellLoader = (origin: string) => Promise<string | null>

/**
 * The plain app shell. `/index.html` is the prerendered landing, so every
 * other page (this one included) starts from `/app.html` (docs/deploy.md).
 */
export const SHELL_PATH = '/app.html'

/** How long a warm instance reuses the shell it fetched. A deploy gets new instances anyway. */
const SHELL_TTL_MS = 5 * 60_000
/** Origins remembered at once: the deployment's own few domains. */
const SHELL_CACHE_ORIGINS = 8
const shellCache = new Map<string, { shell: string; expires: number }>()

/**
 * The built app shell, fetched from this deployment's own origin and kept
 * for a few minutes per origin. Only a shell that loaded is kept, so a
 * failed fetch is tried again on the next request.
 */
export async function fetchShell(origin: string, now = Date.now()) {
  const cached = shellCache.get(origin)

  if (cached && cached.expires > now) {
    return cached.shell
  }

  try {
    const response = await fetch(`${origin}${SHELL_PATH}`, { headers: { Accept: 'text/html' } })
    const shell = response.ok ? await response.text() : null

    if (shell !== null) {
      if (!shellCache.has(origin) && shellCache.size >= SHELL_CACHE_ORIGINS) {
        shellCache.clear()
      }

      shellCache.set(origin, { shell, expires: now + SHELL_TTL_MS })
    }

    return shell
  } catch {
    return null
  }
}

/** Forgets every cached shell (tests). */
export function clearShellCache() {
  shellCache.clear()
}

type StaticView = { kind: keyof PublicDesign['renders']; label: string; alt: string }

const STATIC_VIEWS: StaticView[] = [
  { kind: 'view_front', label: 'Front', alt: 'front view' },
  { kind: 'view_three_quarter', label: 'Three-quarter', alt: 'three-quarter view' },
  { kind: 'view_back', label: 'Back', alt: 'back view' },
]

/** On the figure, when published with one; mirrors `LOOK_VIEWS` in `s.$slug.tsx`. */
const STATIC_LOOK_VIEWS: StaticView[] = [
  { kind: 'look_front', label: 'On the figure', alt: 'worn on the figure, front' },
  { kind: 'look_back', label: 'On the figure, back', alt: 'worn on the figure, back' },
]

/**
 * Named from the wearer's side: render `left` is the wearer's right (#179).
 * Captions and alt text say "side" on a garment without sleeves (`sideViewLabel`).
 */
const STATIC_SLEEVE_VIEWS = [
  { kind: 'view_left', panel: 'left', alt: "wearer's right sleeve" },
  { kind: 'view_right', panel: 'right', alt: "wearer's left sleeve" },
] as const

/**
 * The shared page's views as plain HTML inside `#root`, so the preloaded
 * front image shows before the app's JavaScript arrives (#182). It mirrors
 * `s.$slug.tsx` and sits over the app (outside `#root`, which React clears
 * on mount) until the page has rendered and removes it, so there is no
 * blank frame in between.
 */
/** The garment's CC BY credit for the link preview, when it has one. */
function shareCredit({ garmentId }: { garmentId: string }) {
  const credit = garmentCredit({ garmentId })
  return credit ? { credit: `${credit.label}, ${credit.license}` } : {}
}

/**
 * The link-preview image: the 1200×630 share card when the live publication
 * has one for its current words; otherwise (published before share cards,
 * or the card upload failed) the lead picture: on the figure when it was
 * published with one, else the front view, as before.
 */
export async function shareImage({ origin, published }: { origin: string; published: PublishedDesign }) {
  const card = await shareCardOf({ published })

  if (card) {
    return {
      imageUrl: `${origin}${publicShareCardPath({ slug: published.slug, seq: published.seq, fingerprint: card.fingerprint })}`,
      imageType: card.mimeType,
      isCard: true,
    }
  }

  const kind = published.renderPaths.has('look_front') ? 'look_front' : 'view_front'

  return {
    imageUrl: `${origin}${publicImagePath({ slug: published.slug, kind })}`,
    imageType: published.renderPaths.get(kind)?.endsWith('.png') ? 'image/png' : 'image/jpeg',
    isCard: false,
  }
}

function staticShareMarkup({ payload }: { payload: PublicDesign }) {
  const title = escapeHtml({ value: payload.title })
  const credit = garmentCredit({ garmentId: payload.garmentId })
  const garment = `${escapeHtml({ value: getGarment({ garmentId: payload.garmentId }).label })}${
    credit ? ` (${escapeHtml({ value: `${credit.label}, ${credit.license}` })})` : ''
  }`
  // No version number, as on the page itself: `seq` counts every autosave.
  const byline = `${payload.displayName ? `By ${escapeHtml({ value: payload.displayName })} · ` : ''}${garment}`
  // Sleeves sit below the fold: lazy, so they never slow the front view.
  const item = (view: StaticView, src: string, lazy = false) =>
    `<li class="flex min-w-0 flex-col gap-2"><img src="${escapeHtml({ value: src })}"${lazy ? ' loading="lazy"' : ''} alt="${title}, ${escapeHtml({ value: view.alt })}" class="aspect-[4/5] w-full rounded-xl border border-flv-line bg-flv-paper object-contain" /><span class="font-body text-[11px] tracking-[0.08em] text-flv-muted uppercase sm:text-xs">${escapeHtml({ value: view.label })}</span></li>`
  const views = STATIC_VIEWS.map((view) => item(view, payload.renders[view.kind]!)).join('')
  // Older publications have no sleeve views; show only what exists.
  const sleeves = STATIC_SLEEVE_VIEWS.flatMap((view) => {
    const src = payload.renders[view.kind]
    const shown: StaticView = {
      kind: view.kind,
      label: sideViewLabel({ panel: view.panel, garmentId: payload.garmentId }),
      alt: sideViewAlt({ alt: view.alt, garmentId: payload.garmentId }),
    }
    return src ? [item(shown, src, true)] : []
  }).join('')
  const sleeveList = sleeves ? `<ul class="${SLEEVE_GRID_CLASS}">${sleeves}</ul>` : ''
  // Published with a figure: it leads, wearing the design.
  const looks = STATIC_LOOK_VIEWS.flatMap((view) => {
    const src = payload.renders[view.kind]
    return src ? [item(view, src)] : []
  }).join('')
  const lookList = looks ? `<ul class="${SLEEVE_GRID_CLASS}">${looks}</ul>` : ''
  // The overlay scrolls and holds nothing focusable, so it takes focus itself:
  // a keyboard can scroll it (axe scrollable-region-focusable).
  // The 3D view's poster: the lead picture, where the 3D view will draw.
  const stage = `<div class="${SHARE_STAGE_CLASS}"><img src="${escapeHtml({ value: leadPicture({ renders: payload.renders }) })}" alt="" class="absolute inset-0 h-full w-full object-contain" /></div>`

  return `<div id="${STATIC_SHARE_ELEMENT_ID}" tabindex="0" class="fixed inset-0 z-50 overflow-auto bg-flv-paper text-flv-ink"><main class="relative min-h-dvh bg-flv-paper text-flv-ink"><section class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-16"><header class="flex flex-col gap-1"><p class="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">Shared design</p><h1 class="font-display text-4xl leading-tight [overflow-wrap:anywhere]">${title}</h1><p class="font-body text-sm text-flv-muted">${byline}</p></header>${stage}${lookList}<ul class="grid grid-cols-3 gap-3 sm:gap-4">${views}</ul>${sleeveList}</section></main></div>`
}

/**
 * Replaces the shell's site-wide title and preview tags with this design's,
 * and adds the preload and payload. A published design also loses the
 * build's JS preloads: on a slow connection they share the line with the
 * first image and held it past the 3 s budget. Pure, so it is tested directly.
 */
export function injectShareHead({
  shell,
  head,
  payload,
}: {
  shell: string
  head: string
  payload: PublicDesign | null
}) {
  const firstImageFirst = payload ? shell.replace(/<link\b[^>]*\brel="modulepreload"[^>]*>\s*/gi, '') : shell

  const extra = payload
    ? `
    <link rel="preload" as="image" href="${escapeHtml({ value: leadPicture({ renders: payload.renders }) })}" fetchpriority="high" />
    <script type="application/json" id="${PUBLIC_PAYLOAD_ELEMENT_ID}">${embeddedJson({ value: payload })}</script>`
    : ''

  const withHead = replaceSiteHead({ shell: firstImageFirst, head: `${head}${extra}` })

  return payload ? injectBeforeRoot({ shell: withHead, html: staticShareMarkup({ payload }) }) : withHead
}

/**
 * The share page's status. Over the limit: 429 (or 503). A design that was
 * looked up and isn't published (never was, unpublished or taken down): 404,
 * so links to it read as gone, not as a working page (tester, 19 Nov). A
 * failed read keeps 200: the app asks again and says the design can't load.
 */
export function shareStatus({
  decision,
  checked,
  found,
}: {
  decision: { allowed: boolean; reason?: string }
  checked: boolean
  found: boolean
}) {
  if (!decision.allowed) {
    return decision.reason === 'limited' ? 429 : 503
  }

  return checked && !found ? 404 : 200
}

export async function handleSharePage({
  request,
  env = flpServerEnv(),
  loadShell = fetchShell,
  limiter = sharedLimiter,
}: {
  request: Request
  env?: FlpServerEnv | null
  loadShell?: ShellLoader
  limiter?: PublicLimiter
}) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug') ?? url.pathname.match(/^\/s\/([^/]+)\/?$/)?.[1] ?? undefined
  // Every outcome serves the shell: fetch it alongside the limiter and the read.
  const shellLoad = loadShell(url.origin).catch(() => null)
  // Over the limit (P2), the design isn't read or embedded: the page comes
  // back as a 429 with the plain app, which asks the public API itself and
  // says the design can't load right now if that is limited too.
  const decision = await limiter({ request, bucket: 'share_page' })
  // A failed read still serves the app, which asks again and can say so.
  let readFailed = false
  const published = env && decision.allowed
    ? await findPublishedDesign({
        admin: createClient(env.url, env.secretKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
        slug,
      }).catch((error: unknown) => {
        console.error('flp share page read failed', { error })
        readFailed = true
        return null
      })
    : null

  const shared = published
    ? {
        slug: published.slug,
        title: published.title,
        displayName: published.displayName,
        listed: published.listed,
        ...(await shareImage({ origin: url.origin, published })),
        ...shareCredit({ garmentId: published.garmentId }),
      }
    : null

  const shell = await shellLoad
  // Without the shell (e.g. a protected preview deployment), crawlers still
  // get the card; people get the card's text until the next load.
  const html = shell
    ? injectShareHead({
        shell,
        head: shareCardHead({ origin: url.origin, shared }),
        payload: published ? publicDesignPayload({ published }) : null,
      })
    : shareCardHtml({ origin: url.origin, shared })

  return new Response(html, {
    status: shareStatus({ decision, checked: Boolean(env) && !readFailed, found: Boolean(published) }),
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // Unpublishing must take effect at once (#183).
      'Cache-Control': PUBLIC_CACHE_CONTROL,
      'X-Robots-Tag': PUBLIC_ROBOTS,
      ...(decision.allowed ? {} : { 'Retry-After': decision.reason === 'limited' ? String(decision.retryAfter) : '30' }),
    },
  })
}
