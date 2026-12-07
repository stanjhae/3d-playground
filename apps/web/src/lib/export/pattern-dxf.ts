import type { Point2 } from '../pattern/triangulate.ts'
import { SEAM_ALLOWANCE_MM, type ExportPiece } from './pattern-pieces.ts'
import { pocketPrintText, sewnEdgesText } from '../pattern/trims.ts'
import { SVG_GAP_MM } from './pattern-svg.ts'

/**
 * Pattern pieces as a DXF that pattern CAD reads (CLO 3D, Browzwear, Gerber,
 * Lectra): R12 text in the AAMA/ASTM layout, millimetres, y up. Each piece
 * is a BLOCK placed once, with its layers by number:
 *   1 cut line · 14 sew line · 4 notches · 7 grain line · 11 cut-outs · 15 notes
 *   8 internal lines (where a pocket is sewn on) · 13 drill holes (buttons)
 */

export const DXF_LAYERS = { cut: '1', notch: '4', grain: '7', internal: '8', hole: '11', drill: '13', sew: '14', note: '15' } as const

/** DXF text is 8-bit: plain ASCII is what every reader takes. */
function asciiOnly(text: string) {
  return text
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
}

/** A block name: letters, digits, `-` and `_`. */
export function dxfBlockName(id: string) {
  return id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 31) || 'piece'
}

const number = (value: number) => String(Math.round(value * 1000) / 1000)

class Writer {
  private lines: string[] = []

  pair(code: number, value: string | number) {
    this.lines.push(String(code), typeof value === 'number' ? number(value) : value)
    return this
  }

  polyline(layer: string, ring: readonly Point2[], closed: boolean) {
    this.pair(0, 'POLYLINE').pair(8, layer).pair(66, '1').pair(10, 0).pair(20, 0).pair(30, 0).pair(70, closed ? '1' : '0')

    for (const [x, y] of ring) {
      this.pair(0, 'VERTEX').pair(8, layer).pair(10, x).pair(20, y).pair(30, 0)
    }

    this.pair(0, 'SEQEND').pair(8, layer)
  }

  line(layer: string, a: Point2, b: Point2) {
    this.pair(0, 'LINE').pair(8, layer).pair(10, a[0]).pair(20, a[1]).pair(30, 0).pair(11, b[0]).pair(21, b[1]).pair(31, 0)
  }

  point(layer: string, at: Point2) {
    this.pair(0, 'POINT').pair(8, layer).pair(10, at[0]).pair(20, at[1]).pair(30, 0)
  }

  text(layer: string, at: Point2, height: number, value: string) {
    this.pair(0, 'TEXT').pair(8, layer).pair(10, at[0]).pair(20, at[1]).pair(30, 0).pair(40, height).pair(1, asciiOnly(value))
  }

  toString() {
    return `${this.lines.join('\r\n')}\r\n`
  }
}

export function patternDxf({
  pieces,
  title,
  allowance = SEAM_ALLOWANCE_MM,
}: {
  pieces: readonly ExportPiece[]
  title: string
  allowance?: number
}) {
  const out = new Writer()
  const names = pieces.map((piece) => dxfBlockName(piece.id))

  out.pair(0, 'SECTION').pair(2, 'HEADER')
  out.pair(9, '$ACADVER').pair(1, 'AC1009')
  // Millimetres: $INSUNITS 4, metric drawing.
  out.pair(9, '$INSUNITS').pair(70, '4')
  out.pair(9, '$MEASUREMENT').pair(70, '1')
  out.pair(0, 'ENDSEC')

  out.pair(0, 'SECTION').pair(2, 'TABLES')
  out.pair(0, 'TABLE').pair(2, 'LAYER').pair(70, String(Object.keys(DXF_LAYERS).length + 1))

  for (const layer of ['0', ...Object.values(DXF_LAYERS)]) {
    out.pair(0, 'LAYER').pair(2, layer).pair(70, '0').pair(62, '7').pair(6, 'CONTINUOUS')
  }

  out.pair(0, 'ENDTAB').pair(0, 'ENDSEC')

  out.pair(0, 'SECTION').pair(2, 'BLOCKS')

  pieces.forEach((piece, index) => {
    const name = names[index]!
    out.pair(0, 'BLOCK').pair(8, '0').pair(2, name).pair(70, '0').pair(10, 0).pair(20, 0).pair(30, 0).pair(3, name)
    out.polyline(DXF_LAYERS.cut, piece.cutLine, true)
    out.polyline(DXF_LAYERS.sew, piece.sewLine, true)

    for (const hole of piece.holes) {
      out.polyline(DXF_LAYERS.hole, hole.cutLine, true)
      out.polyline(DXF_LAYERS.sew, hole.sewLine, true)
    }

    // A notch sits on the cut line, straight out from the seam's end.
    for (const notch of piece.notches) {
      out.point(DXF_LAYERS.notch, [notch.at[0] + notch.out[0] * allowance, notch.at[1] + notch.out[1] * allowance])
    }

    // Trims: a pocket's placement as an internal line, a button as a drill hole.
    for (const ring of piece.marks.pockets) {
      out.polyline(DXF_LAYERS.internal, ring, true)
    }

    for (const button of piece.marks.buttons) {
      out.point(DXF_LAYERS.drill, button.at)
    }

    out.line(DXF_LAYERS.grain, piece.grain[0], piece.grain[1])
    const middle: Point2 = [(piece.bounds.minX + piece.bounds.maxX) / 2, (piece.bounds.minY + piece.bounds.maxY) / 2]
    const notes = [
      `Piece Name: ${piece.label || piece.id}`,
      `Quantity: 1`,
      ...(piece.fabric ? [`Material: ${piece.fabric}`] : []),
      `Seam allowance: ${allowance} mm`,
      ...(piece.sewnOnto ? [`Sew onto ${piece.sewnOnto.label}: ${sewnEdgesText(piece.sewnOnto.edges)}`, pocketPrintText({ print: piece.sewnOnto.print, host: piece.sewnOnto.label })] : []),
      ...piece.marks.buttons.map((button) => `Button at ${button.at[0]}, ${button.at[1]}: ${button.sizeMm} mm`),
      ...piece.seams.map((seam) => `Seam ${seam.label}: ${Math.round(seam.lengthMm * 10) / 10} mm to ${seam.joins}`),
    ]
    notes.forEach((note, line) => out.text(DXF_LAYERS.note, [middle[0], middle[1] - line * 8], 5, note))
    out.pair(0, 'ENDBLK').pair(8, '0')
  })

  out.pair(0, 'ENDSEC')

  out.pair(0, 'SECTION').pair(2, 'ENTITIES')
  out.text(DXF_LAYERS.cut, [0, -20], 5, `Style Name: ${title || 'Untitled design'}`)
  out.text(DXF_LAYERS.cut, [0, -30], 5, 'Units: METRIC')
  let cursor = 0

  pieces.forEach((piece, index) => {
    out.pair(0, 'INSERT').pair(8, '0').pair(2, names[index]!).pair(10, cursor - piece.bounds.minX).pair(20, -piece.bounds.minY).pair(30, 0)
    cursor += piece.widthMm + SVG_GAP_MM
  })

  out.pair(0, 'ENDSEC')
  out.pair(0, 'EOF')
  return out.toString()
}
