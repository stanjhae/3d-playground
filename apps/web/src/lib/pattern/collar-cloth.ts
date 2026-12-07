import { BODY_LANDMARKS } from '../cloth/colliders.ts'
import { centredPanelOrigin } from './body-zones.ts'
import { keepsOwnFabric } from './fabric-drape.ts'
import { expandPieces } from './mirror.ts'
import { runLength } from './outline-edit.ts'
import { type CanonicalPattern, PATTERN_LIMITS, type PatternPiece, type PatternPoint, type PatternSeam, type PatternSeamSide } from './pattern-document.ts'
import { patternTemplateFor } from './templates.ts'
import { neckRuns, setCollar } from './trims.ts'

/**
 * A collar as real cloth (pattern build): a collar piece sewn round the
 * neckline in one chained seam (its foot along the back neck and the
 * front's), draped in the same solve as the garment. Two styles:
 *
 * - rib: a straight knitted band standing round the neck, joined at the
 *   centre back.
 * - shirt: a curved stand-and-fall collar whose two points meet at the
 *   centre front.
 *
 * It sits beside the swept rib collar trim (`trims.collar`, PR #492), which
 * keeps rendering as it did: adding a cloth collar turns that one off, so
 * a neckline never has two.
 */
export const CLOTH_COLLAR_STYLES = ['rib', 'shirt'] as const
export type ClothCollarStyle = (typeof CLOTH_COLLAR_STYLES)[number]

export const CLOTH_COLLAR_LABELS: Record<ClothCollarStyle, string> = { rib: 'Rib collar', shirt: 'Shirt collar' }

/** How tall each style stands, millimetres; the shirt collar's points reach past its ends by `pointMm`. */
const RIB_MM = 35
const SHIRT = { heightMm: 75, pointMm: 30, curveMm: 12 } as const
/** The collar starts this far off the neck, so it's sewn on, not caught in it. */
const START_OUT_MM = 12

export type CollarResult = { ok: true; pattern: CanonicalPattern; pieceId: string } | { ok: false; message: string }

/** Splits a neck run at its middle point (the centre front or back), or null when it has none. */
function splitAtMiddle(pattern: CanonicalPattern, run: PatternSeamSide): [PatternSeamSide, PatternSeamSide] | null {
  const piece = expandPieces({ pattern }).find((entry) => entry.id === run.piece)
  const ids = piece?.roles?.neck ?? []
  const outline = piece?.outline ?? []
  const middle = ids.find((id) => id !== run.from && id !== run.to && Math.abs(outline.find((point) => point.id === id)?.x ?? 1) < 1)

  return middle ? [{ ...run, to: middle }, { ...run, from: middle }] : null
}

/** A run's length along its curve, millimetres. */
function lengthOf(pattern: CanonicalPattern, side: PatternSeamSide) {
  const outline = expandPieces({ pattern }).find((entry) => entry.id === side.piece)?.outline
  return outline ? runLength({ outline, from: side.from, to: side.to }) : 0
}

function ribOutline(length: number): PatternPoint[] {
  const half = Math.round(length / 2)
  return [
    { id: 'footL', x: -half, y: 0 },
    { id: 'footR', x: half, y: 0 },
    { id: 'topR', x: half, y: RIB_MM },
    { id: 'topL', x: -half, y: RIB_MM },
  ]
}

/**
 * The shirt collar, its centre back at x = 0: the foot curves up to its
 * ends (so it sits round the neck, not flat on the shoulders) and the top
 * edge runs out to two points. The foot is sized to `length` along its
 * curve.
 */
function shirtOutline(length: number): PatternPoint[] {
  const build = (half: number): PatternPoint[] => {
    const handle = Math.round(half * 0.55)
    return [
      { id: 'footL', x: -half, y: SHIRT.curveMm },
      { id: 'footC', x: 0, y: 0, k: 's', hi: [-handle, 0], ho: [handle, 0] },
      { id: 'footR', x: half, y: SHIRT.curveMm },
      { id: 'pointR', x: half + SHIRT.pointMm, y: SHIRT.heightMm - 5 },
      { id: 'topC', x: 0, y: SHIRT.heightMm, k: 's', hi: [handle, 0], ho: [-handle, 0] },
      { id: 'pointL', x: -half - SHIRT.pointMm, y: SHIRT.heightMm - 5 },
    ]
  }

  let half = Math.round(length / 2)

  // Two passes bring the curved foot to within a millimetre of the neckline.
  for (let pass = 0; pass < 3; pass += 1) {
    const foot = runLength({ outline: build(half), from: 'footL', to: 'footR' })
    half = Math.round((half * length) / foot)
  }

  return build(half)
}

/** The first free `collar` id. */
function collarId(pattern: CanonicalPattern) {
  const taken = new Set(pattern.pieces.map((piece) => piece.id))

  for (let n = 1; ; n += 1) {
    const id = n === 1 ? 'collar' : `collar${n}`

    if (!taken.has(id)) {
      return id
    }
  }
}

/** Ids of collars this tool made (sewn along a neckline chain). */
export function clothCollarIds({ pattern }: { pattern: CanonicalPattern }) {
  return pattern.pieces.filter((piece) => /^collar\d*$/.test(piece.id) && piece.place.anchor === 'neck').map((piece) => piece.id)
}

/**
 * The pattern with a cloth collar sewn round its neckline. Refused, with a
 * reason, when there's no free neckline (a hood is sewn there), no centre
 * point to join at, or a cloth collar already.
 */
export function addClothCollar({ pattern, style }: { pattern: CanonicalPattern; style: ClothCollarStyle }): CollarResult {
  if (clothCollarIds({ pattern }).length > 0) {
    return { ok: false, message: 'This pattern has a collar already. Remove it first.' }
  }

  if (pattern.pieces.length >= PATTERN_LIMITS.pieces || pattern.seams.length >= PATTERN_LIMITS.seams) {
    return { ok: false, message: 'This pattern has no room for another piece.' }
  }

  // Without the swept trim collar, so the neckline reads as free.
  const base = pattern.trims?.collar ? setCollar({ pattern, collar: null }) : pattern
  const necks = neckRuns({ pattern: base })

  if (!necks) {
    return { ok: false, message: 'A collar needs an open neckline on the front and back.' }
  }

  const front: PatternSeamSide = { ...necks.front }
  const back: PatternSeamSide = { ...necks.back }
  // Round the neck, each side counter-clockwise: the front's run, then the back's.
  // A rib joins at the centre back; a shirt collar's points meet at the centre front.
  const split = splitAtMiddle(base, style === 'rib' ? back : front)

  if (!split) {
    return { ok: false, message: `This neckline has no centre ${style === 'rib' ? 'back' : 'front'} point to join the collar at.` }
  }

  const chain = style === 'rib' ? [split[1], front, split[0]] : [split[1], back, split[0]]
  const neckMm = chain.reduce((sum, side) => sum + lengthOf(base, side), 0)
  const outline = style === 'rib' ? ribOutline(neckMm) : shirtOutline(neckMm)
  const foot = outline.find((point) => point.id === 'footL')!
  const id = collarId(base)

  // Its foot starts level with the neckline's sides (where the shoulders meet it).
  const frontPiece = expandPieces({ pattern: base }).find((piece) => piece.id === front.piece)!
  const side = frontPiece.outline.find((point) => point.id === front.from)!
  const footY = BODY_LANDMARKS.shoulderY * 1000 + frontPiece.place.offset[1] + side.y
  const oy = Math.round(footY - BODY_LANDMARKS.neckY * 1000 - foot.y)
  // A shirt collar's centre back (x = 0) turns half way round, to the back.
  const turn = style === 'shirt' ? Math.round(neckMm / 2) : 0
  const main = base.pieces.find((piece) => !keepsOwnFabric({ piece, pattern: base }))
  const fabric = style === 'rib' ? 'jersey' : main?.fabric
  const panel = frontPiece.panel
  const piece: PatternPiece = {
    id,
    panel,
    label: CLOTH_COLLAR_LABELS[style],
    panelOrigin: centredPanelOrigin({ pattern: base, panel, outline }),
    place: { anchor: 'neck', wrap: 'cylinder', offset: [turn, oy, START_OUT_MM], rot: 0 },
    ...(fabric ? { fabric } : {}),
    outline,
  }
  const taken = new Set(base.seams.map((seam) => seam.id))
  let seamId = `${id}Neck`

  for (let n = 2; taken.has(seamId); n += 1) {
    seamId = `${id}Neck${n}`
  }

  const [b, ...rest] = chain
  const seam: PatternSeam = { id: seamId, kind: 'sew', a: { piece: id, from: 'footL', to: 'footR' }, b: b!, chain: rest }
  return { ok: true, pattern: { ...base, pieces: [...base.pieces, piece], seams: [...base.seams, seam] }, pieceId: id }
}

/**
 * The pattern without a piece and every seam that sews it (a cloth collar,
 * a piece drawn with the pen). Pieces another mirrors, and the template's
 * own front and back, aren't removed this way.
 */
export function removePiece({ pattern, pieceId }: { pattern: CanonicalPattern; pieceId: string }): CollarResult {
  const piece = pattern.pieces.find((entry) => entry.id === pieceId)

  if (!piece) {
    return { ok: false, message: 'That piece isn’t on the pattern any more.' }
  }

  if (patternTemplateFor(pattern.basis)?.pattern.pieces.some((entry) => entry.id === pieceId)) {
    return { ok: false, message: `${piece.label} is part of the garment’s own pattern, so it stays.` }
  }

  if (pattern.pieces.some((entry) => entry.mirrorOf === pieceId)) {
    return { ok: false, message: `${piece.label} is mirrored by another piece, so it stays.` }
  }

  if (pattern.pieces.length <= 1) {
    return { ok: false, message: 'A pattern needs at least one piece.' }
  }

  const trims = pattern.trims
  const onIt = (entry: { piece: string }) => entry.piece === pieceId

  if (trims?.pockets?.some(onIt) || trims?.buttons?.some(onIt)) {
    return { ok: false, message: `${piece.label} has pockets or buttons on it. Remove them first.` }
  }

  const seams = pattern.seams.filter((seam) => ![seam.a, seam.b, ...(seam.chain ?? [])].some(onIt))
  return { ok: true, pattern: { ...pattern, pieces: pattern.pieces.filter((entry) => entry.id !== pieceId), seams }, pieceId }
}
