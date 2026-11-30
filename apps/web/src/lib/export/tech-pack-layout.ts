import type { ExportPiece } from './pattern-pieces.ts'
import { PT_PER_MM, textWidth } from './pdf-writer.ts'

/**
 * Where things go on a tech pack's pages, as plain maths: the scale the
 * pattern pieces are drawn at, how they pack onto pages, and how a long
 * line of text wraps. Points, from the page's top-left.
 */

/** Drawing scales a pattern maker reads at a glance, largest first. */
export const PATTERN_SCALES = [1, 2, 4, 5, 8, 10, 20, 25, 50] as const

export type Box = { x: number; y: number; width: number; height: number }

/** Room each piece keeps for its name and size under it, points. */
export const PIECE_CAPTION_PT = 26
const PIECE_GAP_PT = 18

/** The largest standard scale (1 : n) at which every piece fits `area` on its own, with its caption. */
export function choosePatternScale({ pieces, area }: { pieces: readonly Pick<ExportPiece, 'widthMm' | 'heightMm'>[]; area: { width: number; height: number } }) {
  const fits = (denominator: number) =>
    pieces.every(
      (piece) =>
        (piece.widthMm * PT_PER_MM) / denominator <= area.width && (piece.heightMm * PT_PER_MM) / denominator + PIECE_CAPTION_PT <= area.height,
    )

  return PATTERN_SCALES.find(fits) ?? PATTERN_SCALES[PATTERN_SCALES.length - 1]
}

export type PlacedOnPage = { index: number; page: number; box: Box }

/**
 * Pieces in rows across the area at 1 : `denominator`, a new page when a
 * row would run off the bottom. Each box is the piece's cut extent; its
 * caption sits under it.
 */
export function packPieces({
  pieces,
  area,
  denominator,
}: {
  pieces: readonly Pick<ExportPiece, 'widthMm' | 'heightMm'>[]
  area: Box
  denominator: number
}): PlacedOnPage[] {
  const placed: PlacedOnPage[] = []
  let page = 0
  let x = area.x
  let y = area.y
  let rowHeight = 0

  pieces.forEach((piece, index) => {
    const width = (piece.widthMm * PT_PER_MM) / denominator
    const height = (piece.heightMm * PT_PER_MM) / denominator
    const tall = height + PIECE_CAPTION_PT

    if (x > area.x && x + width > area.x + area.width) {
      x = area.x
      y += rowHeight + PIECE_GAP_PT
      rowHeight = 0
    }

    if (y > area.y && y + tall > area.y + area.height) {
      page += 1
      x = area.x
      y = area.y
      rowHeight = 0
    }

    placed.push({ index, page, box: { x, y, width, height } })
    x += width + PIECE_GAP_PT
    rowHeight = Math.max(rowHeight, tall)
  })

  return placed
}

/** `text` broken into lines no wider than `width` in Helvetica at `size`. */
export function wrapText({ text, size, width, bold = false }: { text: string; size: number; width: number; bold?: boolean }) {
  const lines: string[] = []
  let line = ''

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word

    if (line && textWidth({ text: next, size, bold }) > width) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }

  if (line) {
    lines.push(line)
  }

  return lines.length ? lines : ['']
}
