import { createClient } from '@supabase/supabase-js'

import { replaceSiteHead } from '../html-shell.ts'
import { lookCardHead } from '../og-card.ts'
import { type PublicLimiter, sharedLimiter } from '../rate-limit.ts'
import { SHARE_CARD } from '../share-card.ts'
import { type MatchupStateRow, currentMatchupCard, isMatchupSlug, matchupCardPath, matchupPath } from './matchups.ts'
import { PUBLIC_CACHE_CONTROL, PUBLIC_ROBOTS, type PublishedDesign, findPublishedDesign } from './publication.ts'
import { type FlpServerEnv, flpServerEnv } from './server.ts'
import { SHELL_PATH, shareImage, shareStatus } from './share-page.ts'

/**
 * `/m/:slug` for every visitor: the app shell with the matchup's own link
 * preview in its head ("This or that?", the two titles, and the card the
 * creator's browser drew, else the first design's own picture), so a link
 * pasted into a chat shows both designs. Like the share page, a matchup
 * that doesn't exist is a 404 and nothing is cached or indexed.
 */

const SITE_NAME = 'Fashion Leader Vote'
const NOINDEX_TAG = '    <meta name="robots" content="noindex" />'

export const MATCHUP_CALL = 'This or that?'

export type MatchupPreview = {
  slug: string
  leftTitle: string | null
  rightTitle: string | null
  imageUrl: string
  imageType: string
  /** The 1200×630 matchup card; false for a design's own picture. */
  isCard: boolean
  /** No matchup card, but the design's own 1200×630 share card (`share-card-image.ts`): large, with its own alt. */
  designCard?: boolean
}

/** "Midnight bloom or Sunday tee?", shortened to fit a preview's title line. */
export function matchupTitle({ leftTitle, rightTitle }: { leftTitle: string | null; rightTitle: string | null }) {
  if (!leftTitle || !rightTitle) {
    return MATCHUP_CALL
  }

  const short = (title: string) => (title.length > 36 ? `${title.slice(0, 35).trimEnd()}…` : title)
  return `${MATCHUP_CALL} ${short(leftTitle)} or ${short(rightTitle)}`
}

export function matchupDescription({ ended }: { ended: boolean }) {
  return ended
    ? `This matchup has ended. See how the picks went on ${SITE_NAME}.`
    : `Two designs, one pick. Tap the one you’d rather wear, then see how everyone else picked, on ${SITE_NAME}.`
}

/** The head tags for one matchup, escaped by `lookCardHead`. */
export function matchupHead({ origin, preview }: { origin: string; preview: MatchupPreview }) {
  const ended = !preview.leftTitle || !preview.rightTitle
  const title = matchupTitle(preview)
  const head = lookCardHead({
    title,
    author: '',
    description: matchupDescription({ ended }),
    descriptionMax: 200,
    imageUrl: preview.imageUrl,
    imageType: preview.imageType,
    ...(preview.isCard
      ? {
          imageWidth: SHARE_CARD.width,
          imageHeight: SHARE_CARD.height,
          imageAlt: `${title}: the two designs side by side`,
          twitterCard: 'summary_large_image' as const,
        }
      : preview.designCard
        ? {
            imageWidth: SHARE_CARD.width,
            imageHeight: SHARE_CARD.height,
            imageAlt: `${preview.leftTitle ?? preview.rightTitle ?? 'A design'}: its front view, with the call to vote`,
            twitterCard: 'summary_large_image' as const,
          }
        : { imageAlt: `${preview.leftTitle ?? preview.rightTitle ?? 'A design'}, front view`, twitterCard: 'summary' as const }),
    pageUrl: `${origin}${matchupPath({ slug: preview.slug })}`,
  })

  return `${head}\n${NOINDEX_TAG}`
}

/** The preview from the stored state and the live designs; null when there is nothing live to show. */
export async function matchupPreview({
  origin,
  row,
  left,
  right,
}: {
  origin: string
  row: MatchupStateRow
  left: PublishedDesign | null
  right: PublishedDesign | null
}): Promise<MatchupPreview | null> {
  const card = left && right ? currentMatchupCard({ row }) : null
  const lead = left ?? right

  if (!lead) {
    return null
  }

  const image =
    card && row.seq_a != null && row.seq_b != null
      ? {
          imageUrl: `${origin}${matchupCardPath({ slug: row.slug, seqA: row.seq_a, seqB: row.seq_b })}`,
          imageType: card.path.endsWith('.png') ? 'image/png' : 'image/jpeg',
          isCard: true,
        }
      : await shareImage({ origin, published: lead })

  return {
    slug: row.slug,
    leftTitle: left?.title ?? null,
    rightTitle: right?.title ?? null,
    imageUrl: image.imageUrl,
    imageType: image.imageType,
    // A design's own share card is 1200×630 too, but shows one design: say so in its alt.
    isCard: Boolean(card),
    ...(!card && image.isCard ? { designCard: true } : {}),
  }
}

async function fetchShell(origin: string) {
  try {
    const response = await fetch(`${origin}${SHELL_PATH}`, { headers: { Accept: 'text/html' } })
    return response.ok ? await response.text() : null
  } catch {
    return null
  }
}

function siteHead({ origin }: { origin: string }) {
  return lookCardHead({
    title: MATCHUP_CALL,
    author: '',
    description: `Pick between two designs on ${SITE_NAME}.`,
    imageUrl: `${origin}/og-default.png`,
    pageUrl: `${origin}/`,
  })
}

export async function handleMatchupPage({
  request,
  env = flpServerEnv(),
  loadShell = fetchShell,
  limiter = sharedLimiter,
}: {
  request: Request
  env?: FlpServerEnv | null
  loadShell?: (origin: string) => Promise<string | null>
  limiter?: PublicLimiter
}) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug') ?? url.pathname.match(/^\/m\/([^/]+)\/?$/)?.[1] ?? null
  const decision = await limiter({ request, bucket: 'share_page' })
  let readFailed = false
  let preview: MatchupPreview | null = null
  let found = false

  if (env && decision.allowed && isMatchupSlug(slug)) {
    try {
      const admin = createClient(env.url, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data, error } = await admin.rpc('flp_matchup_state', { p_slug: slug, p_viewer_id: null })

      if (error) {
        throw new Error('matchup read failed', { cause: error })
      }

      const row = ((data ?? []) as MatchupStateRow[])[0] ?? null

      if (row) {
        found = true
        const [left, right] = await Promise.all([
          row.live_a ? findPublishedDesign({ admin, slug: row.slug_a }) : null,
          row.live_b ? findPublishedDesign({ admin, slug: row.slug_b }) : null,
        ])
        preview = await matchupPreview({ origin: url.origin, row, left, right })
      }
    } catch (error) {
      console.error('flp matchup page read failed', { error })
      readFailed = true
    }
  }

  const head = preview ? matchupHead({ origin: url.origin, preview }) : `${siteHead({ origin: url.origin })}\n${NOINDEX_TAG}`
  const shell = await loadShell(url.origin)
  // Without the shell (e.g. a protected preview deployment), crawlers still get the card.
  const html = shell
    ? replaceSiteHead({ shell, head })
    : `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n${head}\n  </head>\n  <body>\n    <p>Opening the matchup.</p>\n  </body>\n</html>`

  return new Response(html, {
    status: shareStatus({ decision, checked: Boolean(env) && !readFailed, found }),
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // Picks and unpublishing show at once.
      'Cache-Control': PUBLIC_CACHE_CONTROL,
      'X-Robots-Tag': PUBLIC_ROBOTS,
      ...(decision.allowed ? {} : { 'Retry-After': decision.reason === 'limited' ? String(decision.retryAfter) : '30' }),
    },
  })
}
