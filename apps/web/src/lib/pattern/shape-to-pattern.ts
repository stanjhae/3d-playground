import type { GarmentShape } from '../garment-shape-params.ts'
import { expandPieces } from './mirror.ts'
import type { CanonicalPattern, PatternPiece } from './pattern-document.ts'
import type { PatternOp } from './pattern-ops.ts'

/**
 * The shape sliders (shape v1) as pattern edits, so a shaped design keeps
 * its look when it enters Pattern mode. Each fraction is taken of the
 * pattern's own measure, as the deformer takes it of the mesh's:
 * - a sleeve's length, cap to cuff;
 * - the body's armpit-to-hem length;
 * - the body's width below the armpits;
 * - the neckline: 0 to 1 is a drop of up to 8 cm, as in shape v1;
 * - the dress's hem flare: a fraction of the hem's width;
 * - trousers' legs: one `lengthen` of their mean, crotch to hem (the pattern
 *   lengthens both legs together, so two different legs come out even).
 * Trousers' waist width has no pattern edit yet and isn't carried over.
 * Nor is the length of an outfit's skirt, shorts or trousers (the suit, tailored
 * suit, and shirt & skirt): `lengthen` moves every body piece's hem, the
 * jacket's or shirt's too.
 */
const NECKLINE_DROP_MM = 80

/** Templates whose `bodyLength` is the skirt's, shorts' or trousers' under a jacket or shirt. */
const LOWER_LENGTH_TEMPLATES = new Set(['suit', 'tailored', 'mixed'])

function heightOf(piece: { outline: { y: number }[] }) {
  const ys = piece.outline.map((point) => point.y)
  return Math.max(...ys) - Math.min(...ys)
}

function rolePoints(piece: Pick<PatternPiece, 'roles'> & { outline: { id: string; x: number; y: number }[] }, role: 'hem' | 'armhole' | 'side') {
  const ids = new Set(piece.roles?.[role] ?? [])
  return piece.outline.filter((point) => ids.has(point.id))
}

export function shapeToOps({ shape, pattern }: { shape: GarmentShape; pattern: CanonicalPattern }): PatternOp[] {
  const pieces = expandPieces({ pattern })
  const front = pieces.find((piece) => piece.place.anchor === 'front') ?? pieces[0]!
  const ops: PatternOp[] = []

  const sleeve = (side: 'left' | 'right', fraction: number) => {
    const piece = pieces.find((entry) => entry.place.anchor === `arm-${side}`)

    if (piece && fraction !== 0) {
      ops.push({ op: 'sleeve', side, mm: Math.round(fraction * heightOf(piece)) })
    }
  }

  sleeve('left', shape.leftSleeveLength ?? 0)
  sleeve('right', shape.rightSleeveLength ?? 0)

  const bodyLength = shape.bodyLength ?? 0
  const bodyWidth = shape.bodyWidth ?? 0
  const necklineDepth = shape.necklineDepth ?? 0
  const hemFlare = shape.hemFlare ?? 0
  const legs = ((shape.leftLegLength ?? 0) + (shape.rightLegLength ?? 0)) / 2

  if (bodyLength !== 0 && !LOWER_LENGTH_TEMPLATES.has(pattern.basis.templateId)) {
    const hemY = Math.max(...rolePoints(front, 'hem').map((point) => point.y), 0)
    const armpits = rolePoints(front, 'armhole')
    const armpitY = armpits.length > 0 ? Math.min(...armpits.map((point) => point.y)) : heightOf(front) * 0.65
    ops.push({ op: 'lengthen', mm: Math.round(bodyLength * (armpitY - hemY)) })
  }

  if (legs !== 0) {
    const crotch = front.outline.find((point) => point.id === 'crotch')
    const hemY = Math.max(...rolePoints(front, 'hem').map((point) => point.y), 0)

    if (crotch) {
      ops.push({ op: 'lengthen', mm: Math.round(legs * (crotch.y - hemY)) })
    }
  }

  if (bodyWidth !== 0) {
    const side = rolePoints(front, 'side')
    const width = side.length > 0 ? Math.max(...side.map((point) => point.x)) - Math.min(...side.map((point) => point.x)) : 0
    ops.push({ op: 'widen', mm: Math.round(bodyWidth * width) })
  }

  if (hemFlare !== 0) {
    const hem = rolePoints(front, 'hem')
    const width = hem.length > 0 ? Math.max(...hem.map((point) => point.x)) - Math.min(...hem.map((point) => point.x)) : 0
    ops.push({ op: 'flare', mm: Math.round(hemFlare * width) })
  }

  if (necklineDepth !== 0) {
    ops.push({ op: 'neckline', mm: Math.round(necklineDepth * NECKLINE_DROP_MM) })
  }

  return ops
}
