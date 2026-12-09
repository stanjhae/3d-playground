import {
  imageFromDataUrl,
  isSafeStillPath,
  isSafeThumbnail,
  stillImageType,
} from './look-thumbnail.ts'
import { LANDING_SEO } from './landing-copy.ts'
import { OG_IMAGE_PATH, OG_IMAGE_SIZE } from './landing-seo.ts'
import { SHARE_CARD } from './share-card.ts'

const LOOK_ID_PATTERN = /^[A-Za-z0-9-]+$/

export function escapeXml({ value }: { value: string }) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function ogStillRelativePath({
  lookId,
}: {
  lookId?: string | null
}) {
  if (!lookId || !LOOK_ID_PATTERN.test(lookId)) {
    return null
  }

  return `public/stills/${lookId}.png`
}

export function ogDefaultRelativePath() {
  return 'public/og-default.png'
}

export function lookShareImage({
  origin,
  lookId,
  thumbnailDataUrl,
}: {
  origin: string
  lookId: string
  thumbnailDataUrl?: string
}) {
  const still = thumbnailDataUrl ?? ''

  if (
    still &&
    isSafeThumbnail({ thumbnailDataUrl: still }) &&
    isSafeStillPath({ thumbnailDataUrl: still })
  ) {
    return {
      imageUrl: `${origin}${still}`,
      imageType: stillImageType({ thumbnailDataUrl: still }),
    }
  }

  const decoded = still.startsWith('data:')
    ? imageFromDataUrl({ dataUrl: still })
    : null

  return {
    imageUrl: `${origin}/api/og?lookId=${encodeURIComponent(lookId)}`,
    imageType: decoded?.type ?? 'image/png',
  }
}

type CardInput = {
  title: string
  author: string
  description?: string
  imageUrl: string
  imageType?: string
  /** Declared only when known, so a crawler can lay the card out before fetching it. */
  imageWidth?: number
  imageHeight?: number
  imageAlt?: string
  /** `summary` for an image that isn't 1.91:1, which the large card would crop. */
  twitterCard?: 'summary' | 'summary_large_image'
  pageUrl: string
  /** Longest description kept; look cards keep 160. */
  descriptionMax?: number
  /** Adds `<link rel="canonical">` at `pageUrl`, for a page meant to be found by its own address. */
  canonical?: boolean
}

const SITE_NAME = 'Fashion Leader Vote'

/** What the site is, in one line: a preview's description when a page has nothing of its own to say. */
export const SITE_TAGLINE = 'Design garments in 3D and put them to the vote.'

/** A shared design's line: the call to vote and who made it, nothing else (benchmark P2-5). */
const SHARE_DESCRIPTION_MAX = 200

export function lookCardHtml(card: CardInput) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
${lookCardHead(card)}
  </head>
  <body>
    <p>Opening the look.</p>
  </body>
</html>`
}

/** The card's escaped head tags, for a crawler page or the app shell. */
export function lookCardHead({
  title,
  author,
  description,
  imageUrl,
  imageType = 'image/png',
  imageWidth,
  imageHeight,
  imageAlt,
  twitterCard = 'summary_large_image',
  pageUrl,
  descriptionMax = 160,
  canonical = false,
}: CardInput) {
  const safeTitle = escapeXml({
    value: title.slice(0, 80) || 'Fashion Leader Vote',
  })
  const safeDescription = escapeXml({
    value:
      (description ?? '').slice(0, descriptionMax) ||
      (author ? `By ${author.slice(0, 40)}` : SITE_TAGLINE),
  })
  const safeImage = escapeXml({ value: imageUrl })
  const safePage = escapeXml({ value: pageUrl })

  return cardHeadTags({
    safeTitle,
    safeDescription,
    safeImage,
    safePage,
    imageType,
    imageSize: imageWidth && imageHeight ? { width: imageWidth, height: imageHeight } : null,
    safeAlt: imageAlt ? escapeXml({ value: imageAlt.slice(0, 420) }) : null,
    twitterCard,
    canonical,
  })
}

/** Title, description and link-preview tags for one card; inputs are escaped. */
function cardHeadTags({
  safeTitle,
  safeDescription,
  safeImage,
  safePage,
  imageType,
  imageSize,
  safeAlt,
  twitterCard,
  canonical,
}: {
  safeTitle: string
  safeDescription: string
  safeImage: string
  safePage: string
  imageType: string
  imageSize: { width: number; height: number } | null
  safeAlt: string | null
  twitterCard: 'summary' | 'summary_large_image'
  canonical: boolean
}) {
  const size = imageSize
    ? `
    <meta property="og:image:width" content="${imageSize.width}" />
    <meta property="og:image:height" content="${imageSize.height}" />`
    : ''
  const alt = safeAlt
    ? `
    <meta property="og:image:alt" content="${safeAlt}" />`
    : ''
  const twitterAlt = safeAlt
    ? `
    <meta name="twitter:image:alt" content="${safeAlt}" />`
    : ''

  return `    <title>${safeTitle === SITE_NAME ? SITE_NAME : `${safeTitle} · ${SITE_NAME}`}</title>
    <meta name="description" content="${safeDescription}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDescription}" />
    <meta property="og:image" content="${safeImage}" />
    <meta property="og:image:type" content="${escapeXml({ value: imageType })}" />${size}${alt}
    <meta property="og:url" content="${safePage}" />${canonical ? `
    <link rel="canonical" href="${safePage}" />` : ''}
    <meta name="twitter:card" content="${twitterCard}" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDescription}" />
    <meta name="twitter:image" content="${safeImage}" />${twitterAlt}`
}

/** Public-by-link isn't a directory: crawlers are asked not to index it (PRD section 10). */
const NOINDEX_TAG = '    <meta name="robots" content="noindex" />'

/**
 * Link-preview HTML for `/s/:slug` (#184). A published design shows its
 * title, display name and our stable image endpoint (never a signed URL,
 * which would expire in caches); anything else gets the site card.
 */
type SharedCard = {
  slug: string
  title: string
  displayName: string | null
  imageUrl: string
  imageType: string
  /**
   * True when `imageUrl` is a 1200×630 card (`share-card.ts`, drawn by
   * `og-card-image.ts`); false for the 4:5 front view a link-only design uses.
   */
  isCard?: boolean
  /** False for a link-only design: no call to vote. */
  listed?: boolean
} | null

export function shareCardHtml({ origin, shared }: { origin: string; shared: SharedCard }) {
  return lookCardHtml(shareCard({ origin, shared })).replace('</head>', `${NOINDEX_TAG}\n  </head>`)
}

/** The same card as head tags only, for the app shell at `/s/:slug`. */
export function shareCardHead({ origin, shared }: { origin: string; shared: SharedCard }) {
  return `${lookCardHead(shareCard({ origin, shared }))}\n${NOINDEX_TAG}`
}

/**
 * The preview line: the call to vote, the title and who made it, and what
 * the site is (beta audit, 10 Dec). Previews show only the start of it, so
 * the garment's CC BY credit and the preview disclaimer are on the page
 * itself (P02 #180), where they are always shown in full, not here.
 */
export function shareDescription({
  title,
  displayName,
  listed = true,
}: {
  title: string
  displayName: string | null
  /** False for a link-only design, which takes no votes. */
  listed?: boolean
}) {
  const name = displayName?.trim().slice(0, 40)
  const quoted = `“${title.slice(0, 80).trim() || 'Untitled design'}”${name ? ` by ${name}` : ''}`

  return listed ? `Vote for ${quoted} — designed in 3D on ${SITE_NAME}.` : `${quoted}, designed in 3D on ${SITE_NAME}.`
}

function shareCard({ origin, shared }: { origin: string; shared: SharedCard }): CardInput {
  if (!shared) {
    return {
      title: SITE_NAME,
      author: '',
      imageUrl: `${origin}${OG_IMAGE_PATH}`,
      imageWidth: OG_IMAGE_SIZE.width,
      imageHeight: OG_IMAGE_SIZE.height,
      imageAlt: LANDING_SEO.imageAlt,
      pageUrl: `${origin}/`,
    }
  }

  const name = shared.displayName?.slice(0, 40)
  const byline = `${shared.title.slice(0, 80)}${name ? ` by ${name}` : ''}`

  return {
    title: shared.title,
    author: shared.displayName ?? '',
    description: shareDescription({ title: shared.title, displayName: shared.displayName, listed: shared.listed }),
    descriptionMax: SHARE_DESCRIPTION_MAX,
    imageUrl: shared.imageUrl,
    imageType: shared.imageType,
    ...(shared.isCard
      ? {
          imageWidth: SHARE_CARD.width,
          imageHeight: SHARE_CARD.height,
          imageAlt: `${byline}: the garment's front view, with the call to vote on ${SITE_NAME}`,
          twitterCard: 'summary_large_image' as const,
        }
      : {
          // A link-only design's portrait front view: the large card would crop the garment.
          imageAlt: `${byline}, front view`,
          twitterCard: 'summary' as const,
        }),
    pageUrl: `${origin}/s/${encodeURIComponent(shared.slug)}`,
  }
}

/** Shown wherever a published design is presented publicly (P02 #180). */
export const PUBLIC_PREVIEW_DISCLAIMER = 'Creator-supplied preview, not a certified fit or manufacturing render.'
