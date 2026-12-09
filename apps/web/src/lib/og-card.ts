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
}

const SITE_NAME = 'Fashion Leader Vote'

/** A shared design's line leads with the title, maker and call to vote; the credit and disclaimer follow while they fit. */
const SHARE_DESCRIPTION_MAX = 260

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
}: CardInput) {
  const safeTitle = escapeXml({
    value: title.slice(0, 80) || 'Fashion Leader Vote',
  })
  const safeDescription = escapeXml({
    value:
      (description ?? '').slice(0, descriptionMax) ||
      (author ? `By ${author.slice(0, 40)}` : 'The house is open.'),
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
}: {
  safeTitle: string
  safeDescription: string
  safeImage: string
  safePage: string
  imageType: string
  imageSize: { width: number; height: number } | null
  safeAlt: string | null
  twitterCard: 'summary' | 'summary_large_image'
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
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDescription}" />
    <meta property="og:image" content="${safeImage}" />
    <meta property="og:image:type" content="${escapeXml({ value: imageType })}" />${size}${alt}
    <meta property="og:url" content="${safePage}" />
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
   * True when `imageUrl` is the design's 1200×630 share card
   * (`share-card.ts`); false for the 4:5 front view older publications use.
   */
  isCard?: boolean
  /** The garment's CC BY credit, e.g. "Hoodie by Style3D CG, CC BY 4.0". */
  credit?: string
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
 * The preview line: who made it and the call to vote first, since previews
 * show only the start. The credit and disclaimer follow while they fit
 * whole; the page itself always shows both (P02 #180).
 */
export function shareDescription({
  title,
  displayName,
  credit,
  listed = true,
  max = SHARE_DESCRIPTION_MAX,
}: {
  title: string
  displayName: string | null
  credit?: string
  /** False for a link-only design, which takes no votes. */
  listed?: boolean
  max?: number
}) {
  const name = displayName?.slice(0, 40)
  const lead = `${title.slice(0, 80).trim() || SITE_NAME}${name ? ` by ${name}` : ''}.`.replace(/([.!?])\.$/, '$1')
  let line = listed ? `${lead} Vote for it on ${SITE_NAME}.` : `${lead} Shared on ${SITE_NAME}.`

  for (const part of [...(credit ? [`${credit}.`] : []), PUBLIC_PREVIEW_DISCLAIMER]) {
    if (`${line} ${part}`.length <= max) {
      line = `${line} ${part}`
    }
  }

  return line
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
    description: shareDescription({ title: shared.title, displayName: shared.displayName, credit: shared.credit, listed: shared.listed }),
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
          // A portrait still: the large card would crop the garment.
          imageAlt: `${byline}, front view`,
          twitterCard: 'summary' as const,
        }),
    pageUrl: `${origin}/s/${encodeURIComponent(shared.slug)}`,
  }
}

/** Shown wherever a published design is presented publicly (P02 #180). */
export const PUBLIC_PREVIEW_DISCLAIMER = 'Creator-supplied preview, not a certified fit or manufacturing render.'
