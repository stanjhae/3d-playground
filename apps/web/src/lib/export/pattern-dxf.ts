import type { Point2 } from '../pattern/triangulate.ts'
import { DEFAULT_FIT_SIZE } from '../fit-estimate.ts'
import { ALLOWANCES, type Allowances, NOTCH_DEPTH_MM, type ExportPiece, type GradedCheck, gradedCheckLines, type SizedPieces } from './pattern-pieces.ts'
import { pocketPrintText, sewnEdgesText } from '../pattern/trims.ts'
import { SVG_GAP_MM } from './pattern-svg.ts'

/**
 * Pattern pieces as a DXF that pattern CAD reads (CLO 3D, Browzwear, Gerber,
 * Lectra, Optitex, Valentina): R12 text in the AAMA/ASTM D6673 layout,
 * millimetres, y up. Each piece is a BLOCK placed once, with its layers by number:
 *   1 cut line (the piece's boundary) and the piece's keyword text
 *   2 turn points · 3 curve points (each a vertex of the layer 1 boundary)
 *   4 notches (from the cut line, `NOTCH_DEPTH_MM` in) · 7 grain line
 *   8 internal lines (where a pocket is sewn on) · 11 cut-outs · 13 drill holes (buttons)
 *   14 sew line · 15 free-form notes (seam allowance, seam lengths, sew-onto, buttons)
 *
 * The keyword lines AAMA readers look for in a block (Gerber's, and
 * Valentina's AAMA writer's) are on layer 1: `Piece Name:`, `Size:`,
 * `Quantity:`, `Material:`, and any `Annotation:`. The style's own lines
 * (`Style Name:`, `Sample Size:`, `Size List:`, `Units:`, `Annotation:`)
 * are once, outside the blocks, on layer 1 too.
 *
 * Graded (`sizes`), there is one block per piece per size, named
 * `<piece>_<size>` with its own `Size:` note, and the sample size named once
 * in the style notes. CAD imports read per-size blocks more reliably than a
 * separate grade rule (.RUL) file, which tends to get lost on the way.
 */

export const DXF_LAYERS = { cut: '1', turn: '2', curve: '3', notch: '4', grain: '7', internal: '8', hole: '11', drill: '13', sew: '14', note: '15' } as const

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

/** A piece's block name in one size of a graded set: the size kept whole however long the id. */
export function dxfSizedBlockName({ id, size }: { id: string; size: string }) {
  const suffix = `_${dxfBlockName(size)}`
  return `${dxfBlockName(id).slice(0, 31 - suffix.length)}${suffix}`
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

/**
 * The pieces as one DXF: `pieces` in one size, the size the pattern is
 * drawn in (`sampleSize`); or `sizes`, a graded set, one row of blocks
 * per size, `sampleSize` the one the others were graded from, and
 * `check` what grading couldn't keep true (an `Annotation:` each).
 */
export function patternDxf({
  pieces = [],
  sizes,
  sampleSize = DEFAULT_FIT_SIZE,
  title,
  allowances = ALLOWANCES,
  check,
  copyright,
}: {
  pieces?: readonly ExportPiece[]
  sizes?: readonly SizedPieces[]
  sampleSize?: string
  title: string
  allowances?: Allowances
  check?: GradedCheck
  /** "© 2026 Ana, CC BY 4.0" (`exportCredit`): one more style annotation. */
  copyright?: string
}) {
  const out = new Writer()
  const graded = sizes !== undefined
  // One size keeps its blocks named by piece alone, as before grading.
  const sets = (sizes ?? [{ size: sampleSize, pieces }]).map(({ size, pieces: members }) => ({
    size,
    pieces: members,
    names: members.map((piece) => (graded ? dxfSizedBlockName({ id: piece.id, size }) : dxfBlockName(piece.id))),
  }))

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

  for (const set of sets) {
    set.pieces.forEach((piece, index) => {
      const name = set.names[index]!
      out.pair(0, 'BLOCK').pair(8, '0').pair(2, name).pair(70, '0').pair(10, 0).pair(20, 0).pair(30, 0).pair(3, name)
      out.polyline(DXF_LAYERS.cut, piece.cutLine, true)
      out.polyline(DXF_LAYERS.sew, piece.sewLine, true)

      // The outline's own points, before its curves were flattened: where it turns, and where it curves on through.
      for (const vertex of piece.vertices) {
        out.point(vertex.smooth ? DXF_LAYERS.curve : DXF_LAYERS.turn, vertex.at)
      }

      for (const hole of piece.holes) {
        out.polyline(DXF_LAYERS.hole, hole.cutLine, true)
        out.polyline(DXF_LAYERS.sew, hole.sewLine, true)
      }

      // A notch is a short cut in from the cut line, short of the sew line: a balance mark, or a seam's end partway along an edge.
      for (const notch of piece.notches) {
        out.line(DXF_LAYERS.notch, notch.cut, [notch.cut[0] - notch.out[0] * NOTCH_DEPTH_MM, notch.cut[1] - notch.out[1] * NOTCH_DEPTH_MM])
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
      // The keyword lines on layer 1, where AAMA readers look for them; the rest are notes.
      const keywords = [`Piece Name: ${piece.label || piece.id}`, `Size: ${set.size}`, `Quantity: ${piece.cut.quantity}`, ...(piece.fabric ? [`Material: ${piece.fabric}`] : [])]
      // The seam allowance first: an importer reads that line (ours does); hem and neckline after it.
      const notes = [
        `Seam allowance: ${allowances.seam} mm`,
        ...(allowances.hem !== allowances.seam ? [`Hem allowance: ${allowances.hem} mm`] : []),
        ...(allowances.neck !== allowances.seam ? [`Neckline allowance: ${allowances.neck} mm`] : []),
        piece.cut.note,
        ...(piece.sewnOnto ? [`Sew onto ${piece.sewnOnto.label}: ${sewnEdgesText(piece.sewnOnto.edges)}`, pocketPrintText({ print: piece.sewnOnto.print, host: piece.sewnOnto.label })] : []),
        ...piece.marks.buttons.map((button) => `Button at ${button.at[0]}, ${button.at[1]}: ${button.sizeMm} mm`),
        ...piece.seams.map((seam) => `Seam ${seam.label}: ${Math.round(seam.lengthMm * 10) / 10} mm to ${seam.joins}`),
        // Which layer 4 notches are balance marks (where each starts on the cut line), so our importer matches them along a seam instead of ending one there.
        ...piece.notches.filter((notch) => notch.balance).map((notch) => `Balance notch: ${Math.round(notch.cut[0] * 10) / 10}, ${Math.round(notch.cut[1] * 10) / 10}`),
      ]
      const lines = [...keywords.map((text) => ({ layer: DXF_LAYERS.cut, text })), ...notes.map((text) => ({ layer: DXF_LAYERS.note, text }))]
      lines.forEach(({ layer, text }, line) => out.text(layer, [middle[0], middle[1] - line * 8], 5, text))
      out.pair(0, 'ENDBLK').pair(8, '0')
    })
  }

  out.pair(0, 'ENDSEC')

  out.pair(0, 'SECTION').pair(2, 'ENTITIES')
  // The style's notes, once, outside the blocks.
  const style = [
    `Style Name: ${title || 'Untitled design'}`,
    `Sample Size: ${sampleSize}`,
    ...(graded ? [`Size List: ${sets.map((set) => set.size).join(' ')}`] : []),
    'Units: METRIC',
    ...(graded ? ["Annotation: Graded draft from FLV's own grade rules, not a size standard. Have a pattern maker check it before cutting."] : []),
    ...(check ? gradedCheckLines(check).map((line) => `Annotation: ${line}`) : []),
    // DXF text is ASCII (`asciiOnly` would drop the sign), so © is written (c).
    ...(copyright ? [`Annotation: ${copyright.replace(/©/g, '(c)')}`] : []),
  ]
  style.forEach((note, line) => out.text(DXF_LAYERS.cut, [0, -20 - line * 10], 5, note))
  // Each size a row of its pieces side by side, the smallest at the bottom.
  let row = 0

  for (const set of sets) {
    let cursor = 0

    set.pieces.forEach((piece, index) => {
      out.pair(0, 'INSERT').pair(8, '0').pair(2, set.names[index]!).pair(10, cursor - piece.bounds.minX).pair(20, row - piece.bounds.minY).pair(30, 0)
      cursor += piece.widthMm + SVG_GAP_MM
    })

    row += Math.max(0, ...set.pieces.map((piece) => piece.heightMm)) + SVG_GAP_MM
  }

  out.pair(0, 'ENDSEC')
  out.pair(0, 'EOF')
  return out.toString()
}
