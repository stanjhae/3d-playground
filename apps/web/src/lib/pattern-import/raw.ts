import type { Point2 } from '../pattern/triangulate.ts'
import type { Subpath } from './svg-path.ts'

/**
 * A piece as a file reader finds it, before fitting: millimetres, y up,
 * in whatever frame the file drew it. The readers (`read-dxf.ts`,
 * `read-svg.ts`) make these; `pieces.ts` turns them into pattern points.
 */
export type RawPiece = {
  name: string
  /** The finished edge (sew line) when the file has one, else its only outline. */
  outline: { ring: Point2[]; breaks?: number[]; smooth?: number[] } | { curves: Subpath }
  /** Cut-outs, each a closed ring (either way round). */
  holes: Point2[][]
  /** Notches: a short line (outer end first) or a point, somewhere on or across the edge. */
  notches: { from: Point2; to?: Point2; /** A balance mark along a seam (our exports say which), not a seam's end. */ balance?: boolean }[]
  /** How many to cut (AAMA `Quantity:`, "Cut 2"). */
  quantity: number
  material: string | null
  /** Drawn flipped (an `(mirrored)` label, an insert scaled −1 across). */
  mirrored: boolean
  /** Our own exports name each seam on both its pieces (`Seam A: 412 mm to Back`). */
  seamHints: SeamHint[]
  /** The seam allowance the file drew round the edge, when it drew one. */
  allowanceMm: number | null
  /** True when the coordinates are the piece's own frame (an AAMA block), so they're kept. */
  ownFrame: boolean
}

export type SeamHint = { label: string; lengthMm: number | null; joins: string | null; at: Point2 | null }

export type FileKind = 'dxf' | 'svg'

export type ReadResult = { ok: true; kind: FileKind; pieces: RawPiece[]; notes: string[] } | { ok: false; message: string }

/** "Seam A: 412.3 mm to Back" (DXF note) or "A 41.2 cm" (SVG label). */
export function parseSeamHint(text: string, at: Point2 | null = null): SeamHint | null {
  const note = /^Seam\s+([A-Z]{1,3}):\s*([\d.]+)\s*mm\s+to\s+(.+)$/.exec(text.trim())

  if (note) {
    return { label: note[1]!, lengthMm: Number(note[2]), joins: note[3]!.trim(), at }
  }

  const label = /^([A-Z]{1,3})\s+([\d.]+)\s*(mm|cm)$/.exec(text.trim())
  return label ? { label: label[1]!, lengthMm: Number(label[2]) * (label[3] === 'cm' ? 10 : 1), joins: null, at } : null
}

/** "Cut 2", "Quantity: 2", "x2": how many, else 1. */
export function quantityFrom(texts: readonly string[]) {
  for (const text of texts) {
    const match = /(?:quantity\s*:\s*|cut\s+|\bx\s*)(\d{1,2})\b/i.exec(text)

    if (match) {
      return Math.max(1, Math.min(8, Number(match[1])))
    }
  }

  return 1
}
