import { mirrorOutline } from '../pattern/mirror.ts'
import { PATTERN_LIMITS, type PatternPoint } from '../pattern/pattern-document.ts'
import { type ImportedPiece, fitPiece } from './pieces.ts'
import type { FileKind } from './raw.ts'
import { readDxf } from './read-dxf.ts'
import { readSvg } from './read-svg.ts'

/**
 * A pattern file read into pieces: DXF-AAMA/ASTM or SVG, told apart by
 * name and content. A piece that is the mirror image of an earlier one
 * (a left sleeve of the right) is kept as its mirror, as our own patterns
 * hold it.
 */
export type ImportedPattern = {
  kind: FileKind
  pieces: ImportedPiece[]
  /** A mirror's key to the key of the piece it mirrors. */
  mirrors: Record<string, string>
  notes: string[]
}

export type ReadPatternResult = { ok: true; pattern: ImportedPattern } | { ok: false; message: string }

/** The most bytes we read: a pattern file is text, and a big one is a few hundred KB. */
export const PATTERN_FILE_MAX_BYTES = 8 * 1024 * 1024

export function fileKind({ name, text }: { name: string; text: string }): FileKind | null {
  const lower = name.toLowerCase()

  if (lower.endsWith('.dxf')) return 'dxf'
  if (lower.endsWith('.svg')) return 'svg'

  const head = text.slice(0, 2048).trimStart()

  if (head.startsWith('<') && /<svg[\s>]/i.test(text.slice(0, 8192))) return 'svg'
  if (/^0\s*\r?\n\s*SECTION/.test(head)) return 'dxf'

  return null
}

function samePoint(a: PatternPoint, b: PatternPoint, dx: number, dy: number, tolerance: number) {
  const near = (p: number, q: number) => Math.abs(p - q) <= tolerance
  const handle = (h: [number, number] | undefined, g: [number, number] | undefined) => (!h && !g) || (h && g && near(h[0], g[0]) && near(h[1], g[1])) || false
  return near(a.x + dx, b.x) && near(a.y + dy, b.y) && handle(a.hi, b.hi) && handle(a.ho, b.ho)
}

/** Whether `other` is `piece` flipped (any start point, anywhere), and so its mirror. */
export function isMirrorOf(piece: ImportedPiece, other: ImportedPiece) {
  const flipped = mirrorOutline(piece.outline)
  const n = flipped.length

  if (n !== other.outline.length || piece.holes.length !== other.holes.length) {
    return false
  }

  const tolerance = piece.exact && other.exact ? 0 : 1

  for (let shift = 0; shift < n; shift += 1) {
    const dx = other.outline[shift]!.x - flipped[0]!.x
    const dy = other.outline[shift]!.y - flipped[0]!.y

    if (flipped.every((point, k) => samePoint(point, other.outline[(k + shift) % n]!, dx, dy, tolerance))) {
      return true
    }
  }

  return false
}

/** Whether `other` is `piece` moved, not flipped. */
function isCopyOf(piece: ImportedPiece, other: ImportedPiece) {
  const n = piece.outline.length

  if (n !== other.outline.length) {
    return false
  }

  for (let shift = 0; shift < n; shift += 1) {
    const dx = other.outline[shift]!.x - piece.outline[0]!.x
    const dy = other.outline[shift]!.y - piece.outline[0]!.y

    if (piece.outline.every((point, k) => samePoint(point, other.outline[(k + shift) % n]!, dx, dy, 0))) {
      return true
    }
  }

  return false
}

/** "Left sleeve" and "Right sleeve": one name each side of the body. */
function leftAndRight(a: string, b: string) {
  const side = (name: string) => (/\b(left|l)\b/i.test(name) ? 'left' : /\b(right|r)\b/i.test(name) ? 'right' : null)
  const bare = (name: string) => name.replace(/\b(left|right|l|r)\b/gi, '').replace(/\s+/g, ' ').trim().toLowerCase()
  const sides = [side(a), side(b)]
  return sides.includes('left') && sides.includes('right') && bare(a) === bare(b)
}

/**
 * A mirror pair: one flipped is the other, and it's plainly a pair (the
 * shape isn't the same both ways, or the file says it's flipped, or the
 * names are a left and a right). A symmetric front and back stay two pieces.
 * A file that marks some pieces flipped says which are mirrors: two front
 * panels cut as mirror images but drawn each in full stay two pieces.
 */
function mirrorPair(source: ImportedPiece, piece: ImportedPiece, marked: boolean) {
  if (marked) {
    return piece.mirrored && isMirrorOf(source, piece)
  }

  return isMirrorOf(source, piece) && (!isCopyOf(source, piece) || piece.mirrored || leftAndRight(source.name, piece.name))
}

export function readPatternFile({ name, text }: { name: string; text: string }): ReadPatternResult {
  const kind = fileKind({ name, text })

  if (!kind) {
    return { ok: false, message: 'Bring a DXF (AAMA or ASTM) or an SVG pattern file.' }
  }

  const read = kind === 'dxf' ? readDxf(text) : readSvg(text)

  if (!read.ok) {
    return read
  }

  const notes = [...read.notes]
  const pieces: ImportedPiece[] = []
  const taken = new Set<string>()

  for (const raw of read.pieces) {
    const fitted = fitPiece({ raw, taken })

    if (!fitted.ok) {
      notes.push(fitted.message)
      continue
    }

    taken.add(fitted.piece.key)
    pieces.push(fitted.piece)
  }

  if (pieces.length === 0) {
    return { ok: false, message: notes[notes.length - 1] ?? 'No pieces could be read from that file.' }
  }

  if (pieces.length > PATTERN_LIMITS.pieces) {
    return { ok: false, message: `That file has ${pieces.length} pieces; a pattern can have ${PATTERN_LIMITS.pieces} at most.` }
  }

  if (pieces.some((piece) => !piece.exact)) {
    notes.push('Some curves were redrawn to within half a millimetre of the file.')
  }

  const mirrors: Record<string, string> = {}
  const marked = pieces.some((piece) => piece.mirrored)

  pieces.forEach((piece, j) => {
    for (const source of pieces.slice(0, j)) {
      if (!mirrors[source.key] && !Object.values(mirrors).includes(piece.key) && mirrorPair(source, piece, marked)) {
        mirrors[piece.key] = source.key
        break
      }
    }
  })

  return { ok: true, pattern: { kind, pieces, mirrors, notes } }
}
