// @ts-expect-error Node built-in; only the card function (Node) imports this module
import { readFile } from 'node:fs/promises'
// @ts-expect-error Node built-in
import { createRequire } from 'node:module'

import { createClient } from '@supabase/supabase-js'

import { garmentCredit } from '../garments.ts'
import { type CardFonts, parseCardFonts, renderCardJpeg, shareCardSvg } from '../og-card-image.ts'
import { type PublicLimiter, sharedLimiter } from '../rate-limit.ts'
import { isShareCardFingerprint, shareCardFingerprint } from '../share-card.ts'
import { PUBLIC_CACHE_CONTROL, PUBLIC_ROBOTS, findPublishedDesign, readPublicImage } from './publication.ts'
import { type FlpServerEnv, flpServerEnv } from './server.ts'

/**
 * `/s/:slug/card.jpg` (`api/og-card.ts`): the link-preview card of a
 * listed design, drawn on the server from its published front view
 * (`og-card-image.ts`). Under `/s/`, not `/api/`, because robots.txt keeps
 * crawlers out of `/api/` and X's card crawler obeys it for images.
 *
 * Takedown first (#183): an unpublished, link-only or unknown design is a
 * 404 at once, as its stills are. Only a URL pinned to the live version and
 * words (`seq` and `c`, `shareCardImagePath` in `share-card.ts`) may be kept, and only for
 * five minutes by the browser or unfurler that fetched it: never `s-maxage`,
 * so Vercel's CDN holds no copy that could outlive an unpublish.
 */

/** Five minutes in the fetcher's own cache; the CDN keeps nothing (`docs/decisions.md`, 10 Dec). */
export const SHARE_CARD_IMAGE_CACHE = 'public, max-age=300'

export type CardAssets = { fonts: CardFonts; wasm: () => Promise<Uint8Array> }

let assets: Promise<CardAssets> | null = null

// At module scope, named `require`: the form Vercel's file tracing follows to ship the files it resolves.
const require = createRequire(import.meta.url) as { resolve: (id: string) => string }

/**
 * The fonts and resvg's WebAssembly from node_modules, read once per
 * instance. Static imports and `require.resolve` with literal names, so
 * Vercel's file tracing (@vercel/nft) ships the files with the function.
 */
export function loadCardAssets(): Promise<CardAssets> {
  assets ??= (async () => {
    const bytes = async (path: string) => {
      const read = (await readFile(path)) as Uint8Array
      return read.buffer.slice(read.byteOffset, read.byteOffset + read.byteLength) as ArrayBuffer
    }
    const [displayLatin, displayExt, bodyLatin, bodyExt] = await Promise.all([
      bytes(require.resolve('@fontsource/inter-tight/files/inter-tight-latin-800-normal.woff')),
      bytes(require.resolve('@fontsource/inter-tight/files/inter-tight-latin-ext-800-normal.woff')),
      bytes(require.resolve('@fontsource/outfit/files/outfit-latin-400-normal.woff')),
      bytes(require.resolve('@fontsource/outfit/files/outfit-latin-ext-400-normal.woff')),
    ])
    const wasmPath = require.resolve('@resvg/resvg-wasm/index_bg.wasm')

    return {
      fonts: parseCardFonts({ display: [displayLatin, displayExt], body: [bodyLatin, bodyExt] }),
      wasm: async () => new Uint8Array(await bytes(wasmPath)),
    }
  })().catch((error: unknown) => {
    assets = null
    throw error
  })

  return assets
}

const gone = () =>
  Response.json(
    { error: { code: 'not_found', message: 'This design is not available' } },
    { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': PUBLIC_ROBOTS } },
  )

/** The garment's CC BY credit as the card prints it, or null. */
function cardCredit({ garmentId }: { garmentId: string }) {
  const credit = garmentCredit({ garmentId })
  return credit ? `${credit.label} · ${credit.license}` : null
}

export async function handleShareCardImage({
  request,
  env = flpServerEnv(),
  limiter = sharedLimiter,
  loadAssets = loadCardAssets,
}: {
  request: Request
  env?: FlpServerEnv | null
  limiter?: PublicLimiter
  loadAssets?: () => Promise<CardAssets>
}) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug') ?? url.pathname.match(/^\/s\/([^/]+)\/card\.jpg$/)?.[1] ?? undefined
  const decision = await limiter({ request, bucket: 'public_read' })

  if (!decision.allowed) {
    return new Response(null, {
      status: decision.reason === 'limited' ? 429 : 503,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': decision.reason === 'limited' ? String(decision.retryAfter) : '30' },
    })
  }

  if (!env) {
    return gone()
  }

  const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const published = await findPublishedDesign({ admin, slug })

  if (!published) {
    return gone()
  }

  // The published front view, through the same checks as its public URL (hash-verified, live only).
  const front = await readPublicImage({ admin, slug: published.slug, search: new URLSearchParams({ seq: String(published.seq) }) })

  // A link-only design takes no votes, so no card with a call to vote (decisions, link-only
  // sharing): a link to its card gets the front view itself, never cached, as `/card` did.
  if (!front.ok || !published.listed) {
    return front.ok ? front : gone()
  }

  const { fonts, wasm } = await loadAssets()
  const svg = shareCardSvg({
    fonts,
    title: published.title,
    displayName: published.displayName,
    credit: cardCredit({ garmentId: published.garmentId }),
    picture: { bytes: new Uint8Array(await front.arrayBuffer()), type: front.headers.get('Content-Type') ?? 'image/jpeg' },
  })
  const jpeg = await renderCardJpeg({ svg, wasm })

  // Pinned to what is live now: the fetcher may keep it a few minutes. Anything else is drawn fresh each time.
  const seq = url.searchParams.get('seq')
  const fingerprint = url.searchParams.get('c')
  const pinned =
    seq === String(published.seq) &&
    isShareCardFingerprint(fingerprint) &&
    fingerprint === (await shareCardFingerprint({ title: published.title, displayName: published.displayName }))

  return new Response(jpeg, {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': pinned ? SHARE_CARD_IMAGE_CACHE : PUBLIC_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': PUBLIC_ROBOTS,
    },
  })
}
