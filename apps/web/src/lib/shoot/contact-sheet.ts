import { SHOOT_CAPTION, type ShootBackdrop } from './shoot-presets'

/**
 * The shoot's pictures in 2D: each shot's backdrop and caption bar, and the
 * contact sheet, one tall PNG of every shot with the flat artwork under
 * them (no zip: a single file opens anywhere). The layout is plain maths,
 * unit tested; drawing needs a browser.
 */

export const SHEET_STYLE = {
  margin: 48,
  gap: 24,
  /** The design's name and the date across the top. */
  header: 96,
  /** Each shot's name under it. */
  label: 36,
  /** The flat artwork's heading. */
  flatsHeading: 48,
  /** The caption bar along the bottom of the sheet, and of each shot. */
  caption: 56,
  columns: 3,
  /** Each shot's width on the sheet; its height follows its own shape. */
  cellWidth: 480,
  /** Two shots' width at least: narrower, the caption bar's line is squeezed to fit. */
  minWidth: 1080,
  background: '#f6f3ee',
  ink: '#1a1c22',
  muted: '#5b6270',
} as const

export type SheetBox = { x: number; y: number; width: number; height: number }

export type ContactSheetLayout = {
  width: number
  height: number
  title: { x: number; y: number }
  cells: (SheetBox & { labelY: number })[]
  /** The flat artwork, as large as fits across the sheet, or null. */
  flats: (SheetBox & { headingY: number }) | null
  caption: SheetBox
}

/**
 * Shots `columns` to a row, each `cellWidth` wide at its own aspect, under
 * a header; then the flat artwork across the whole width; then the caption
 * bar. Never narrower than `SHEET_STYLE.minWidth`: fewer shots are centred.
 * Whole pixels throughout.
 */
export function contactSheetLayout({
  shots,
  flats,
  columns = SHEET_STYLE.columns,
  cellWidth = SHEET_STYLE.cellWidth,
}: {
  shots: readonly { width: number; height: number }[]
  flats: { width: number; height: number } | null
  columns?: number
  cellWidth?: number
}): ContactSheetLayout {
  const { margin, gap, header, label, flatsHeading, caption, minWidth } = SHEET_STYLE
  const across = Math.max(1, Math.min(columns, shots.length || 1))
  const gridWidth = across * cellWidth + (across - 1) * gap
  const width = Math.max(minWidth, margin * 2 + gridWidth)
  const innerWidth = width - margin * 2
  const gridX = margin + Math.round((innerWidth - gridWidth) / 2)
  const cellHeight = (shot: { width: number; height: number }) => Math.round((cellWidth * shot.height) / Math.max(1, shot.width))
  const cells: ContactSheetLayout['cells'] = []
  let y = margin + header

  for (let start = 0; start < shots.length; start += across) {
    const row = shots.slice(start, start + across)
    const rowHeight = Math.max(...row.map(cellHeight))

    row.forEach((shot, index) => {
      const height = cellHeight(shot)
      cells.push({ x: gridX + index * (cellWidth + gap), y, width: cellWidth, height, labelY: y + height + 8 })
    })
    y += rowHeight + label + gap
  }

  let flatsBox: ContactSheetLayout['flats'] = null

  if (flats && flats.width > 0 && flats.height > 0) {
    const flatsWidth = Math.min(innerWidth, flats.width)
    const flatsHeight = Math.round((flatsWidth * flats.height) / flats.width)
    flatsBox = { x: margin + Math.round((innerWidth - flatsWidth) / 2), y: y + flatsHeading, width: flatsWidth, height: flatsHeight, headingY: y }
    y += flatsHeading + flatsHeight + gap
  }

  const height = y - gap + margin + caption
  return { width, height, title: { x: margin, y: margin }, cells, flats: flatsBox, caption: { x: 0, y: height - caption, width, height: caption } }
}

function canvasOf({ width, height }: { width: number; height: number }) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** The backdrop's sweep, and its glow behind the figure, filling the canvas. */
export function drawBackdrop({
  context,
  backdrop,
  width,
  height,
  picture = null,
}: {
  context: CanvasRenderingContext2D
  backdrop: ShootBackdrop
  width: number
  height: number
  /** The backdrop's picture, loaded (`loadBackdropPicture`); without it, the sweep alone. */
  picture?: HTMLImageElement | null
}) {
  const sweep = context.createLinearGradient(0, 0, 0, height)

  for (const [at, color] of backdrop.stops) {
    sweep.addColorStop(at, color)
  }

  context.fillStyle = sweep
  context.fillRect(0, 0, width, height)

  if (picture && picture.naturalWidth > 0) {
    // Cropped to fill the shot, as CSS `cover` would.
    const scale = Math.max(width / picture.naturalWidth, height / picture.naturalHeight)
    const drawnWidth = picture.naturalWidth * scale
    const drawnHeight = picture.naturalHeight * scale
    context.drawImage(picture, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight)
  }

  if (backdrop.glow) {
    const radius = Math.max(width, height) * 0.55 * backdrop.glow.strength
    const glow = context.createRadialGradient(width / 2, height * 0.42, 0, width / 2, height * 0.42, radius)
    glow.addColorStop(0, backdrop.glow.color)
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    context.fillStyle = glow
    context.fillRect(0, 0, width, height)
  }
}

/**
 * The caption bar: a pale band with the shoot's caption on the left and,
 * for a shot, its angle on the right. Over the bottom margin the framing
 * leaves, so it never covers the garment.
 */
export function drawCaptionBar({ context, box, note }: { context: CanvasRenderingContext2D; box: SheetBox; note?: string }) {
  const size = Math.round(box.height * 0.36)
  context.fillStyle = 'rgba(255, 255, 255, 0.86)'
  context.fillRect(box.x, box.y, box.width, box.height)
  context.fillStyle = SHEET_STYLE.ink
  context.textBaseline = 'middle'
  context.font = `500 ${size}px system-ui, sans-serif`
  const middle = box.y + box.height / 2
  const pad = Math.round(box.height * 0.45)
  context.textAlign = 'left'
  context.fillText(SHOOT_CAPTION, box.x + pad, middle, box.width - pad * 2 - (note ? size * 8 : 0))

  if (note) {
    context.fillStyle = SHEET_STYLE.muted
    context.textAlign = 'right'
    context.fillText(note, box.x + box.width - pad, middle)
  }

  context.textAlign = 'left'
}

/** A canvas as a PNG blob, or null. */
export function canvasBlob({ canvas }: { canvas: HTMLCanvasElement }) {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png')
  })
}

/** Lets go of a canvas's pixels now, not when it is collected: a shot holds about 8 MB. */
export function releaseCanvas({ canvas }: { canvas: HTMLCanvasElement }) {
  canvas.width = 0
  canvas.height = 0
}

/**
 * The contact sheet: every shot, named, the flat artwork under them, and
 * the caption bar. Each shot is decoded from its PNG only while it is
 * drawn. Null if a canvas can't be made.
 */
export async function drawContactSheet({
  title,
  date,
  shots,
  flats,
}: {
  title: string
  date: string
  shots: readonly { blob: Blob; label: string; width: number; height: number }[]
  flats: Blob | null
}) {
  const flatsImage = flats ? await createImageBitmap(flats) : null

  try {
    const layout = contactSheetLayout({ shots, flats: flatsImage ? { width: flatsImage.width, height: flatsImage.height } : null })
    const sheet = canvasOf(layout)
    const context = sheet.getContext('2d')

    if (!context) {
      return null
    }

    const { ink, muted } = SHEET_STYLE
    context.fillStyle = SHEET_STYLE.background
    context.fillRect(0, 0, sheet.width, sheet.height)
    context.textBaseline = 'top'
    context.fillStyle = ink
    context.font = '600 32px system-ui, sans-serif'
    context.fillText(title || 'Untitled design', layout.title.x, layout.title.y, layout.width - SHEET_STYLE.margin * 2)
    context.fillStyle = muted
    context.font = '400 20px system-ui, sans-serif'
    context.fillText(`Virtual shoot, ${date}`, layout.title.x, layout.title.y + 44)

    for (const [index, shot] of shots.entries()) {
      const cell = layout.cells[index]!
      const image = await createImageBitmap(shot.blob)

      try {
        context.drawImage(image, cell.x, cell.y, cell.width, cell.height)
      } finally {
        image.close()
      }

      context.fillStyle = muted
      context.textBaseline = 'top'
      context.font = '500 18px system-ui, sans-serif'
      context.fillText(shot.label, cell.x, cell.labelY)
    }

    if (flatsImage && layout.flats) {
      context.fillStyle = ink
      context.textBaseline = 'top'
      context.font = '600 22px system-ui, sans-serif'
      context.fillText('The artwork, flat', layout.flats.x, layout.flats.headingY + 8)
      context.drawImage(flatsImage, layout.flats.x, layout.flats.y, layout.flats.width, layout.flats.height)
    }

    drawCaptionBar({ context, box: layout.caption })
    return sheet
  } finally {
    flatsImage?.close()
  }
}

/** A backdrop's picture, loaded and decoded; null for a plain one or one that didn't load (its sweep stands in). */
export async function loadBackdropPicture({ backdrop }: { backdrop: ShootBackdrop }): Promise<HTMLImageElement | null> {
  if (!backdrop.image) {
    return null
  }

  const picture = new Image()
  picture.src = backdrop.image

  try {
    await picture.decode()
    return picture
  } catch {
    return null
  }
}
