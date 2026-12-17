import { flattenOutline, outlineRun } from './bezier.ts'
import { type DrawnPiece, expandPieces } from './mirror.ts'
import {
  type CanonicalPattern,
  PATTERN_TRIM_LIMITS,
  POCKET_EDGES,
  type PatternBand,
  type PatternButton,
  type PatternCollar,
  type PatternPocket,
  type PatternTrims,
  type PocketEdge,
  type PocketFlap,
  type PocketPrint,
} from './pattern-document.ts'
import { type Point2, distanceToPolygon, pointInPolygon } from './triangulate.ts'

/**
 * Trims on a pattern (`pattern.trims`): the pure side. A patch pocket's
 * outline and which of its edges are sewn, the neckline a rib collar
 * follows, whether each trim fits its piece (`validate-geometry.ts` reports
 * these), and the editor's edits. The cloth side (sewing a pocket on, and
 * finding a trim on the drape) is `trim-cloth.ts`.
 */

/** A pocket keeps this much cloth between it and its piece's edge (the seams, hem and neckline). */
export const TRIM_EDGE_MM = 20
/** …and between it and a cut-out, or another pocket. */
export const TRIM_GAP_MM = 10
/** A button keeps this far in from an edge, beyond its own radius. */
export const BUTTON_EDGE_MM = 8

export const DEFAULT_POCKET = { w: 120, h: 135, r: 20 } as const
export const DEFAULT_BUTTON_MM = 15
export const DEFAULT_COLLAR: PatternCollar = { style: 'rib', height: 20 }
export const DEFAULT_SEWN: PocketEdge[] = ['right', 'bottom', 'left']

export const DEFAULT_FLAP: PocketFlap = { h: 50 }
/** A flap is sewn this far above its pocket's mouth… */
export const FLAP_GAP_MM = 8
/** …and is this much wider than the pocket on each side, so it covers the mouth. */
export const FLAP_OVERHANG_MM = 4
/** A flap's button sits this far up from the flap's bottom edge. */
export const FLAP_BUTTON_UP_MM = 14
/** A flap's button, millimetres across. */
export const FLAP_BUTTON_MM = 15

/** Points per rounded corner (the arc, ends included). */
const ARC_POINTS = 7

/**
 * The pocket's sew line in its piece's frame, counter-clockwise from the
 * top-left corner: down the left side, round the bottom corners, up the
 * right side. The top runs from the last point back to the first.
 */
export function pocketOutline(pocket: Pick<PatternPocket, 'x' | 'y' | 'w' | 'h' | 'r'>): Point2[] {
  const { x, y, w, h } = pocket
  const r = Math.min(pocket.r ?? 0, w / 2, h / 2)
  const x0 = x - w / 2
  const x1 = x + w / 2
  const y0 = y - h / 2
  const top = y + h / 2
  const out: Point2[] = [[x0, top]]

  if (r <= 0) {
    out.push([x0, y0], [x1, y0])
  } else {
    const arc = (ox: number, oy: number, from: number) => {
      for (let k = 0; k < ARC_POINTS; k += 1) {
        const a = from + (Math.PI / 2) * (k / (ARC_POINTS - 1))
        out.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r])
      }
    }

    arc(x0 + r, y0 + r, Math.PI)
    arc(x1 - r, y0 + r, Math.PI * 1.5)
  }

  out.push([x1, top])
  return out
}

/**
 * A pocket's flap as a shape of its own, in the host piece's frame: sewn
 * along its top edge `FLAP_GAP_MM` above the pocket's mouth, a little wider
 * than the pocket, its bottom corners rounded like the pocket's. Null
 * without a flap.
 */
export function flapShape(pocket: PatternPocket): PatternPocket | null {
  const flap = pocket.flap

  if (!flap) {
    return null
  }

  const top = pocket.y + pocket.h / 2 + FLAP_GAP_MM
  return {
    id: pocket.id,
    piece: pocket.piece,
    x: pocket.x,
    y: top - flap.h / 2,
    w: pocket.w + FLAP_OVERHANG_MM * 2,
    h: flap.h,
    r: Math.min(pocket.r ?? 0, Math.floor(flap.h / 3)),
    sewn: ['top'],
  }
}

/** Where a flap's button goes (host frame), or null without one. */
export function flapButtonAt(pocket: PatternPocket): Point2 | null {
  const shape = flapShape(pocket)
  return shape && pocket.flap?.button ? [shape.x, shape.y - shape.h / 2 + FLAP_BUTTON_UP_MM] : null
}

/** The pocket's edges a point on its outline lies on (two at a corner). */
export function pocketEdgesAt(pocket: Pick<PatternPocket, 'x' | 'y' | 'w' | 'h' | 'r'>, p: Point2, tolerance = 0.5): PocketEdge[] {
  const r = Math.min(pocket.r ?? 0, pocket.w / 2, pocket.h / 2)
  const x0 = pocket.x - pocket.w / 2
  const x1 = pocket.x + pocket.w / 2
  const y0 = pocket.y - pocket.h / 2
  const top = pocket.y + pocket.h / 2
  const edges = new Set<PocketEdge>()

  if (Math.abs(p[1] - top) < tolerance) edges.add('top')
  if (Math.abs(p[0] - x0) < tolerance) edges.add('left')
  if (Math.abs(p[0] - x1) < tolerance) edges.add('right')
  if (Math.abs(p[1] - y0) < tolerance) edges.add('bottom')

  // On a rounded corner: both of the sides it turns between.
  if (r > 0 && p[1] < y0 + r - tolerance && !edges.has('bottom')) {
    edges.add('bottom')
    edges.add(p[0] < pocket.x ? 'left' : 'right')
  }

  return POCKET_EDGES.filter((edge) => edges.has(edge))
}

/** Whether an outline point of the pocket is sewn: a corner is sewn if either side is (a bar tack). */
export function pocketPointSewn(pocket: PatternPocket, p: Point2, tolerance = 0.5) {
  return pocketEdgesAt(pocket, p, tolerance).some((edge) => pocket.sewn.includes(edge))
}

/** A point on a pocket's sewn edges, as a flat polyline per run of sewn edges, `inset` millimetres inside. */
export function pocketStitchRuns(pocket: PatternPocket, inset: number): Point2[][] {
  const inner: PatternPocket = { ...pocket, w: pocket.w - inset * 2, h: pocket.h - inset * 2, r: Math.max(0, (pocket.r ?? 0) - inset) }
  const ring = pocketOutline(inner)
  // The closed ring, top edge included, with each point's sewn state.
  const closed = [...ring, ring[0]!]
  const sewnAt = (a: Point2, b: Point2) => {
    const mid: Point2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    return pocketEdgesAt(inner, mid, 0.5).some((edge) => pocket.sewn.includes(edge))
  }
  const runs: Point2[][] = []
  let current: Point2[] = []

  for (let k = 1; k < closed.length; k += 1) {
    if (sewnAt(closed[k - 1]!, closed[k]!)) {
      if (current.length === 0) {
        current.push(closed[k - 1]!)
      }

      current.push(closed[k]!)
    } else if (current.length > 0) {
      runs.push(current)
      current = []
    }
  }

  if (current.length > 0) {
    // A run through the start joins the one that began there.
    if (runs.length > 0 && runs[0]![0] === closed[0]) {
      runs[0] = [...current, ...runs[0]!.slice(1)]
    } else {
      runs.push(current)
    }
  }

  return runs
}

export type NeckRun = { piece: string; from: string; to: string }

/**
 * The neckline a rib collar is sewn to: the front's neck run and the
 * back's, each counter-clockwise from the first point its `neck` role
 * names to the last. Null when the pattern has no free neckline (no front
 * or back with a neck, or a hood sewn into it).
 */
export function neckRuns({ pattern }: { pattern: CanonicalPattern }): { front: NeckRun; back: NeckRun } | null {
  const pieces = expandPieces({ pattern })
  const runOf = (anchor: string): NeckRun | null => {
    const piece = pieces.find((entry) => entry.place.anchor === anchor && (entry.roles?.neck?.length ?? 0) >= 2)

    if (!piece) {
      return null
    }

    const ids = piece.roles!.neck!
    const neck = new Set(ids)
    const sewn = pattern.seams.some((seam) =>
      [seam.a, seam.b].some((side) => side.piece === piece.id && neck.has(side.from) && neck.has(side.to)),
    )
    return sewn ? null : { piece: piece.id, from: ids[0]!, to: ids[ids.length - 1]! }
  }

  const front = runOf('front')
  const back = runOf('back')
  return front && back ? { front, back } : null
}

/** The neck run as a flat polyline on its piece. */
export function neckPolyline({ piece, run }: { piece: DrawnPiece; run: NeckRun }): Point2[] {
  return outlineRun({ flat: flattenOutline({ outline: piece.outline }), outline: piece.outline, from: run.from, to: run.to })
}

export type TrimIssue =
  | { code: 'trim-outside'; trim: string; name: string; piece: string }
  | { code: 'trim-near-edge'; trim: string; name: string; piece: string; distanceMm: number }
  | { code: 'trim-over-hole'; trim: string; name: string; piece: string }
  | { code: 'trims-overlap'; trim: string; name: string; other: string; otherName: string }
  | { code: 'collar-no-neck' }
  | { code: 'pocket-on-dress'; trim: string; name: string }

/**
 * The dresses (the slip, overall dress, gown and dress) take buttons but
 * not patch pockets: a patch pocket on a bodice or a flared skirt reads as
 * a shirt or an apron, and the owner wants dresses kept clean.
 */
const DRESS_TEMPLATES = new Set(['dress', 'slip', 'overall', 'gown'])

export const DRESS_POCKET_REFUSAL = 'Dresses take buttons but not patch pockets.'

export function takesPockets({ pattern }: { pattern: CanonicalPattern }) {
  return !DRESS_TEMPLATES.has(pattern.basis.templateId)
}

/** "Pocket 1", "Button 3": a trim as the editor names it, by its place in its list. */
export function trimName({ trims, id }: { trims: PatternTrims | undefined; id: string }) {
  const pocket = trims?.pockets?.findIndex((entry) => entry.id === id) ?? -1

  if (pocket >= 0) {
    return `Pocket ${pocket + 1}`
  }

  const button = trims?.buttons?.findIndex((entry) => entry.id === id) ?? -1
  return button >= 0 ? `Button ${button + 1}` : 'A trim'
}

function ringsCross(a: readonly Point2[], b: readonly Point2[]) {
  const orient = (p: Point2, q: Point2, r: Point2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

  for (let i = 0; i < a.length; i += 1) {
    const p1 = a[i]!
    const p2 = a[(i + 1) % a.length]!

    for (let j = 0; j < b.length; j += 1) {
      const q1 = b[j]!
      const q2 = b[(j + 1) % b.length]!
      const d1 = orient(q1, q2, p1)
      const d2 = orient(q1, q2, p2)
      const d3 = orient(p1, p2, q1)
      const d4 = orient(p1, p2, q2)

      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
        return true
      }
    }
  }

  return false
}

function ringDistance(a: readonly Point2[], b: readonly Point2[]) {
  let best = Infinity

  for (const p of a) best = Math.min(best, distanceToPolygon(p, b))
  for (const p of b) best = Math.min(best, distanceToPolygon(p, a))

  return best
}

/** Two rings overlap: their edges cross, or one holds the other. */
function ringsOverlap(a: readonly Point2[], b: readonly Point2[]) {
  return ringsCross(a, b) || pointInPolygon(a[0]!, b) || pointInPolygon(b[0]!, a)
}

/**
 * Whether each trim fits: a pocket lies inside its piece, clear of its
 * edges (`TRIM_EDGE_MM`), its cut-outs and the other pocket; a button sits
 * inside its piece, off any cut-out, not on a pocket's edge nor on another
 * button; a collar needs a free neckline. One issue per trim, the first
 * that applies. A trim on a piece that isn't there is the reader's to report.
 */
export function trimIssues({ pattern }: { pattern: CanonicalPattern }): TrimIssue[] {
  const trims = pattern.trims

  if (!trims) {
    return []
  }

  const issues: TrimIssue[] = []
  const pieces = new Map(expandPieces({ pattern }).map((piece) => [piece.id, piece]))
  const flat = new Map<string, { outline: Point2[]; holes: Point2[][] }>()
  const shapeOf = (pieceId: string) => {
    const piece = pieces.get(pieceId)

    if (!piece) {
      return null
    }

    if (!flat.has(pieceId)) {
      flat.set(pieceId, {
        outline: flattenOutline({ outline: piece.outline }).points,
        holes: (piece.holes ?? []).map((hole) => flattenOutline({ outline: hole }).points),
      })
    }

    return flat.get(pieceId)!
  }

  const name = (id: string) => trimName({ trims, id })
  const pockets = trims.pockets ?? []
  const rings = new Map(pockets.map((pocket) => [pocket.id, pocketOutline(pocket)]))

  pockets.forEach((pocket, index) => {
    if (!takesPockets({ pattern })) {
      issues.push({ code: 'pocket-on-dress', trim: pocket.id, name: name(pocket.id) })
      return
    }

    const shape = shapeOf(pocket.piece)
    const ring = rings.get(pocket.id)!

    if (!shape) {
      return
    }

    // A flap reaches above the pocket: it must fit the piece too, half as clear of the edge (it's sewn along one edge only).
    const flap = flapShape(pocket)
    const flapRing = flap ? pocketOutline(flap) : null

    if ([ring, flapRing].some((shapeRing) => shapeRing && (shapeRing.some((p) => !pointInPolygon(p, shape.outline)) || ringsCross(shapeRing, shape.outline)))) {
      issues.push({ code: 'trim-outside', trim: pocket.id, name: name(pocket.id), piece: pocket.piece })
      return
    }

    const edge = ringDistance(ring, shape.outline)
    const flapEdge = flapRing ? ringDistance(flapRing, shape.outline) : Infinity

    if (edge < TRIM_EDGE_MM || flapEdge < TRIM_EDGE_MM / 2) {
      issues.push({ code: 'trim-near-edge', trim: pocket.id, name: name(pocket.id), piece: pocket.piece, distanceMm: Math.round(Math.min(edge, flapEdge)) })
      return
    }

    if (shape.holes.some((hole) => [ring, flapRing].some((shapeRing) => shapeRing && (ringsOverlap(shapeRing, hole) || ringDistance(shapeRing, hole) < TRIM_GAP_MM)))) {
      issues.push({ code: 'trim-over-hole', trim: pocket.id, name: name(pocket.id), piece: pocket.piece })
      return
    }

    const other = pockets.find((entry, at) => at < index && entry.piece === pocket.piece && (ringsOverlap(ring, rings.get(entry.id)!) || ringDistance(ring, rings.get(entry.id)!) < TRIM_GAP_MM))

    if (other) {
      issues.push({ code: 'trims-overlap', trim: pocket.id, name: name(pocket.id), other: other.id, otherName: name(other.id) })
    }
  })

  const buttons = trims.buttons ?? []

  buttons.forEach((button, index) => {
    const shape = shapeOf(button.piece)

    if (!shape) {
      return
    }

    const at: Point2 = [button.x, button.y]
    const radius = button.size / 2

    if (!pointInPolygon(at, shape.outline)) {
      issues.push({ code: 'trim-outside', trim: button.id, name: name(button.id), piece: button.piece })
      return
    }

    const edge = distanceToPolygon(at, shape.outline) - radius

    if (edge < BUTTON_EDGE_MM) {
      issues.push({ code: 'trim-near-edge', trim: button.id, name: name(button.id), piece: button.piece, distanceMm: Math.max(0, Math.round(edge)) })
      return
    }

    if (shape.holes.some((hole) => pointInPolygon(at, hole) || distanceToPolygon(at, hole) < radius + BUTTON_EDGE_MM)) {
      issues.push({ code: 'trim-over-hole', trim: button.id, name: name(button.id), piece: button.piece })
      return
    }

    // On a pocket is fine (a flap button); astride its edge is not.
    const pocket = pockets.find((entry) => entry.piece === button.piece && distanceToPolygon(at, rings.get(entry.id)!) < radius + 3)
    const other = pocket ?? buttons.find((entry, k) => k < index && entry.piece === button.piece && Math.hypot(entry.x - button.x, entry.y - button.y) < (entry.size + button.size) / 2 + 4)

    if (other) {
      issues.push({ code: 'trims-overlap', trim: button.id, name: name(button.id), other: other.id, otherName: name(other.id) })
    }
  })

  if (trims.collar && !neckRuns({ pattern })) {
    issues.push({ code: 'collar-no-neck' })
  }

  return issues
}

// --- Edits -------------------------------------------------------------------

export type TrimEdit = { ok: true; pattern: CanonicalPattern; id?: string } | { ok: false; message: string }

/** The pattern with `trims` set, lists left out when empty and the block when it has nothing. */
export function withTrims({ pattern, trims }: { pattern: CanonicalPattern; trims: PatternTrims }): CanonicalPattern {
  const tidy: PatternTrims = {}

  if (trims.pockets?.length) tidy.pockets = trims.pockets
  if (trims.buttons?.length) tidy.buttons = trims.buttons
  if (trims.collar) tidy.collar = trims.collar
  if (trims.cuffs) tidy.cuffs = trims.cuffs
  if (trims.hem) tidy.hem = trims.hem

  const { trims: _old, ...rest } = pattern
  void _old
  return Object.keys(tidy).length > 0 ? { ...rest, trims: tidy } : rest
}

/**
 * The pattern as the cloth drapes it: ribbed cuffs and hem band are swept
 * onto the drape's open edges afterwards, so turning one on, or changing
 * it, never drapes again.
 */
export function withoutBands(pattern: CanonicalPattern): CanonicalPattern {
  if (!pattern.trims?.cuffs && !pattern.trims?.hem) return pattern
  const { cuffs: _cuffs, hem: _hem, ...rest } = pattern.trims
  void _cuffs
  void _hem
  return withTrims({ pattern, trims: rest })
}

/** Ribbed cuffs or a ribbed hem band on, changed, or (`null`) off; its depth kept in range. */
export function setBand({ pattern, band, value }: { pattern: CanonicalPattern; band: 'cuffs' | 'hem'; value: PatternBand | null }): CanonicalPattern {
  const { [band]: _old, ...rest } = pattern.trims ?? {}
  void _old
  return withTrims({ pattern, trims: value ? { ...rest, [band]: { height: clampInt(value.height, PATTERN_TRIM_LIMITS.bandMm), ...(value.color ? { color: value.color } : {}) } } : rest })
}

/** The pattern as a release without trims drapes it. */
export function withoutTrims(pattern: CanonicalPattern): CanonicalPattern {
  return pattern.trims ? withTrims({ pattern, trims: {} }) : pattern
}

function freshId(trims: PatternTrims | undefined, prefix: string) {
  const taken = new Set([...(trims?.pockets ?? []), ...(trims?.buttons ?? [])].map((entry) => entry.id))

  for (let n = 1; ; n += 1) {
    if (!taken.has(`${prefix}${n}`)) {
      return `${prefix}${n}`
    }
  }
}

/** The piece trims go on by default: the front, else the first piece. */
export function defaultTrimPiece({ pattern }: { pattern: CanonicalPattern }) {
  return (pattern.pieces.find((piece) => piece.place.anchor === 'front') ?? pattern.pieces.find((piece) => piece.place.anchor === 'hip-front') ?? pattern.pieces[0])?.id ?? null
}

/** Where a new pocket goes with no piece picked: the front, or on trousers and shorts the back (a back patch pocket). */
export function defaultPocketPiece({ pattern }: { pattern: CanonicalPattern }) {
  return (pattern.pieces.find((piece) => piece.place.anchor === 'front') ?? pattern.pieces.find((piece) => piece.place.anchor === 'hip-back') ?? pattern.pieces[0])?.id ?? null
}

const clampInt = (value: number, { min, max }: { min: number; max: number }) => Math.round(Math.min(max, Math.max(min, value)))

/**
 * A new pocket on `pieceId`, at the first place it fits: the left chest
 * (the wearer's), the middle, the right chest, then low. Refused, with a
 * reason, at the limit or when none fits.
 */
export function addPocket({ pattern, pieceId }: { pattern: CanonicalPattern; pieceId: string }): TrimEdit {
  const pockets = pattern.trims?.pockets ?? []

  if (!takesPockets({ pattern })) {
    return { ok: false, message: DRESS_POCKET_REFUSAL }
  }

  if (pockets.length >= PATTERN_TRIM_LIMITS.pockets) {
    return { ok: false, message: `A garment can have ${PATTERN_TRIM_LIMITS.pockets} pockets at most.` }
  }

  const piece = expandPieces({ pattern }).find((entry) => entry.id === pieceId)

  if (!piece) {
    return { ok: false, message: 'Pick a piece first.' }
  }

  const points = flattenOutline({ outline: piece.outline }).points
  const minX = Math.min(...points.map((p) => p[0]))
  const maxX = Math.max(...points.map((p) => p[0]))
  const minY = Math.min(...points.map((p) => p[1]))
  const maxY = Math.max(...points.map((p) => p[1]))
  const width = maxX - minX
  const height = maxY - minY
  const w = clampInt(Math.min(DEFAULT_POCKET.w, width * 0.3), PATTERN_TRIM_LIMITS.pocketMm)
  const h = clampInt(Math.min(DEFAULT_POCKET.h, height * 0.25), PATTERN_TRIM_LIMITS.pocketMm)
  const id = freshId(pattern.trims, 'pocket')
  // On the front, +x is the wearer's left.
  const spots: Point2[] =
    piece.place.anchor === 'hip-back'
      ? // A back patch pocket: on the seat, a hand's width below the waist, either side of the centre back.
        [
          [0.72, 0.8],
          [0.28, 0.8],
          [0.72, 0.74],
          [0.28, 0.74],
          [0.5, 0.5],
        ]
      : // On the chest, on the wearer's left, moving in from the armhole and down before giving up on the side:
        // a vest's armhole and a crop top's short body leave no room at the usual spot.
        [
          [0.72, 0.66],
          [0.66, 0.62],
          [0.64, 0.54],
          [0.62, 0.46],
          [0.7, 0.4],
          [0.7, 0.32],
          [0.5, 0.5],
          [0.28, 0.66],
          [0.5, 0.3],
          [0.3, 0.3],
          [0.7, 0.3],
        ]

  for (const [fx, fy] of spots) {
    const pocket: PatternPocket = { id, piece: pieceId, x: Math.round(minX + width * fx), y: Math.round(minY + height * fy), w, h, r: DEFAULT_POCKET.r, sewn: [...DEFAULT_SEWN] }
    const next = withTrims({ pattern, trims: { ...pattern.trims, pockets: [...pockets, pocket] } })

    if (!trimIssues({ pattern: next }).some((issue) => 'trim' in issue && issue.trim === id)) {
      return { ok: true, pattern: next, id }
    }
  }

  return { ok: false, message: `There’s no room for a pocket on ${piece.label}.` }
}

/** A new button at a point on a piece. Refused at the limit; whether it fits is the editor's check. */
export function addButton({ pattern, pieceId, x, y, size = DEFAULT_BUTTON_MM }: { pattern: CanonicalPattern; pieceId: string; x: number; y: number; size?: number }): TrimEdit {
  const buttons = pattern.trims?.buttons ?? []

  if (buttons.length >= PATTERN_TRIM_LIMITS.buttons) {
    return { ok: false, message: `A garment can have ${PATTERN_TRIM_LIMITS.buttons} buttons at most.` }
  }

  if (!pattern.pieces.some((piece) => piece.id === pieceId)) {
    return { ok: false, message: 'Pick a piece first.' }
  }

  const id = freshId(pattern.trims, 'button')
  const button: PatternButton = { id, piece: pieceId, x: Math.round(x), y: Math.round(y), size: clampInt(size, PATTERN_TRIM_LIMITS.buttonMm) }
  return { ok: true, pattern: withTrims({ pattern, trims: { ...pattern.trims, buttons: [...buttons, button] } }), id }
}

/**
 * A new button where one fits on `pieceId`: down its middle from the
 * chest, below any already there (a placket's worth). For the keyboard,
 * where there's no point to click; arrow keys move it after.
 */
export function addButtonSomewhere({ pattern, pieceId }: { pattern: CanonicalPattern; pieceId: string }): TrimEdit {
  const piece = expandPieces({ pattern }).find((entry) => entry.id === pieceId)

  if (!piece) {
    return { ok: false, message: 'Pick a piece first.' }
  }

  const points = flattenOutline({ outline: piece.outline }).points
  const minY = Math.min(...points.map((p) => p[1]))
  const height = Math.max(...points.map((p) => p[1])) - minY
  const x = (Math.min(...points.map((p) => p[0])) + Math.max(...points.map((p) => p[0]))) / 2

  // Down the middle from the chest. A trouser front (both legs, open between
  // them below the crotch) has cloth in the middle only at its fly, so its
  // buttons start at the waistband and go down the fly.
  const heights =
    piece.place.anchor === 'hip-front'
      ? [0.95, 0.9, 0.85, 0.8, 0.75, 0.7]
      : [0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15, 0.75, 0.8, 0.85, 0.9, 0.93]

  for (const fy of heights) {
    const added = addButton({ pattern, pieceId, x, y: minY + height * fy })

    if (!added.ok) {
      return added
    }

    if (!trimIssues({ pattern: added.pattern }).some((issue) => 'trim' in issue && issue.trim === added.id)) {
      return added
    }
  }

  return { ok: false, message: `There’s no room for another button on ${piece.label}.` }
}

/**
 * The same pattern with one trim changed: `change` gets a copy to edit.
 * The same object back when there's no such trim.
 */
export function editTrim({ pattern, id, change }: { pattern: CanonicalPattern; id: string; change: (trim: PatternPocket | PatternButton) => void }): CanonicalPattern {
  const trims = structuredClone(pattern.trims ?? {})
  const trim = [...(trims.pockets ?? []), ...(trims.buttons ?? [])].find((entry) => entry.id === id)

  if (!trim) {
    return pattern
  }

  change(trim)
  return withTrims({ pattern, trims })
}

/** Moves a pocket or button by whole millimetres, in its piece's frame (y up). */
export function moveTrim({ pattern, id, dx, dy }: { pattern: CanonicalPattern; id: string; dx: number; dy: number }) {
  return editTrim({
    pattern,
    id,
    change: (trim) => {
      trim.x = clampInt(trim.x + dx, { min: -3000, max: 3000 })
      trim.y = clampInt(trim.y + dy, { min: -3000, max: 3000 })
    },
  })
}

/**
 * A pocket's new size, millimetres, kept within the limits. `anchor`
 * keeps that corner where it is (the top-left, as a drag from the
 * bottom-right corner does), else the middle stays put.
 */
export function resizePocket({ pattern, id, w, h, anchor }: { pattern: CanonicalPattern; id: string; w: number; h: number; anchor?: 'top-left' }) {
  return editTrim({
    pattern,
    id,
    change: (trim) => {
      if (!('w' in trim)) {
        return
      }

      const nw = clampInt(w, PATTERN_TRIM_LIMITS.pocketMm)
      const nh = clampInt(h, PATTERN_TRIM_LIMITS.pocketMm)

      if (anchor === 'top-left') {
        // Centres land on whole millimetres: the far corner gives the odd one.
        trim.x = Math.round(trim.x - trim.w / 2 + nw / 2)
        trim.y = Math.round(trim.y + trim.h / 2 - nh / 2)
      }

      trim.w = nw
      trim.h = nh
      trim.r = Math.min(trim.r ?? 0, Math.floor(Math.min(nw, nh) / 2))

      // A flap is never longer than its pocket.
      if (trim.flap && trim.flap.h > nh) {
        trim.flap = { ...trim.flap, h: Math.max(PATTERN_TRIM_LIMITS.flapMm.min, nh) }
      }
    },
  })
}

/** A pocket's sewn edges (two or three; the rest are open). */
export function setPocketSewn({ pattern, id, sewn }: { pattern: CanonicalPattern; id: string; sewn: readonly PocketEdge[] }) {
  return editTrim({
    pattern,
    id,
    change: (trim) => {
      if ('sewn' in trim) {
        trim.sewn = POCKET_EDGES.filter((edge) => sewn.includes(edge))

        // A flap only goes over an open top.
        if (trim.sewn.includes('top')) {
          delete trim.flap
        }
      }
    },
  })
}

/**
 * A pocket's flap on (`flap`, its height kept within the limits and no
 * longer than the pocket) or off (null). Refused, as the same pattern,
 * on a pocket sewn along its top.
 */
export function setPocketFlap({ pattern, id, flap }: { pattern: CanonicalPattern; id: string; flap: PocketFlap | null }) {
  return editTrim({
    pattern,
    id,
    change: (trim) => {
      if (!('sewn' in trim)) {
        return
      }

      if (!flap) {
        delete trim.flap
        return
      }

      if (trim.sewn.includes('top')) {
        return
      }

      const h = Math.min(clampInt(flap.h, PATTERN_TRIM_LIMITS.flapMm), trim.h)
      trim.flap = flap.button ? { h, button: true } : { h }
    },
  })
}

/** A pocket's print (`POCKET_PRINTS`); matched, the default, is left out of the document. */
export function setPocketPrint({ pattern, id, print }: { pattern: CanonicalPattern; id: string; print: PocketPrint }) {
  return editTrim({
    pattern,
    id,
    change: (trim) => {
      if ('sewn' in trim) {
        if (print === 'matched') {
          delete trim.print
        } else {
          trim.print = print
        }
      }
    },
  })
}

/** What a pocket's print is, in words, for its tools and the cutting notes. */
export function pocketPrintText({ print, host }: { print: PocketPrint | undefined; host: string }) {
  switch (print ?? 'matched') {
    case 'own':
      return `Print of its own: the ${host.toLowerCase()} print, placed on the pocket`
    case 'plain':
      return 'Plain: no print'
    default:
      return `Print matched to the ${host.toLowerCase()}: cut from the same spot, so the print runs on across it`
  }
}

export function setButtonSize({ pattern, id, size }: { pattern: CanonicalPattern; id: string; size: number }) {
  return editTrim({
    pattern,
    id,
    change: (trim) => {
      if ('size' in trim) {
        trim.size = clampInt(size, PATTERN_TRIM_LIMITS.buttonMm)
      }
    },
  })
}

export function removeTrim({ pattern, id }: { pattern: CanonicalPattern; id: string }): CanonicalPattern {
  const trims = pattern.trims

  if (!trims) {
    return pattern
  }

  return withTrims({
    pattern,
    trims: { ...trims, pockets: trims.pockets?.filter((entry) => entry.id !== id), buttons: trims.buttons?.filter((entry) => entry.id !== id) },
  })
}

/** The rib collar on (at `height` millimetres) or off. */
export function setCollar({ pattern, collar }: { pattern: CanonicalPattern; collar: PatternCollar | null }): CanonicalPattern {
  const { collar: _old, ...rest } = pattern.trims ?? {}
  void _old
  return withTrims({ pattern, trims: collar ? { ...rest, collar: { style: collar.style, height: clampInt(collar.height, PATTERN_TRIM_LIMITS.collarMm) } } : rest })
}

/** Plain words for a trim, for screen readers and its toolbar. */
export function describeTrim({ pattern, id }: { pattern: CanonicalPattern; id: string }) {
  const label = (pieceId: string) => pattern.pieces.find((piece) => piece.id === pieceId)?.label ?? 'the piece'
  const cm = (mm: number) => (mm / 10).toFixed(1)
  const pocket = pattern.trims?.pockets?.find((entry) => entry.id === id)

  if (pocket) {
    const flap = pocket.flap ? `, with a ${cm(pocket.flap.h)} cm flap${pocket.flap.button ? ' and a button' : ''}` : ''
    return `${trimName({ trims: pattern.trims, id })} on ${label(pocket.piece)}, ${cm(pocket.w)} by ${cm(pocket.h)} cm, sewn on the ${sewnEdgesText(pocket.sewn)}${flap}`
  }

  const button = pattern.trims?.buttons?.find((entry) => entry.id === id)
  return button ? `${trimName({ trims: pattern.trims, id })} on ${label(button.piece)}, ${cm(button.size)} cm across` : ''
}

/** "right side, bottom and left side": a pocket's sewn edges in words. */
export function sewnEdgesText(edges: readonly PocketEdge[]) {
  const words = edges.map((edge) => (edge === 'top' || edge === 'bottom' ? edge : `${edge} side`))
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}
