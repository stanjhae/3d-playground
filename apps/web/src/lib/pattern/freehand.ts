import { firstCrossing, pathHandles } from '../sketch/path.ts'
import { flattenOutline, signedArea } from './bezier.ts'
import { type BodyZone, centredPanelOrigin, zonePanel, zonePlacement } from './body-zones.ts'
import { keepsOwnFabric } from './fabric-drape.ts'
import { type CanonicalPattern, PATTERN_LIMITS, type PatternPiece, type PatternPoint } from './pattern-document.ts'
import type { Point2 } from './triangulate.ts'
import { describeGeometryIssue, validateGeometry } from './validate-geometry.ts'

/**
 * Pattern build, step 1: a new piece drawn freehand with a pen tool. The
 * pen lays Bézier points in millimetres (y up): a click adds a corner, a
 * drag pulls the point's curve handles out (a smooth point), and a click on
 * the first point closes the outline. Before it joins the pattern it is
 * checked like any piece (`validate-geometry.ts`): it mustn't cross itself,
 * be too small to sew or have needle-sharp corners, and has at most
 * `PATTERN_LIMITS.pointsPerPiece` points.
 */

type Pair = [number, number]

export type PenPoint = { x: number; y: number; hi?: Pair; ho?: Pair; smooth?: boolean }

/** The pen pad's size, millimetres: room for a bodice or a skirt panel. */
export const PEN_PAD_MM = { width: 900, height: 900 } as const

/** A drag shorter than this is a click: the point stays a corner. */
export const PEN_DRAG_MM = 6

const round = (value: number) => Math.round(value) + 0

function clampMm(value: number) {
  return Math.max(-PATTERN_LIMITS.coordinate, Math.min(PATTERN_LIMITS.coordinate, round(value)))
}

/**
 * A point dragged out from where it was placed: its handles pull towards
 * the drag and mirror behind it, so the curve passes smoothly through.
 */
export function pullHandles(point: PenPoint, to: Pair): PenPoint {
  const dx = to[0] - point.x
  const dy = to[1] - point.y

  if (Math.hypot(dx, dy) < PEN_DRAG_MM) {
    const { hi: _hi, ho: _ho, smooth: _smooth, ...corner } = point
    return corner
  }

  return { ...point, ho: [round(dx), round(dy)], hi: [round(-dx), round(-dy)], smooth: true }
}

/**
 * Every point's curve rounded off with the sketch tool's smoothing
 * (Catmull-Rom handles, `lib/sketch/path.ts`): the quickest way from a few
 * clicks to a soft shape. Points marked `corner` keep their corner.
 */
export function smoothPen(points: readonly PenPoint[], { keep = [] }: { keep?: readonly number[] } = {}): PenPoint[] {
  const handles = pathHandles({ points: points.map((point, index) => ({ x: point.x, y: point.y, smooth: !keep.includes(index) })), closed: true })

  return points.map((point, index) => {
    if (keep.includes(index)) {
      return point
    }

    const { hi, ho } = handles[index]!
    return { x: point.x, y: point.y, hi: [round(hi[0]), round(hi[1])], ho: [round(ho[0]), round(ho[1])], smooth: true }
  })
}

/** The pen's points as a stored outline: whole millimetres, handles only where they pull. */
function asOutline(points: readonly PenPoint[]): PatternPoint[] {
  return points.map((point, index) => {
    const out: PatternPoint = { id: `p${index + 1}`, x: clampMm(point.x), y: clampMm(point.y) }
    const hi = point.hi && (point.hi[0] !== 0 || point.hi[1] !== 0) ? point.hi : undefined
    const ho = point.ho && (point.ho[0] !== 0 || point.ho[1] !== 0) ? point.ho : undefined

    if (point.smooth && (hi || ho)) {
      out.k = 's'
    }

    if (hi) {
      out.hi = [clampMm(hi[0]), clampMm(hi[1])]
    }

    if (ho) {
      out.ho = [clampMm(ho[0]), clampMm(ho[1])]
    }

    return out
  })
}

/**
 * The outline a new piece gets: counter-clockwise whichever way it was
 * drawn (reversed, its handles swapped, when not), centred left to right
 * on x = 0 with its lowest point on y = 0, and its points named `p1`…
 */
export function penOutline(points: readonly PenPoint[]): PatternPoint[] {
  let outline = asOutline(points)

  if (outline.length >= 3 && signedArea(flattenOutline({ outline }).points) < 0) {
    outline = asOutline(
      [...points].reverse().map((point) => ({ x: point.x, y: point.y, smooth: point.smooth, ...(point.ho ? { hi: point.ho } : {}), ...(point.hi ? { ho: point.hi } : {}) })),
    )
  }

  if (outline.length === 0) {
    return outline
  }

  const flat = flattenOutline({ outline }).points
  const xs = flat.map(([x]) => x)
  const dx = -Math.round((Math.min(...xs) + Math.max(...xs)) / 2)
  const dy = -Math.round(Math.min(...flat.map(([, y]) => y)))
  return outline.map((point) => ({ ...point, x: clampMm(point.x + dx), y: clampMm(point.y + dy) }))
}

export type PenCheck = { ok: true; outline: PatternPoint[] } | { ok: false; messages: string[]; outline: PatternPoint[]; crossing: Point2 | null }

/**
 * Whether the pen's outline can be sewn, with the same checks and words as
 * any piece, and where it first crosses itself (in the pad's millimetres,
 * to mark there).
 */
export function checkPen(points: readonly PenPoint[]): PenCheck {
  const outline = penOutline(points)

  if (points.length < 3) {
    return { ok: false, messages: ['A piece needs at least three points.'], outline, crossing: null }
  }

  if (points.length > PATTERN_LIMITS.pointsPerPiece) {
    return { ok: false, messages: [`A piece can have ${PATTERN_LIMITS.pointsPerPiece} points at most.`], outline, crossing: null }
  }

  const piece: PatternPiece = { id: 'new', panel: 'new', label: 'New piece', panelOrigin: [0, 0], place: { anchor: 'front', wrap: 'plane', offset: [0, 0, 0], rot: 0 }, outline }
  const pattern: CanonicalPattern = { v: 1, basis: { templateId: 'new', templateVersion: 1, patternVersion: 1 }, pieces: [piece], seams: [] }
  const issues = validateGeometry({ pattern })

  if (issues.length === 0) {
    return { ok: true, outline }
  }

  const messages = [...new Set(issues.map((issue) => describeGeometryIssue({ issue, labelOf: () => 'The new piece' })))]
  // Where it crosses on the pad, as drawn (not re-centred).
  const crossing = issues.some((issue) => issue.code === 'crosses-itself') ? (firstCrossing(flattenOutline({ outline: asOutline(points) }).points.map(([x, y]): [number, number] => [x, y])) as Point2 | null) : null
  return { ok: false, messages, outline, crossing }
}

/** The first free `pieceN` id, and its label. */
export function freshPiece(pattern: CanonicalPattern): { id: string; label: string } {
  const taken = new Set(pattern.pieces.map((piece) => piece.id))

  for (let n = 1; ; n += 1) {
    if (!taken.has(`piece${n}`)) {
      return { id: `piece${n}`, label: `Piece ${n}` }
    }
  }
}

export type AddPieceResult = { ok: true; pattern: CanonicalPattern; pieceId: string } | { ok: false; messages: string[] }

/**
 * The pattern with the pen's outline as a new piece: cut from the
 * garment's fabric, printed through the zone's panel (centred in its
 * frame), and placed in the zone (the front unless said) to drape from.
 * It joins unsewn; step 2 sews it on.
 */
export function addPenPiece({ pattern, points, zone = 'front' }: { pattern: CanonicalPattern; points: readonly PenPoint[]; zone?: BodyZone }): AddPieceResult {
  if (pattern.pieces.length >= PATTERN_LIMITS.pieces) {
    return { ok: false, messages: [`A pattern can have ${PATTERN_LIMITS.pieces} pieces at most.`] }
  }

  const check = checkPen(points)

  if (!check.ok) {
    return { ok: false, messages: check.messages }
  }

  const { id, label } = freshPiece(pattern)
  const main = pattern.pieces.find((piece) => !keepsOwnFabric({ piece, pattern }))
  const fabric = main?.fabric ?? (main?.mirrorOf ? pattern.pieces.find((piece) => piece.id === main.mirrorOf)?.fabric : undefined)
  const panel = zonePanel({ pattern, zone })
  const piece: PatternPiece = {
    id,
    panel,
    label,
    panelOrigin: centredPanelOrigin({ pattern, panel, outline: check.outline }),
    place: zonePlacement({ zone, outline: check.outline }),
    ...(fabric ? { fabric } : {}),
    outline: check.outline,
  }

  return { ok: true, pattern: { ...pattern, pieces: [...pattern.pieces, piece] }, pieceId: id }
}
