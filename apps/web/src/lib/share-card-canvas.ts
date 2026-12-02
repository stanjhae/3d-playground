import { uploadShareCard } from './flp-api/client'
import { garmentCredit } from './garments'
import { SHARE_CARD, SHARE_CARD_COLORS as C, SHARE_CARD_FONTS, layoutShareCard } from './share-card'

/**
 * Draws a published design's link-preview card in the browser (see
 * `share-card.ts`) and stores it. Loaded only when publishing, so it adds
 * nothing to the first load.
 */

const MARK_SRC = '/brand/flv-mark.svg'
const QUALITY = 0.86

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

function roundRect(context: CanvasRenderingContext2D, box: { x: number; y: number; width: number; height: number; radius: number }) {
  context.beginPath()

  if (typeof context.roundRect === 'function') {
    context.roundRect(box.x, box.y, box.width, box.height, box.radius)
  } else {
    context.rect(box.x, box.y, box.width, box.height)
  }
}

/** The card as a JPEG data URL, or null when it can't be drawn here. */
export async function composeShareCard({
  still,
  title,
  displayName,
  garmentId,
  swatches = [],
}: {
  /** The lead picture's data URL, as captured for publishing: on the figure, else the front view. */
  still: string
  title: string
  displayName: string | null
  garmentId: string | null
  /** Each colourway's cloth colour, first the design as drawn. */
  swatches?: readonly string[]
}): Promise<string | null> {
  if (typeof document === 'undefined' || !still) {
    return null
  }

  // The site's fonts; a font that won't load leaves the fallback in its place.
  await Promise.all(SHARE_CARD_FONTS.map((each) => document.fonts.load(each).catch(() => []))).catch(() => undefined)
  const [front, mark] = await Promise.all([loadImage(still), loadImage(MARK_SRC)])

  if (!front) {
    return null
  }

  const canvas = document.createElement('canvas')
  canvas.width = SHARE_CARD.width
  canvas.height = SHARE_CARD.height
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  const credit = garmentCredit({ garmentId })
  const layout = layoutShareCard({
    title,
    displayName,
    credit: credit ? `${credit.label} · ${credit.license}` : null,
    swatches,
    measure: (text, font) => {
      context.font = font
      return context.measureText(text).width
    },
  })

  // Paper, with the landing's warm glow behind the garment.
  context.fillStyle = C.paper
  context.fillRect(0, 0, SHARE_CARD.width, SHARE_CARD.height)
  const glow = context.createRadialGradient(1020, 250, 0, 1020, 250, 560)
  glow.addColorStop(0, 'rgb(240 101 14 / 0.2)')
  glow.addColorStop(1, 'rgb(240 101 14 / 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, SHARE_CARD.width, SHARE_CARD.height)
  const corner = context.createRadialGradient(0, 0, 0, 0, 0, 420)
  corner.addColorStop(0, 'rgb(224 20 31 / 0.08)')
  corner.addColorStop(1, 'rgb(224 20 31 / 0)')
  context.fillStyle = corner
  context.fillRect(0, 0, SHARE_CARD.width, SHARE_CARD.height)

  // The front view in a raised frame.
  const { frame } = layout
  context.save()
  context.shadowColor = 'rgb(11 13 18 / 0.28)'
  context.shadowBlur = 60
  context.shadowOffsetY = 24
  context.fillStyle = C.white
  roundRect(context, frame)
  context.fill()
  context.restore()
  context.save()
  roundRect(context, frame)
  context.clip()
  const scale = Math.max(frame.width / front.width, frame.height / front.height)
  const drawWidth = front.width * scale
  const drawHeight = front.height * scale
  context.drawImage(front, frame.x + (frame.width - drawWidth) / 2, frame.y + (frame.height - drawHeight) / 2, drawWidth, drawHeight)
  context.restore()
  context.strokeStyle = C.line
  context.lineWidth = 1
  roundRect(context, frame)
  context.stroke()

  // The colourways, as a strip over the frame's foot.
  if (layout.swatches) {
    context.save()
    context.shadowColor = 'rgb(11 13 18 / 0.18)'
    context.shadowBlur = 16
    context.shadowOffsetY = 4
    context.fillStyle = C.white
    roundRect(context, layout.swatches.box)
    context.fill()
    context.restore()

    for (const dot of layout.swatches.dots) {
      context.beginPath()
      context.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2)
      context.fillStyle = dot.color
      context.fill()
      context.strokeStyle = C.line
      context.lineWidth = 2
      context.stroke()
    }
  }

  if (mark) {
    context.drawImage(mark, layout.mark.x, layout.mark.y, layout.mark.width, layout.mark.height)
  }

  context.textBaseline = 'top'
  context.textAlign = 'left'
  context.fillStyle = C.ink

  for (const run of layout.title) {
    context.font = run.font
    context.fillText(run.text, run.x, run.y)
  }

  if (layout.byline) {
    context.font = layout.byline.font
    context.fillStyle = C.muted
    context.fillText(layout.byline.text, layout.byline.x, layout.byline.y)
  }

  const { call } = layout
  const accent = context.createLinearGradient(call.box.x, 0, call.box.x + call.box.width, 0)
  accent.addColorStop(0, C.accent)
  accent.addColorStop(1, C.flare)
  context.fillStyle = accent
  roundRect(context, call.box)
  context.fill()
  context.font = call.font
  context.fillStyle = C.white
  context.fillText(call.text, call.x, call.y)

  if (layout.credit) {
    context.font = layout.credit.font
    context.fillStyle = C.muted
    context.textAlign = 'center'
    context.fillText(layout.credit.text, layout.credit.x, layout.credit.y)
  }

  try {
    return canvas.toDataURL('image/jpeg', QUALITY)
  } catch {
    return null
  }
}

/**
 * Draws and stores the card for the publication just made. Never throws:
 * without a card the share page shows the front view, as before.
 */
export async function publishShareCard({
  designId,
  seq,
  title,
  displayName,
  garmentId,
  still,
  swatches,
}: {
  designId: string
  seq: number
  title: string
  displayName: string | null
  garmentId: string | null
  still: string
  swatches?: readonly string[]
}) {
  try {
    const card = await composeShareCard({ still, title, displayName, garmentId, swatches })

    if (!card) {
      return false
    }

    const stored = await uploadShareCard({ designId, seq, title, displayName, data: card.slice(card.indexOf(',') + 1) })
    return stored.ok
  } catch {
    return false
  }
}
