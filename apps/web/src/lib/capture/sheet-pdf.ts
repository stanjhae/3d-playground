import { PT_PER_MM, PdfDocument, type PdfPage } from '../export/pdf-writer.ts'
import { CORNERS, MARKER_BITS, MARKER_IDS, type PaperSize, PAPERS, drawingFrame, markerRect } from './sheet.ts'

/**
 * The printable sketch sheet (`sheet.ts`) as a one-page PDF, drawn with the
 * studio's own PDF writer: four markers, the drawing frame, a centre mark
 * at its top and bottom, and a 5 cm bar to check the print came out at
 * actual size.
 */

const mm = (value: number) => value * PT_PER_MM

function drawMarker(page: PdfPage, id: number, rect: { x: number; y: number; width: number }) {
  const cell = rect.width / 8
  const bits = MARKER_BITS[id]!
  page.rect(mm(rect.x), mm(rect.y), mm(rect.width), mm(rect.width), { fill: '#000000' })

  for (let row = 0; row < 6; row += 1) {
    for (let column = 0; column < 6; column += 1) {
      if (bits[row * 6 + column] === '1') {
        // A hair larger, so neighbouring white cells print as one.
        page.rect(mm(rect.x + (column + 1) * cell) - 0.05, mm(rect.y + (row + 1) * cell) - 0.05, mm(cell) + 0.1, mm(cell) + 0.1, { fill: '#ffffff' })
      }
    }
  }
}

export function sketchSheetPdf({ paper: size, date }: { paper: PaperSize; date?: Date }): Uint8Array {
  const paper = PAPERS[size]
  const document = new PdfDocument({ title: `Paper sketch sheet (${paper.label})`, date })
  const page = document.addPage({ width: mm(paper.width), height: mm(paper.height) })

  for (const corner of CORNERS) {
    drawMarker(page, MARKER_IDS[size][corner], markerRect({ paper, corner }))
  }

  const frame = drawingFrame({ paper })
  const grey = { color: '#a7abb3', width: 0.6 }
  page.rect(mm(frame.x), mm(frame.y), mm(frame.width), mm(frame.height), { stroke: grey })
  // The centre line, marked outside the frame only, so it never touches a drawing.
  const centre = frame.x + frame.width / 2
  page.line(mm(centre), mm(frame.y - 5), mm(centre), mm(frame.y - 1), grey)
  page.line(mm(centre), mm(frame.y + frame.height + 1), mm(centre), mm(frame.y + frame.height + 5), grey)

  const textLeft = mm(frame.x + 26)
  const textRight = mm(paper.width - frame.x - 26)
  const middle = (textLeft + textRight) / 2
  page.text(middle, mm(19), 'Fashion Leader Vote: paper sketch sheet', { size: 10, bold: true, align: 'center' })
  page.text(middle, mm(24.5), 'Draw the front of one garment inside the frame, in dark pen, centred on the marks.', { size: 7.5, align: 'center' })
  page.text(middle, mm(28.5), 'Then photograph the whole sheet from above, with all four squares in view.', { size: 7.5, align: 'center' })

  const bottom = paper.height - 22
  page.text(middle, mm(bottom), `${paper.label}. Print at actual size (100%), not "fit to page".`, { size: 7.5, align: 'center' })
  // 5 cm, to check the print's scale with a ruler.
  const barLeft = middle - mm(25)
  page.line(barLeft, mm(bottom + 4), barLeft + mm(50), mm(bottom + 4), { color: '#1a1c22', width: 0.8 })

  for (const at of [0, 50]) {
    page.line(barLeft + mm(at), mm(bottom + 2.5), barLeft + mm(at), mm(bottom + 5.5), { color: '#1a1c22', width: 0.8 })
  }

  page.text(middle, mm(bottom + 9), '5 cm', { size: 7, align: 'center', color: '#5b6270' })
  return document.toBytes()
}
