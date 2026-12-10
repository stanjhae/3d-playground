import type { Point2 } from '../pattern/triangulate.ts'
import { SEAM_ALLOWANCE_MM, formatMm, type ExportPiece } from './pattern-pieces.ts'
import { A4_LANDSCAPE, PT_PER_MM, PdfDocument, type PdfPage, fitText } from './pdf-writer.ts'
import { PIECE_CAPTION_PT, choosePatternScale, packPieces, wrapText } from './tech-pack-layout.ts'
import { SAMPLING_STATUS } from './sampling-draft.ts'
import type { SpecSection, SpecTable } from './tech-pack-spec.ts'

/**
 * The spec sheet (M5): an A4 landscape PDF with the garment's 3D views, its
 * flat sides, a page of specifications, and, for a Pattern-mode design,
 * every piece drawn to a stated scale with its seams measured in mm. A
 * sampling draft: every page's footer says it isn't approved for bulk.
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

function header(
  page: PdfPage,
  { title, heading, pageNumber, date, designer }: { title: string; heading: string; pageNumber: number; date: string; designer?: string | null },
) {
  page.text(MARGIN, MARGIN + 14, fitText({ text: title || 'Untitled design', size: 16, width: 460, bold: true }), { size: 16, bold: true })
  // Only a published design names its designer, by the public name they chose (`exportCredit`).
  if (designer) {
    page.text(MARGIN, MARGIN + 35, fitText({ text: `Designer: ${designer}`, size: 8, width: 460 }), { size: 8, color: MUTED })
  }
  page.text(page.width - MARGIN, MARGIN + 14, heading, { size: 11, color: MUTED, align: 'right' })
  page.line(MARGIN, MARGIN + 24, page.width - MARGIN, MARGIN + 24, { color: LINE, width: 0.75 })
  // The status on every page, so a page printed on its own still says what it is.
  page.text(MARGIN, page.height - MARGIN + 3, SAMPLING_STATUS, { size: 8, bold: true, color: ACCENT })
  page.text(MARGIN, page.height - MARGIN + 14, `Fashion Leader Vote · spec sheet · sampling draft · ${date}`, { size: 8, color: MUTED })
  page.text(page.width - MARGIN, page.height - MARGIN + 14, `Page ${pageNumber}`, { size: 8, color: MUTED, align: 'right' })
}

const CONTENT_TOP = MARGIN + 40

/** What every page's header and footer say. */
type Frame = { title: string; date: string; designer?: string | null }

/** A table no taller than this, points, starts on a new page rather than split. */
const SHORT_TABLE_PT = 220

function picturesPage(
  pdf: PdfDocument,
  pictures: readonly TechPackPicture[],
  heading: string,
  frame: Frame,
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

function specPages(pdf: PdfDocument, sections: readonly SpecSection[], frame: Frame) {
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

  const contentWidth = A4_LANDSCAPE.width - 2 * MARGIN

  const cellSize = 8
  const cellLine = 10
  const pad = 3

  /** A table's columns across the page and each row's wrapped cells and height, points. */
  const tableLayout = (table: SpecTable) => {
    const total = table.columns.reduce((sum, column) => sum + column.width, 0)
    const widths = table.columns.map((column) => (column.width / total) * contentWidth)
    const lefts = widths.map((_, index) => MARGIN + widths.slice(0, index).reduce((sum, width) => sum + width, 0))
    const wrap = (text: string, index: number, bold = false) => wrapText({ text, size: cellSize, width: widths[index]! - 2 * pad, bold })
    const headerLines = table.columns.map((column, index) => wrap(column.title, index, true))
    const rows = table.rows.map((row) => {
      const lines = row.map((cell, index) => wrap(cell, index))
      return { lines, tall: Math.max(table.minRowHeight ?? 0, Math.max(...lines.map((cell) => cell.length)) * cellLine + 2 * pad) }
    })
    const headerHeight = Math.max(...headerLines.map((lines) => lines.length)) * cellLine + 2 * pad
    return { widths, lefts, headerLines, headerHeight, rows, height: headerHeight + rows.reduce((sum, row) => sum + row.tall, 0) }
  }

  /** A table across the page, its header again at the top of each page it runs onto. */
  const drawTable = (table: SpecTable) => {
    const { widths, lefts, headerLines, headerHeight, rows } = tableLayout(table)
    const cells = (at: PdfPage, texts: string[][], { bold, color }: { bold: boolean; color: string }) =>
      texts.forEach((lines, index) => {
        const right = table.columns[index]!.align === 'right'
        const x = right ? lefts[index]! + widths[index]! - pad : lefts[index]! + pad
        lines.forEach((text, line) => at.text(x, y + pad + 7 + line * cellLine, text, { size: cellSize, bold, color, align: right ? 'right' : 'left' }))
      })
    const columnLines = (at: PdfPage, from: number, to: number) =>
      lefts.slice(1).forEach((x) => at.line(x, from, x, to, { color: '#ece8e1', width: 0.5 }))
    const header = (at: PdfPage) => {
      at.rect(MARGIN, y, contentWidth, headerHeight, { fill: '#f3f0ea' })
      cells(at, headerLines, { bold: true, color: MUTED })
      y += headerHeight
    }

    header(room(headerHeight + (rows[0]?.tall ?? 0)))

    for (const { lines, tall } of rows) {
      const before = page
      let at = room(tall)

      if (at !== before) {
        header(at)
        at = room(tall)
      }

      cells(at, lines, { bold: false, color: INK })
      columnLines(at, y, y + tall)
      y += tall
      at.line(MARGIN, y, MARGIN + contentWidth, y, { color: '#ece8e1', width: 0.5 })
    }
  }

  for (const section of sections) {
    const noteLines = section.note ? wrapText({ text: section.note, size: 8, width: contentWidth }) : []
    const layout = section.table ? tableLayout(section.table) : null
    // A title keeps its note and first rows with it; a short table (the approvals) stays whole on one page.
    const keep = layout ? (layout.height <= SHORT_TABLE_PT ? layout.height : layout.headerHeight + (layout.rows[0]?.tall ?? 0)) : 18
    room(26 + noteLines.length * 10 + keep).text(MARGIN, y + 12, section.title, { size: 11, bold: true })
    y += 22
    noteLines.forEach((line, index) => page!.text(MARGIN, y + 6 + index * 10, line, { size: 8, color: MUTED }))
    y += noteLines.length ? noteLines.length * 10 + 4 : 0

    if (section.table) {
      drawTable(section.table)
      y += 14
      continue
    }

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
function patternPages(pdf: PdfDocument, pieces: readonly ExportPiece[], frame: Frame) {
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

/**
 * The day as the person making the sheet sees it (YYYY-MM-DD), the same day
 * as the file's name (`exportFileName`): the UTC day read "9 Dec" on a sheet
 * made on the 10th east of Greenwich (expert audit P1-3).
 */
export function localDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

export function techPackPdf({
  title,
  date,
  views,
  sides,
  sections,
  pieces,
  designer,
}: {
  title: string
  /** The public name it was published under; left out when unpublished. */
  designer?: string | null
  date: Date
  /** The 3D views, each with its angle as a caption. */
  views: readonly TechPackPicture[]
  /** Every flat side on one sheet, or null. */
  sides: TechPackPicture | null
  sections: readonly SpecSection[]
  pieces: readonly ExportPiece[]
}) {
  const pdf = new PdfDocument({ title: `${title || 'Untitled design'}: spec sheet`, date })
  const frame = { title, date: localDay(date), designer }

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
