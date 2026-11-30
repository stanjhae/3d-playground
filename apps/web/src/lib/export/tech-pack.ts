import type { Point2 } from '../pattern/triangulate.ts'
import { SEAM_ALLOWANCE_MM, formatMm, type ExportPiece } from './pattern-pieces.ts'
import { A4_LANDSCAPE, PT_PER_MM, PdfDocument, type PdfPage, fitText } from './pdf-writer.ts'
import { PIECE_CAPTION_PT, choosePatternScale, packPieces, wrapText } from './tech-pack-layout.ts'
import type { SpecSection } from './tech-pack-spec.ts'

/**
 * The spec sheet (M5): an A4 landscape PDF with the garment's 3D views, its
 * flat sides, a page of specifications, and, for a Pattern-mode design,
 * every piece drawn to a stated scale with its seams measured in mm.
 */

const MARGIN = 36
const INK = '#1a1c22'
const MUTED = '#5b6270'
const LINE = '#d9d4cc'
const ACCENT = '#e0141f'

export type TechPackPicture = { jpeg: Uint8Array; width: number; height: number; caption?: string }

/** The largest box of the picture's shape inside `box`, centred. */
function fit(picture: { width: number; height: number }, box: { x: number; y: number; width: number; height: number }) {
  const scale = Math.min(box.width / picture.width, box.height / picture.height)
  const width = picture.width * scale
  const height = picture.height * scale
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height }
}

function header(page: PdfPage, { title, heading, pageNumber, date }: { title: string; heading: string; pageNumber: number; date: string }) {
  page.text(MARGIN, MARGIN + 14, fitText({ text: title || 'Untitled design', size: 16, width: 460, bold: true }), { size: 16, bold: true })
  page.text(page.width - MARGIN, MARGIN + 14, heading, { size: 11, color: MUTED, align: 'right' })
  page.line(MARGIN, MARGIN + 24, page.width - MARGIN, MARGIN + 24, { color: LINE, width: 0.75 })
  page.text(MARGIN, page.height - MARGIN + 14, `Fashion Leader Vote · spec sheet · ${date}`, { size: 8, color: MUTED })
  page.text(page.width - MARGIN, page.height - MARGIN + 14, `Page ${pageNumber}`, { size: 8, color: MUTED, align: 'right' })
}

const CONTENT_TOP = MARGIN + 40

function picturesPage(
  pdf: PdfDocument,
  pictures: readonly TechPackPicture[],
  heading: string,
  frame: { title: string; date: string },
) {
  const page = pdf.addPage()
  header(page, { ...frame, heading, pageNumber: pdf.pages.length })
  const gap = 16
  const width = (page.width - 2 * MARGIN - gap * (pictures.length - 1)) / pictures.length
  const height = page.height - CONTENT_TOP - MARGIN - 24

  pictures.forEach((picture, index) => {
    const box = fit(picture, { x: MARGIN + index * (width + gap), y: CONTENT_TOP, width, height })
    page.image(pdf.addJpeg({ bytes: picture.jpeg, width: picture.width, height: picture.height }), box.x, box.y, box.width, box.height)

    if (picture.caption) {
      page.text(box.x + box.width / 2, box.y + box.height + 14, picture.caption, { size: 9, color: MUTED, align: 'center' })
    }
  })
}

function specPages(pdf: PdfDocument, sections: readonly SpecSection[], frame: { title: string; date: string }) {
  const labelWidth = 190
  const size = 9
  const lineHeight = 12
  let page: PdfPage | null = null
  let y = 0
  const newPage = () => {
    page = pdf.addPage()
    header(page, { ...frame, heading: 'Specification', pageNumber: pdf.pages.length })
    y = CONTENT_TOP
    return page
  }
  const room = (needed: number) => {
    if (!page || y + needed > A4_LANDSCAPE.height - MARGIN - 8) {
      newPage()
    }

    return page!
  }

  for (const section of sections) {
    room(40).text(MARGIN, y + 12, section.title, { size: 11, bold: true })
    y += 22

    for (const row of section.rows) {
      const valueX = MARGIN + labelWidth
      const valueWidth = A4_LANDSCAPE.width - MARGIN - valueX
      const swatches = (row.swatches ?? []).slice(0, 24)
      const lines = wrapText({ text: row.value, size, width: valueWidth })
      const labelLines = wrapText({ text: row.label, size, width: labelWidth - 12 })
      const tall = Math.max(labelLines.length, lines.length) * lineHeight + (swatches.length ? 16 : 0) + 4
      const at = room(tall)
      labelLines.forEach((line, index) => at.text(MARGIN, y + 9 + index * lineHeight, line, { size, color: MUTED }))
      swatches.forEach((color, index) => at.rect(valueX + index * 16, y, 12, 12, { fill: color, stroke: { color: LINE, width: 0.5 } }))
      const textTop = y + (swatches.length ? 16 : 0)
      lines.forEach((line, index) => at.text(valueX, textTop + 9 + index * lineHeight, line, { size }))
      y += tall
      at.line(MARGIN, y - 2, A4_LANDSCAPE.width - MARGIN, y - 2, { color: '#ece8e1', width: 0.5 })
    }

    y += 10
  }
}

/** Pieces at 1 : n, on as many pages as they need, each with a scale bar. */
function patternPages(pdf: PdfDocument, pieces: readonly ExportPiece[], frame: { title: string; date: string }) {
  const area = { x: MARGIN, y: CONTENT_TOP + 8, width: A4_LANDSCAPE.width - 2 * MARGIN, height: A4_LANDSCAPE.height - CONTENT_TOP - MARGIN - 48 }
  const denominator = choosePatternScale({ pieces, area })
  const k = PT_PER_MM / denominator
  const placed = packPieces({ pieces, area, denominator })
  const pages: PdfPage[] = []

  for (const { index, page: pageIndex, box } of placed) {
    if (!pages[pageIndex]) {
      const page = pdf.addPage()
      header(page, { ...frame, heading: `Pattern pieces · scale 1:${denominator}`, pageNumber: pdf.pages.length })
      // A 100 mm bar, to check the print's scale with a ruler.
      const barY = page.height - MARGIN - 18
      const bar = 100 * k
      page.line(MARGIN, barY, MARGIN + bar, barY, { width: 1.5 })
      page.line(MARGIN, barY - 4, MARGIN, barY + 4, { width: 1 })
      page.line(MARGIN + bar, barY - 4, MARGIN + bar, barY + 4, { width: 1 })
      page.text(MARGIN + bar + 8, barY + 3, `100 mm at 1:${denominator} (print at 100%). Solid: cut line. Dashed: sew line, ${SEAM_ALLOWANCE_MM} mm allowance. Letters pair the edges sewn together.`, {
        size: 8,
        color: MUTED,
      })
      pages[pageIndex] = page
    }

    const page = pages[pageIndex]!
    const piece = pieces[index]!
    const toPage = ([x, y]: Point2): Point2 => [box.x + (x - piece.bounds.minX) * k, box.y + (piece.bounds.maxY - y) * k]
    page.path(piece.cutLine.map(toPage), { closed: true, fill: '#fbfaf7', stroke: { color: INK, width: 0.75 } })
    page.path(piece.sewLine.map(toPage), { closed: true, stroke: { color: ACCENT, width: 0.5, dash: [3, 2] } })

    for (const hole of piece.holes) {
      page.path(hole.cutLine.map(toPage), { closed: true, fill: '#ffffff', stroke: { color: INK, width: 0.75 } })
      page.path(hole.sewLine.map(toPage), { closed: true, stroke: { color: ACCENT, width: 0.5, dash: [3, 2] } })
    }

    for (const notch of piece.notches) {
      const [x1, y1] = toPage(notch.at)
      const [x2, y2] = toPage([notch.at[0] + notch.out[0] * SEAM_ALLOWANCE_MM, notch.at[1] + notch.out[1] * SEAM_ALLOWANCE_MM])
      page.line(x1, y1, x2, y2, { width: 0.75 })
    }

    const [g1, g2] = piece.grain.map(toPage)
    page.line(g1![0], g1![1], g2![0], g2![1], { width: 0.5, color: MUTED })
    page.path(
      [
        [g2![0] - 3, g2![1] + 5],
        [g2![0], g2![1]],
        [g2![0] + 3, g2![1] + 5],
      ],
      { stroke: { width: 0.5, color: MUTED } },
    )

    for (const seam of piece.seams) {
      const [x, y] = toPage(seam.labelAt)
      page.text(x, y + 2, `${seam.label} ${formatMm(seam.lengthMm)}`, { size: 6, color: ACCENT, align: 'center' })
    }

    const middle = box.x + box.width / 2
    page.text(middle, box.y + box.height + 11, fitText({ text: `${piece.label}${piece.mirrored ? ' (mirrored)' : ''}`, size: 8, width: Math.max(box.width, 80), bold: true }), {
      size: 8,
      bold: true,
      align: 'center',
    })
    page.text(middle, box.y + box.height + PIECE_CAPTION_PT - 4, `${formatMm(piece.widthMm)} × ${formatMm(piece.heightMm)}`, { size: 7, color: MUTED, align: 'center' })
  }
}

export function techPackPdf({
  title,
  date,
  views,
  sides,
  sections,
  pieces,
}: {
  title: string
  date: Date
  /** The 3D views, each with its angle as a caption. */
  views: readonly TechPackPicture[]
  /** Every flat side on one sheet, or null. */
  sides: TechPackPicture | null
  sections: readonly SpecSection[]
  pieces: readonly ExportPiece[]
}) {
  const pdf = new PdfDocument({ title: `${title || 'Untitled design'}: spec sheet`, date })
  const frame = { title, date: date.toISOString().slice(0, 10) }

  if (views.length > 0) {
    picturesPage(pdf, views, '3D views', frame)
  }

  if (sides) {
    picturesPage(pdf, [sides], 'Flat sides', frame)
  }

  specPages(pdf, sections, frame)

  if (pieces.length > 0) {
    patternPages(pdf, pieces, frame)
  }

  return pdf.toBytes()
}
