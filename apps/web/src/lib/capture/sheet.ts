/**
 * The paper sketch sheet: a page with an ArUco marker in each corner and a
 * drawing frame between them. A photo of it is rectified from the markers
 * (`rectify.ts`), so a sketch drawn in the frame comes back at true scale
 * whatever angle it was photographed from.
 *
 * Paper millimetres throughout: x right, y down from the page's top-left,
 * as the page reads.
 */

export type PaperSize = 'a4' | 'letter'

export type Paper = { id: PaperSize; label: string; width: number; height: number }

export const PAPERS: Record<PaperSize, Paper> = {
  a4: { id: 'a4', label: 'A4', width: 210, height: 297 },
  letter: { id: 'letter', label: 'US Letter', width: 215.9, height: 279.4 },
}

/** From the page edge to a marker: inside every home printer's margin. */
export const SHEET_MARGIN_MM = 12
/** A marker's black square, edge to edge: 8 cells of 2.5 mm. */
export const MARKER_MM = 20
/** Between a marker row and the drawing frame. */
const FRAME_GAP_MM = 8
/** The frame's line is left out of the trace: the picture starts this far inside it. */
export const FRAME_INSET_MM = 3

export type Corner = 'tl' | 'tr' | 'br' | 'bl'
export const CORNERS: readonly Corner[] = ['tl', 'tr', 'br', 'bl']

/**
 * The ArUco dictionary the sheet uses (js-aruco2's default, 36 bits with a
 * minimum distance of 12, so a smudged marker is never read as another),
 * and the ids in each corner: one set per paper size, so the photo says
 * which paper it is.
 */
export const MARKER_DICTIONARY = 'ARUCO_MIP_36h12'

export const MARKER_IDS: Record<PaperSize, Record<Corner, number>> = {
  a4: { tl: 0, tr: 1, br: 2, bl: 3 },
  letter: { tl: 4, tr: 5, br: 6, bl: 7 },
}

/**
 * Ids 0–7 of ARUCO_MIP_36h12 as 6 × 6 bits, row by row, 1 white
 * (`markers.test.ts` checks them against js-aruco2's own list). Kept here
 * so the sheet's PDF doesn't load the detector.
 */
export const MARKER_BITS: readonly string[] = [
  '110100101011011000111010000010011101',
  '011000000000000100010011010011100101',
  '000100100000011011111011111001110010',
  '111111111000101011010110110010110100',
  '100001011101101010011011110001001001',
  '101101000110000110101111111010011100',
  '011011011011010100011111111000010011',
  '010100100100100011000101010000011111',
]

export type Rect = { x: number; y: number; width: number; height: number }

/** Where each marker's black square sits on the page. */
export function markerRect({ paper, corner }: { paper: Paper; corner: Corner }): Rect {
  const right = paper.width - SHEET_MARGIN_MM - MARKER_MM
  const bottom = paper.height - SHEET_MARGIN_MM - MARKER_MM
  const x = corner === 'tl' || corner === 'bl' ? SHEET_MARGIN_MM : right
  const y = corner === 'tl' || corner === 'tr' ? SHEET_MARGIN_MM : bottom
  return { x, y, width: MARKER_MM, height: MARKER_MM }
}

/**
 * A marker's four corners on the page, in the order the detector reports
 * them for an upright marker: top-left, top-right, bottom-right,
 * bottom-left.
 */
export function markerCorners({ paper, corner }: { paper: Paper; corner: Corner }): [number, number][] {
  const { x, y, width, height } = markerRect({ paper, corner })
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ]
}

/** The drawing frame printed on the sheet. */
export function drawingFrame({ paper }: { paper: Paper }): Rect {
  const top = SHEET_MARGIN_MM + MARKER_MM + FRAME_GAP_MM
  return { x: SHEET_MARGIN_MM, y: top, width: paper.width - 2 * SHEET_MARGIN_MM, height: paper.height - 2 * top }
}

/** The part of the page a sheet photo is traced from: the frame, less its line. */
export function traceArea({ paper }: { paper: Paper }): Rect {
  const frame = drawingFrame({ paper })
  return {
    x: frame.x + FRAME_INSET_MM,
    y: frame.y + FRAME_INSET_MM,
    width: frame.width - 2 * FRAME_INSET_MM,
    height: frame.height - 2 * FRAME_INSET_MM,
  }
}

/** Which paper and corner a marker id belongs to, or null. */
export function markerPlace(id: number): { paper: PaperSize; corner: Corner } | null {
  for (const paper of Object.keys(MARKER_IDS) as PaperSize[]) {
    for (const corner of CORNERS) {
      if (MARKER_IDS[paper][corner] === id) {
        return { paper, corner }
      }
    }
  }

  return null
}
