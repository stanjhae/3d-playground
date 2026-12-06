import { uploadMatchupCard } from './flp-api/matchups-client'
import { MATCHUP_CARD_FONTS, coverRect, layoutMatchupCard } from './matchup-card'
import { SHARE_CARD, SHARE_CARD_COLORS as C } from './share-card'

/**
 * Draws a matchup's link-preview card in the creator's browser
 * (`matchup-card.ts`) and stores it. Loaded only when a matchup is made,
 * so it adds nothing to the first load. The two pictures are our own
 * same-origin image URLs, so the canvas stays readable.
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
export async function composeMatchupCard({ left, right }: { left: string; right: string }): Promise<string | null> {
  if (typeof document === 'undefined') {
    return null
  }

  await Promise.all(MATCHUP_CARD_FONTS.map((each) => document.fonts.load(each).catch(() => []))).catch(() => undefined)
  const [leftImage, rightImage, mark] = await Promise.all([loadImage(left), loadImage(right), loadImage(MARK_SRC)])

  if (!leftImage || !rightImage) {
    return null
  }

  const canvas = document.createElement('canvas')
  canvas.width = SHARE_CARD.width
  canvas.height = SHARE_CARD.height
  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  const layout = layoutMatchupCard({
    measure: (text, font) => {
      context.font = font
      return context.measureText(text).width
    },
  })

  // Paper with the share card's warm glow, centred behind the two frames.
  context.fillStyle = C.paper
  context.fillRect(0, 0, SHARE_CARD.width, SHARE_CARD.height)
  const glow = context.createRadialGradient(layout.badge.x, layout.badge.y, 0, layout.badge.x, layout.badge.y, 620)
  glow.addColorStop(0, 'rgb(240 101 14 / 0.2)')
  glow.addColorStop(1, 'rgb(240 101 14 / 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, SHARE_CARD.width, SHARE_CARD.height)

  layout.frames.forEach((frame, index) => {
    const image = index === 0 ? leftImage : rightImage
    context.save()
    context.shadowColor = 'rgb(11 13 18 / 0.24)'
    context.shadowBlur = 48
    context.shadowOffsetY = 20
    context.fillStyle = C.white
    roundRect(context, frame)
    context.fill()
    context.restore()
    context.save()
    roundRect(context, frame)
    context.clip()
    const drawn = coverRect({ frame, width: image.naturalWidth || image.width, height: image.naturalHeight || image.height })
    context.drawImage(image, drawn.x, drawn.y, drawn.width, drawn.height)
    context.restore()
    context.strokeStyle = C.line
    context.lineWidth = 1
    roundRect(context, frame)
    context.stroke()
  })

  // "or", in the house red, between the two.
  const { badge } = layout
  context.beginPath()
  context.arc(badge.x, badge.y, badge.radius, 0, Math.PI * 2)
  const accent = context.createLinearGradient(badge.x - badge.radius, 0, badge.x + badge.radius, 0)
  accent.addColorStop(0, C.accent)
  accent.addColorStop(1, C.flare)
  context.fillStyle = accent
  context.fill()
  context.lineWidth = 6
  context.strokeStyle = C.white
  context.stroke()
  context.font = badge.font
  context.fillStyle = C.white
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(badge.text, badge.x, badge.y + 1)

  if (mark) {
    context.drawImage(mark, layout.mark.x, layout.mark.y, layout.mark.width, layout.mark.height)
  }

  context.textAlign = 'left'
  context.textBaseline = 'top'
  context.fillStyle = C.ink

  for (const run of layout.heading) {
    context.font = run.font
    context.fillText(run.text, run.x, run.y)
  }

  context.fillStyle = C.muted

  for (const run of layout.lines) {
    context.font = run.font
    context.fillText(run.text, run.x, run.y)
  }

  const { call } = layout
  const pill = context.createLinearGradient(call.box.x, 0, call.box.x + call.box.width, 0)
  pill.addColorStop(0, C.accent)
  pill.addColorStop(1, C.flare)
  context.fillStyle = pill
  roundRect(context, call.box)
  context.fill()
  context.font = call.font
  context.fillStyle = C.white
  context.fillText(call.text, call.x, call.y)

  try {
    return canvas.toDataURL('image/jpeg', QUALITY)
  } catch {
    return null
  }
}

/**
 * Draws and stores the card for the matchup just made. Never throws:
 * without a card the link preview shows the first design's own picture.
 */
export async function publishMatchupCard({ slug, left, right }: { slug: string; left: string; right: string }) {
  try {
    const card = await composeMatchupCard({ left, right })

    if (!card) {
      return false
    }

    const stored = await uploadMatchupCard({ slug, data: card.slice(card.indexOf(',') + 1) })
    return stored.ok
  } catch {
    return false
  }
}
