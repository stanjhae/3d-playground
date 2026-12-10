/**
 * The link-preview card of a published design: 1200×630 (1.91:1), the size
 * X's `summary_large_image`, Facebook, LinkedIn and WhatsApp expect. The
 * studio draws it in the browser at publish time from the lead picture it
 * has just captured (on the figure when the design has one, else the front
 * view), with its colourways as a strip of dots (`share-card-canvas.ts`),
 * and the server stores it beside the views as the `og` render of the
 * published version.
 *
 * The card shows words the publication can change without a new version
 * (the title and public name are set at publish, and clearing the public
 * name takes it off live publications at once), so its file name carries a
 * fingerprint of those words. The share page uses the card only while the
 * fingerprint matches the live publication; otherwise it falls back to the
 * front view, so a stale name is never shown.
 *
 * Pure, so the API server, the studio and the tests share it.
 */

export const SHARE_CARD = { width: 1200, height: 630 } as const

/** Its `render_artifacts.kind`, reserved for it since the core schema. */
export const SHARE_CARD_KIND = 'og'

export const SHARE_CARD_CALL = 'Vote on Fashion Leader Vote'

const FINGERPRINT = /^[0-9a-f]{16}$/
const FILE = /\/og-([0-9a-f]{16})\.(jpg|png)$/

/** 16 hex characters of SHA-256 over the words drawn on the card. */
export async function shareCardFingerprint({ title, displayName }: { title: string; displayName: string | null }) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([title, displayName ?? null])))
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export function isShareCardFingerprint(value: string | null | undefined): value is string {
  return typeof value === 'string' && FINGERPRINT.test(value)
}

/** `og-<fingerprint>.jpg`, the stored card's name inside its version folder. */
export function shareCardFileName({ fingerprint, mimeType }: { fingerprint: string; mimeType: 'image/png' | 'image/jpeg' }) {
  return `og-${fingerprint}.${mimeType === 'image/png' ? 'png' : 'jpg'}`
}

/**
 * Our URL for a listed design's card as the server draws it (`api/og-card.ts`):
 * `seq` and `c` (its words' fingerprint) change whenever what it shows does.
 * Under `/s/`, which robots.txt lets crawlers fetch; `/api/` it doesn't.
 */
export async function shareCardImagePath({ published }: { published: { slug: string; seq: number; title: string; displayName: string | null } }) {
  const fingerprint = await shareCardFingerprint({ title: published.title, displayName: published.displayName })
  return `/s/${encodeURIComponent(published.slug)}/card.jpg?seq=${published.seq}&c=${fingerprint}`
}

/** The fingerprint and type a stored card was made for, or null for any other path. */
export function shareCardOfPath({ path }: { path: string | undefined }) {
  const match = path?.match(FILE)
  return match ? { fingerprint: match[1]!, mimeType: match[2] === 'png' ? ('image/png' as const) : ('image/jpeg' as const) } : null
}

// ---------------------------------------------------------------------------
// Layout: the og-default card's look (scripts/bake-og.mjs), with the design's
// front view in the frame and its title, maker and the call to vote beside it.
// ---------------------------------------------------------------------------

export const SHARE_CARD_COLORS = {
  paper: '#fcfcfd',
  ink: '#0b0d12',
  muted: '#5b6270',
  line: '#e8eaee',
  accent: '#e0141f',
  flare: '#f0650e',
  white: '#ffffff',
} as const

const DISPLAY = '"Inter Tight", "Helvetica Neue", Arial, sans-serif'
const BODY = 'Outfit, "Avenir Next", "Segoe UI", sans-serif'

/** The fonts the card draws with, for `document.fonts.load` before drawing. */
export const SHARE_CARD_FONTS = [`800 64px ${DISPLAY}`, `400 30px ${BODY}`] as const

const PAD = 72
/** The front still is 4:5 (`STILL_FRAME`), so it fills this frame exactly. */
const FRAME = { width: 400, height: 500, radius: 32 }
const MARK = { height: 40, ratio: 112 / 60 }
const TITLE_TOP = 148
const TITLE_SIZES = [76, 64, 54, 46]
const TITLE_LINES = 3
const BYLINE_SIZE = 30
const CALL = { size: 26, height: 64, padX: 32 }
const CREDIT_SIZES = [13, 12, 11]
/** The colourway strip: a white pill of cloth-colour dots over the frame's foot. */
const SWATCH = { radius: 14, gap: 12, padX: 16, padY: 10, inset: 20 }

export type Measure = (text: string, font: string) => number

type TextRun = { text: string; font: string; x: number; y: number }

export type ShareCardLayout = {
  frame: { x: number; y: number; width: number; height: number; radius: number }
  mark: { x: number; y: number; width: number; height: number }
  title: TextRun[]
  byline: TextRun | null
  call: TextRun & { box: { x: number; y: number; width: number; height: number; radius: number } }
  /** Centred under the frame. */
  credit: TextRun | null
  /** The design's colourways as dots on a pill over the frame's foot; null for a design without them. */
  swatches: {
    box: { x: number; y: number; width: number; height: number; radius: number }
    dots: Array<{ x: number; y: number; radius: number; color: string }>
  } | null
}

const font = ({ weight, size, family }: { weight: number; size: number; family: string }) => `${weight} ${size}px ${family}`

/** Greedy word wrap; a word wider than the line is broken between characters. */
export function wrapText({ text, font: runFont, maxWidth, measure }: { text: string; font: string; maxWidth: number; measure: Measure }) {
  const lines: string[] = []
  let line = ''

  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word

    if (measure(joined, runFont) <= maxWidth) {
      line = joined
      continue
    }

    if (line) {
      lines.push(line)
    }

    let rest = word

    while (measure(rest, runFont) > maxWidth && rest.length > 1) {
      let cut = rest.length - 1

      while (cut > 1 && measure(rest.slice(0, cut), runFont) > maxWidth) {
        cut -= 1
      }

      lines.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }

    line = rest
  }

  if (line) {
    lines.push(line)
  }

  return lines
}

/** The text, cut with an ellipsis where it would pass `maxWidth`. */
export function fitWithEllipsis({ text, font: runFont, maxWidth, measure }: { text: string; font: string; maxWidth: number; measure: Measure }) {
  if (measure(text, runFont) <= maxWidth) {
    return text
  }

  let cut = text.length

  while (cut > 0 && measure(`${text.slice(0, cut).trimEnd()}…`, runFont) > maxWidth) {
    cut -= 1
  }

  return `${text.slice(0, cut).trimEnd()}…`
}

/**
 * The server-drawn card (`og-card-image.ts`): the front view at the size it
 * is stored (`STILL_FRAME`, 480×600), so the garment, not the margin, fills
 * the preview and the still is drawn without scaling. Its credit sits under
 * the call to vote, as there is no room under the frame.
 */
export const SERVER_CARD_FRAME = { width: 480, height: 600, top: 15, radius: 28 } as const

export function layoutShareCard({
  title,
  displayName,
  credit,
  swatches = [],
  frameSize = { ...FRAME, top: 44 },
  creditUnderCall = false,
  measure,
}: {
  title: string
  displayName: string | null
  /** The garment's CC BY credit, e.g. "Hoodie by Style3D CG · CC BY 4.0". */
  credit: string | null
  /** Each colourway's cloth colour, first the design as drawn; fewer than two draws none. */
  swatches?: readonly string[]
  /** The picture's frame; the studio's card keeps the default. */
  frameSize?: { width: number; height: number; top: number; radius: number }
  /** Print the credit under the call to vote, left-aligned, instead of centred under the frame. */
  creditUnderCall?: boolean
  measure: Measure
}): ShareCardLayout {
  const frame = {
    x: SHARE_CARD.width - PAD - frameSize.width,
    y: frameSize.top,
    width: frameSize.width,
    height: frameSize.height,
    radius: frameSize.radius,
  }
  const copyWidth = frame.x - PAD - 56

  // The largest size that fits in three lines; the smallest cuts with an ellipsis.
  const titleText = title.trim() || 'Untitled design'
  let size = TITLE_SIZES[0]!
  let lines: string[] = []

  for (const candidate of TITLE_SIZES) {
    size = candidate
    lines = wrapText({ text: titleText, font: font({ weight: 800, size, family: DISPLAY }), maxWidth: copyWidth, measure })

    if (lines.length <= TITLE_LINES) {
      break
    }
  }

  const titleFont = font({ weight: 800, size, family: DISPLAY })

  if (lines.length > TITLE_LINES) {
    lines = [
      ...lines.slice(0, TITLE_LINES - 1),
      fitWithEllipsis({ text: lines.slice(TITLE_LINES - 1).join(' '), font: titleFont, maxWidth: copyWidth, measure }),
    ]
  }

  const lineHeight = Math.round(size * 1.02)
  const titleRuns = lines.map((text, index) => ({ text, font: titleFont, x: PAD, y: TITLE_TOP + index * lineHeight }))
  const titleBottom = TITLE_TOP + lines.length * lineHeight

  const bylineFont = font({ weight: 400, size: BYLINE_SIZE, family: BODY })
  const name = displayName?.trim()
  const byline = name
    ? { text: fitWithEllipsis({ text: `by ${name}`, font: bylineFont, maxWidth: copyWidth, measure }), font: bylineFont, x: PAD, y: titleBottom + 22 }
    : null

  const callFont = font({ weight: 800, size: CALL.size, family: DISPLAY })
  const boxY = SHARE_CARD.height - PAD - CALL.height - (creditUnderCall ? 8 : 0)
  const box = { x: PAD, y: boxY, width: Math.ceil(measure(SHARE_CARD_CALL, callFont)) + CALL.padX * 2, height: CALL.height, radius: CALL.height / 2 }
  const call = { text: SHARE_CARD_CALL, font: callFont, x: PAD + CALL.padX, y: boxY + (CALL.height - CALL.size) / 2, box }

  // The credit is a licence term: shrink it to fit rather than cut it.
  const creditText = credit?.toUpperCase() ?? null
  const creditMax = creditUnderCall ? copyWidth : frame.width + 2 * (PAD - 8)
  const creditSize = creditText
    ? (CREDIT_SIZES.find((each) => measure(creditText, font({ weight: 400, size: each, family: BODY })) <= creditMax) ?? CREDIT_SIZES.at(-1)!)
    : 0
  const creditFont = font({ weight: 400, size: creditSize, family: BODY })
  const creditRun = !creditText
    ? null
    : creditUnderCall
      ? { text: creditText, font: creditFont, x: PAD, y: boxY + CALL.height + 16 }
      : { text: creditText, font: creditFont, x: frame.x + frame.width / 2, y: frame.y + frame.height + Math.min(18, Math.max(10, (SHARE_CARD.height - frame.y - frame.height - creditSize) / 2)) }

  const dots = swatches.length >= 2 ? swatches : []
  const pillWidth = dots.length * SWATCH.radius * 2 + (dots.length - 1) * SWATCH.gap + SWATCH.padX * 2
  const pillHeight = SWATCH.radius * 2 + SWATCH.padY * 2
  const pill = {
    x: frame.x + (frame.width - pillWidth) / 2,
    y: frame.y + frame.height - SWATCH.inset - pillHeight,
    width: pillWidth,
    height: pillHeight,
    radius: pillHeight / 2,
  }
  const swatchRun = dots.length
    ? {
        box: pill,
        dots: dots.map((color, index) => ({
          x: pill.x + SWATCH.padX + SWATCH.radius + index * (SWATCH.radius * 2 + SWATCH.gap),
          y: pill.y + pillHeight / 2,
          radius: SWATCH.radius,
          color,
        })),
      }
    : null

  return {
    frame,
    swatches: swatchRun,
    mark: { x: PAD, y: 60, width: Math.round(MARK.height * MARK.ratio), height: MARK.height },
    title: titleRuns,
    byline,
    call,
    credit: creditRun,
  }
}
