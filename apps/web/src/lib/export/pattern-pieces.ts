import { DEFAULT_FIT_SIZE, FIT_SIZES, type FitSize } from '../fit-estimate.ts'
import { flattenOutline, outlineRun, polylineLength } from '../pattern/bezier.ts'
import { gradePattern, seamCheck } from '../pattern/grading.ts'
import { expandPieces } from '../pattern/mirror.ts'
import type { CanonicalPattern, PatternFabric, PatternPiece, PatternPoint, PocketEdge, PocketPrint } from '../pattern/pattern-document.ts'
import { type GeometryIssue, validateGeometry } from '../pattern/validate-geometry.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import { FLAP_BUTTON_MM, flapButtonAt, flapShape, pocketOutline, trimName } from '../pattern/trims.ts'

/**
 * Pattern pieces ready to leave the studio (M5): each piece's sew line, its
 * cut line an allowance outside it (by what each edge is: a seam, a hem, the
 * neckline), its seams labelled and measured, its notches, all in real
 * millimetres in the piece's own frame (y up, as stored). The SVG, DXF and
 * tech pack all draw from this, so they agree.
 */

/** A seam's allowance, the usual default in CLO 3D and Browzwear. */
export const SEAM_ALLOWANCE_MM = 10

/**
 * A hem's or sleeve hem's: room to turn up the coverstitched hem the spec
 * sheet prescribes (6.02 / 406). One allowance everywhere left a 10 mm hem
 * that couldn't be turned (pattern-maker audit, 10 Dec).
 */
export const HEM_ALLOWANCE_MM = 25

/** The neckline's: a bound or ribbed edge takes a narrow allowance. */
export const NECK_ALLOWANCE_MM = 6

export type Allowances = { seam: number; hem: number; neck: number }

export const ALLOWANCES: Allowances = Object.freeze({ seam: SEAM_ALLOWANCE_MM, hem: HEM_ALLOWANCE_MM, neck: NECK_ALLOWANCE_MM })

/** "10 mm on seams, 25 mm at hems and sleeve hems, 6 mm at the neckline", as the files and spec sheet say it. */
export function allowanceText(allowances: Allowances = ALLOWANCES) {
  const { seam, hem, neck } = allowances

  if (seam === hem && seam === neck) {
    return `${seam} mm all round`
  }

  return `${seam} mm on seams, ${hem} mm at hems and sleeve hems, ${neck} mm at the neckline`
}

/** A balance notch sits this far along the armhole from the underarm, as a share of the armhole. */
const BALANCE_AT = 1 / 3

/** A double notch's two cuts, this far apart along the seam, millimetres. */
const DOUBLE_NOTCH_GAP_MM = 8

/**
 * A seam's end is notched where the line turns there by no more than this
 * (degrees): partway along an edge (a slit's top, a sleeve cap's crown) or
 * at a corner too shallow to see. A sharper corner shows the cutter the
 * seam's end by itself. It matches what our importer reads as a corner
 * without a notch (`auto-sew.ts`, a kink up to 60°), so our own files
 * still come back sewn.
 */
const SEAM_END_NOTCH_DEG = 60

/** Flattening tolerance for curves, millimetres: far below a cutter's. */
const TOLERANCE_MM = 0.25

/** Past this many allowances out, a sharp corner is cut square instead of running to a point. */
const MITRE_LIMIT = 2

/** How far a notch cuts in from the cut line, millimetres: half the allowance, so it never reaches the sew line. */
export const NOTCH_DEPTH_MM = 5

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

export type SeamEdge = {
  seamId: string
  /** A, B, … Z, AA, …: the same letter on both pieces a seam joins. */
  label: string
  /** The piece on the other side (its label), or this one's own for a seam that closes a piece. */
  joins: string
  /** Along the sew line, millimetres. */
  lengthMm: number
  /** Where the label goes: the run's middle, nudged inside the piece. */
  labelAt: Point2
  /** The run, ends included, for drawing it out. */
  run: Point2[]
  kind: 'sew' | 'ease'
}

export type Notch = {
  /** On the sew line: a seam's end partway along an edge, or a balance mark. */
  at: Point2
  /** A balance notch (matching an armhole to its sleeve cap), not a seam's end. */
  balance: boolean
  /** Unit vector pointing out of the piece. */
  out: Point2
  /** Where the ray from `at` along `out` meets the cut line: the notch starts here and cuts `NOTCH_DEPTH_MM` in along −`out`. */
  cut: Point2
}

/**
 * An outline point as drawn, carried out to the cut line (AAMA layer 1's
 * boundary): the cut line's vertex the point became. `smooth` where the
 * line runs on through it (a curve point, layer 3), not where it turns (a
 * turn point, layer 2). A corner cut square gives two cut-line vertices,
 * both turn points.
 */
export type Vertex = { at: Point2; smooth: boolean }

export type ExportPiece = {
  id: string
  label: string
  panel: string
  fabric: PatternFabric | null
  mirrored: boolean
  /** The finished edge, counter-clockwise, no repeated last point. */
  sewLine: Point2[]
  /** The outline's own points as vertices of the cut line, in order; none for a pocket, drawn from its measures. */
  vertices: Vertex[]
  /** Where the cloth is cut: the sew line pushed out by the allowance. */
  cutLine: Point2[]
  /** Cut-outs: each hole's sew line (clockwise) and its cut line, an allowance inside the hole. */
  holes: { sewLine: Point2[]; cutLine: Point2[] }[]
  /**
   * How many to cut, as the DXF's `Quantity:` says it, and the cutter's note:
   * "Cut 1", or for a pair drawn as two pieces "Cut 1, pairs with Left
   * sleeve" and "Cut 1, mirror of Right sleeve".
   */
  cut: { quantity: number; note: string }
  /** The cut line's extent. */
  bounds: Bounds
  widthMm: number
  heightMm: number
  /** Inside the sew line, square millimetres (holes taken out). */
  areaMm2: number
  /** Straight grain: up the piece through its middle. */
  grain: [Point2, Point2]
  seams: SeamEdge[]
  notches: Notch[]
  /**
   * Trims (`pattern.trims`). On a host piece: where its pockets and their
   * flaps are sewn (each one's sew line, in this piece's frame) and its
   * buttons go. A pocket is a cut piece of its own, with `sewnOnto` saying
   * where, and so is a flap; a flap's button is marked on both.
   */
  marks: { pockets: Point2[][]; buttons: { at: Point2; sizeMm: number }[] }
  /** `print`: the pocket's print (`POCKET_PRINTS`), so the cutter knows to match it to the host. */
  sewnOnto?: { piece: string; label: string; edges: PocketEdge[]; print: PocketPrint }
}

export function seamLabel(index: number): string {
  let label = ''
  let n = index

  do {
    label = String.fromCharCode(65 + (n % 26)) + label
    n = Math.floor(n / 26) - 1
  } while (n >= 0)

  return label
}

/** A ring without repeated points; `index[i]` is where input point i ended up (a repeat, on the point it repeats). */
function dedupeIndexed(points: readonly Point2[]): { points: Point2[]; index: number[] } {
  const out: Point2[] = []
  const index: number[] = []

  for (const point of points) {
    const last = out[out.length - 1]

    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-6) {
      out.push(point)
    }

    index.push(out.length - 1)
  }

  while (out.length > 1 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= 1e-6) {
    const dropped = out.length - 1
    out.pop()
    index.forEach((entry, at) => {
      if (entry === dropped) {
        index[at] = 0
      }
    })
  }

  return { points: out, index }
}

function dedupe(points: readonly Point2[]): Point2[] {
  return dedupeIndexed(points).points
}

/** The right-hand unit normal of a → b: outside, for a counter-clockwise ring (y up). */
function rightNormal(a: Point2, b: Point2): Point2 {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = Math.hypot(dx, dy) || 1
  return [dy / length, -dx / length]
}

/**
 * A closed ring pushed `distance` to the right of its direction of travel:
 * outwards for a counter-clockwise outline, into the hole for a clockwise
 * one. Corners are mitred, and cut square past `MITRE_LIMIT`.
 */
export function offsetRing({ ring, distance }: { ring: readonly Point2[]; distance: number }): Point2[] {
  const points = dedupe(ring)
  return offsetRingIndexed({ points, distances: points.map(() => distance) }).ring
}

/**
 * `offsetRing` on a ring already without repeats, each segment (point i to
 * i + 1) pushed its own distance, saying which of its vertices each input
 * point became: `from[i]` is one index, or two where a corner was cut
 * square or the allowance steps (a hem's 25 mm meeting a side seam's 10 mm
 * in a straight line).
 */
function offsetRingIndexed({ points, distances }: { points: readonly Point2[]; distances: readonly number[] }): { ring: Point2[]; from: number[][] } {
  const count = points.length

  if (count < 3 || distances.every((distance) => distance === 0)) {
    return { ring: [...points], from: points.map((_, index) => [index]) }
  }

  const out: Point2[] = []
  const from: number[][] = []

  for (let i = 0; i < count; i += 1) {
    const start = out.length
    const previous = points[(i - 1 + count) % count]!
    const point = points[i]!
    const next = points[(i + 1) % count]!
    const d1 = distances[(i - 1 + count) % count]!
    const d2 = distances[i]!
    const n1 = rightNormal(previous, point)
    const n2 = rightNormal(point, next)
    const square = () => {
      out.push([point[0] + n1[0] * d1, point[1] + n1[1] * d1], [point[0] + n2[0] * d2, point[1] + n2[1] * d2])
      from.push([start, start + 1])
    }
    // The offset vertex is where the two offset lines meet: X · n1 = d1 and X · n2 = d2.
    const det = n1[0] * n2[1] - n1[1] * n2[0]

    if (Math.abs(det) < 1e-9) {
      if (n1[0] * n2[0] + n1[1] * n2[1] > 0 && Math.abs(d1 - d2) < 1e-9) {
        // Straight on at one allowance.
        out.push([point[0] + n1[0] * d1, point[1] + n1[1] * d1])
        from.push([start])
      } else {
        // Doubles straight back on itself, or the allowance steps: out on both sides.
        square()
      }

      continue
    }

    const offset: Point2 = [(d1 * n2[1] - d2 * n1[1]) / det, (d2 * n1[0] - d1 * n2[0]) / det]
    const reach = Math.hypot(offset[0], offset[1])
    const widest = Math.max(Math.abs(d1), Math.abs(d2))
    // Which way it turns: a left turn on a counter-clockwise ring is a
    // convex corner, where the offset opens out and may need squaring off.
    const turn = (point[0] - previous[0]) * (next[1] - point[1]) - (point[1] - previous[1]) * (next[0] - point[0])
    const opensOut = widest > 0 && (d1 + d2 > 0 ? turn > 0 : turn < 0)

    // Past the limit: squared off where it opens out, and wherever two
    // allowances meet nearly in line (their lines cross far off).
    if (reach > MITRE_LIMIT * widest && (opensOut || Math.abs(d1 - d2) > 1e-9)) {
      square()
    } else {
      out.push([point[0] + offset[0], point[1] + offset[1]])
      from.push([start])
    }
  }

  return { ring: out, from }
}

/** Where the ray from `origin` along `direction` first meets the closed `ring`, or null if it never does. */
function rayHit(origin: Point2, direction: Point2, ring: readonly Point2[]): Point2 | null {
  let best = Infinity

  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const ex = b[0] - a[0]
    const ey = b[1] - a[1]
    const denominator = direction[0] * ey - direction[1] * ex

    if (Math.abs(denominator) < 1e-12) {
      continue
    }

    const wx = a[0] - origin[0]
    const wy = a[1] - origin[1]
    // origin + t · direction = a + u · (b − a)
    const t = (wx * ey - wy * ex) / denominator
    const u = (wx * direction[1] - wy * direction[0]) / denominator

    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) {
      best = t
    }
  }

  return Number.isFinite(best) ? [origin[0] + direction[0] * best, origin[1] + direction[1] * best] : null
}

export function boundsOf(rings: readonly (readonly Point2[])[]): Bounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const ring of rings) {
    for (const [x, y] of ring) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }

  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 0, maxY: 0 }
}

function ringArea(points: readonly Point2[]) {
  let area = 0

  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[(i + 1) % points.length]!
    area += x0 * y1 - x1 * y0
  }

  return area / 2
}

/** The point `distance` along the run, and the way out of the piece there. */
function pointAlong(run: readonly Point2[], distance: number): { at: Point2; out: Point2 } {
  let walked = 0

  for (let i = 1; i < run.length; i += 1) {
    const a = run[i - 1]!
    const b = run[i]!
    const step = Math.hypot(b[0] - a[0], b[1] - a[1])

    if (walked + step >= distance && step > 0) {
      const t = Math.max(0, (distance - walked) / step)
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out: rightNormal(a, b) }
    }

    walked += step
  }

  const last = run[run.length - 1]
  return { at: last ?? [0, 0], out: run.length > 1 ? rightNormal(run[run.length - 2]!, last!) : [0, 1] }
}

/** The run's halfway point along its length, and the way out of the piece there. */
function midway(run: readonly Point2[]): { at: Point2; out: Point2 } {
  return pointAlong(run, polylineLength(run) / 2)
}

type DrawnLike = { id: string; outline: PatternPoint[]; roles?: PatternPiece['roles'] }

/**
 * Each outline edge's allowance (edge i runs from point i to i + 1). A sewn
 * edge takes the seam's, or the neckline's where the seam is at the neck (a
 * hood or collar sewn on: both sides alike, so the cut edges line up). A
 * free edge takes the hem's on a hem or cuff, the neckline's at the neck,
 * else the seam's; one between them (a slit's opening, say) takes its free
 * run's, so a vent turns up with the hem.
 */
function edgeAllowances({ pattern, piece, pieces, allowances }: { pattern: CanonicalPattern; piece: DrawnLike; pieces: ReadonlyMap<string, DrawnLike>; allowances: Allowances }): number[] {
  const { outline } = piece
  const count = outline.length
  const roleSet = (of: DrawnLike, names: readonly ('hem' | 'cuff' | 'neck')[]) => new Set(names.flatMap((name) => of.roles?.[name] ?? []))
  const atNeck = (side: { piece: string; from: string; to: string }) => {
    const of = pieces.get(side.piece)
    const neck = of ? roleSet(of, ['neck']) : new Set<string>()
    return neck.has(side.from) && neck.has(side.to)
  }
  /** Edge indices a run from `from` to `to` (counter-clockwise) covers. */
  const edgesOf = (from: string, to: string) => {
    const start = outline.findIndex((point) => point.id === from)
    const end = outline.findIndex((point) => point.id === to)

    if (start < 0 || end < 0 || start === end) {
      return []
    }

    const edges: number[] = []

    for (let i = start; i !== end; i = (i + 1) % count) {
      edges.push(i)
    }

    return edges
  }

  const sewn: (number | null)[] = outline.map(() => null)

  for (const seam of pattern.seams) {
    const sides = [seam.a, seam.b, ...(seam.chain ?? [])]
    const allowance = sides.some(atNeck) ? allowances.neck : allowances.seam

    for (const side of sides.filter((entry) => entry.piece === piece.id)) {
      for (const edge of edgesOf(side.from, side.to)) {
        sewn[edge] = allowance
      }
    }
  }

  const hem = roleSet(piece, ['hem', 'cuff'])
  const neck = roleSet(piece, ['neck'])
  const own = outline.map((point, index): 'hem' | 'neck' | null => {
    const next = outline[(index + 1) % count]!
    return hem.has(point.id) && hem.has(next.id) ? 'hem' : neck.has(point.id) && neck.has(next.id) ? 'neck' : null
  })
  // Each free run (a stretch of free edges between seams): what its edges are.
  // Walked from a sewn edge, each run starts after one; with none, all is one run.
  const runOf = outline.map(() => 0)
  const runKinds: Set<'hem' | 'neck'>[] = [new Set()]
  const sewnAt = sewn.findIndex((value) => value !== null)

  for (let step = 1; step <= count; step += 1) {
    const index = (Math.max(0, sewnAt) + step) % count

    if (sewn[index] !== null) {
      continue
    }

    if (sewnAt >= 0 && sewn[(index - 1 + count) % count] !== null) {
      runKinds.push(new Set())
    }

    runOf[index] = runKinds.length - 1
    const kind = own[index]

    if (kind) {
      runKinds[runKinds.length - 1]!.add(kind)
    }
  }

  return outline.map((_, index) => {
    const value = sewn[index]

    if (value !== null && value !== undefined) {
      return value
    }

    const kind = own[index] ?? (runKinds[runOf[index]!]?.has('hem') ? 'hem' : runKinds[runOf[index]!]?.has('neck') ? 'neck' : null)
    return kind === 'hem' ? allowances.hem : kind === 'neck' ? allowances.neck : allowances.seam
  })
}

/** Degrees the sew line turns at vertex `index`. */
function turnAt(ring: readonly Point2[], index: number) {
  const count = ring.length
  const before = ring[(index - 1 + count) % count]!
  const at = ring[index]!
  const after = ring[(index + 1) % count]!
  const a = Math.atan2(at[1] - before[1], at[0] - before[0])
  const b = Math.atan2(after[1] - at[1], after[0] - at[0])
  const turn = Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI)
  return (turn * 180) / Math.PI
}

/**
 * Whether a seam side runs round an armhole: one of its ends is an
 * underarm (the piece's `armhole` role names the underarm points). That
 * end, or null.
 */
function underarmEnd(piece: DrawnLike, side: { from: string; to: string }): 'from' | 'to' | null {
  const armhole = new Set(piece.roles?.armhole ?? [])
  const fromIn = armhole.has(side.from)
  const toIn = armhole.has(side.to)
  return fromIn === toIn ? null : fromIn ? 'from' : 'to'
}

/** "Cut 1", or for a pair drawn as two pieces, which it pairs with. */
function cutNote({ pattern, piece, labels }: { pattern: CanonicalPattern; piece: { id: string }; labels: ReadonlyMap<string, string> }): ExportPiece['cut'] {
  const own = pattern.pieces.find((entry) => entry.id === piece.id)
  const mirror = pattern.pieces.find((entry) => entry.mirrorOf === piece.id)

  if (own?.mirrorOf) {
    return { quantity: 1, note: `Cut 1, mirror of ${labels.get(own.mirrorOf) ?? own.mirrorOf}` }
  }

  if (mirror) {
    return { quantity: 1, note: `Cut 1, pairs with ${labels.get(mirror.id) ?? mirror.id}` }
  }

  return { quantity: 1, note: 'Cut 1' }
}

/**
 * A point the line runs on through: marked smooth, or with both handles in
 * one line. A corner with a curve on one side still turns there.
 */
function isSmooth(point: PatternPoint) {
  if (point.k === 's') {
    return true
  }

  if (!point.hi || !point.ho) {
    return false
  }

  const [ix, iy] = point.hi
  const [ox, oy] = point.ho
  const cross = ix * oy - iy * ox
  return ix * ox + iy * oy < 0 && Math.abs(cross) <= 0.02 * Math.hypot(ix, iy) * Math.hypot(ox, oy)
}

/**
 * Each outline point's vertex (or, cut square, two) on the cut line: the
 * point's place in the flattened outline, then on the sew line without
 * repeats, then what the offset made of it. A point another lands on too
 * is given once.
 */
function cutVertices({
  outline,
  corners,
  sewIndex,
  cutFrom,
  cutLine,
}: {
  outline: readonly PatternPoint[]
  corners: readonly number[]
  sewIndex: readonly number[]
  cutFrom: readonly (readonly number[])[]
  cutLine: readonly Point2[]
}): Vertex[] {
  const seen = new Set<number>()

  return outline.flatMap((point, index) => {
    const cut = (cutFrom[sewIndex[corners[index]!]!] ?? []).filter((entry) => !seen.has(entry))
    cut.forEach((entry) => seen.add(entry))
    const smooth = isSmooth(point) && cut.length === 1
    return cut.map((entry): Vertex => ({ at: cutLine[entry]!, smooth }))
  })
}

/** Every piece of a pattern, mirrors drawn out, with its seams, allowances and notches. */
export function exportPieces({
  pattern,
  allowances = ALLOWANCES,
}: {
  pattern: CanonicalPattern
  allowances?: Allowances
}): ExportPiece[] {
  const allowance = allowances.seam
  const sources = new Map(pattern.pieces.map((piece) => [piece.id, piece]))
  // A mirror without roles of its own takes its source's.
  const pieces = expandPieces({ pattern }).map((piece) => (piece.roles ? piece : { ...piece, roles: sources.get(sources.get(piece.id)?.mirrorOf ?? '')?.roles }))
  const byId = new Map(pieces.map((piece) => [piece.id, piece]))
  const labels = new Map(pieces.map((piece) => [piece.id, piece.label]))
  const flats = new Map(pieces.map((piece) => [piece.id, flattenOutline({ outline: piece.outline, tolerance: TOLERANCE_MM })]))

  const drawn = pieces.map((piece): ExportPiece => {
    const flat = flats.get(piece.id)!
    const { points: sewLine, index: sewIndex } = dedupeIndexed(flat.points)
    // Each sew line segment takes its outline edge's allowance.
    const byEdge = edgeAllowances({ pattern, piece, pieces: byId, allowances })
    const segment = sewLine.map(() => allowance)
    const cornerAt = flat.corners.map((corner) => sewIndex[corner]!)

    piece.outline.forEach((_, edge) => {
      const start = cornerAt[edge]!
      let end = cornerAt[(edge + 1) % cornerAt.length]!

      if (end <= start && piece.outline.length > 1) {
        end += sewLine.length
      }

      for (let j = start; j < end; j += 1) {
        segment[j % sewLine.length] = byEdge[edge]!
      }
    })

    const { ring: cutLine, from: cutFrom } = offsetRingIndexed({ points: sewLine, distances: segment })
    const holes = (piece.holes ?? []).map((hole) => {
      const holeSew = dedupe(flattenOutline({ outline: hole, tolerance: TOLERANCE_MM }).points)
      return { sewLine: holeSew, cutLine: offsetRing({ ring: holeSew, distance: allowance }) }
    })
    const bounds = boundsOf([cutLine])
    const seams: SeamEdge[] = []
    const notches: Notch[] = []
    const notchAt = (at: Point2, out: Point2, balance: boolean) => {
      if (!notches.some((notch) => Math.hypot(notch.at[0] - at[0], notch.at[1] - at[1]) < 1)) {
        notches.push({ at, out, balance, cut: rayHit(at, out, cutLine) ?? [at[0] + out[0] * allowance, at[1] + out[1] * allowance] })
      }
    }

    pattern.seams.forEach((seam, index) => {
      // A chained seam's later stretches are labelled too, each against the whole other side.
      for (const [side, other] of [[seam.a, seam.b] as const, [seam.b, seam.a] as const, ...(seam.chain ?? []).map((link) => [link, seam.a] as const)]) {
        if (side.piece !== piece.id) {
          continue
        }

        const run = outlineRun({ flat, outline: piece.outline, from: side.from, to: side.to })

        if (run.length < 2) {
          continue
        }

        const middle = midway(run)
        const inset = Math.max(allowance, 20)
        seams.push({
          seamId: seam.id,
          label: seamLabel(index),
          // A seam chained over several pieces (a yoke over three front panels) names them all from the whole side.
          joins: (side === seam.a && seam.chain ? [seam.b, ...seam.chain] : [other]).map((entry) => labels.get(entry.piece) ?? entry.piece).join(' then '),
          lengthMm: polylineLength(run),
          labelAt: [middle.at[0] - middle.out[0] * inset, middle.at[1] - middle.out[1] * inset],
          run,
          kind: seam.kind,
        })

        // A seam's end is notched where it isn't a plain corner (`SEAM_END_NOTCH_DEG`):
        // a slit's top, the sleeve cap's crown (which meets the shoulder seam).
        for (const end of [run[0]!, run[run.length - 1]!]) {
          const at = sewLine.findIndex((point) => Math.hypot(point[0] - end[0], point[1] - end[1]) < 1e-6)

          if (at < 0 || turnAt(sewLine, at) > SEAM_END_NOTCH_DEG) {
            continue
          }

          const n1 = rightNormal(sewLine[(at - 1 + sewLine.length) % sewLine.length]!, end)
          const n2 = rightNormal(end, sewLine[(at + 1) % sewLine.length]!)
          const length = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]) || 1
          notchAt(end, [(n1[0] + n2[0]) / length, (n1[1] + n2[1]) / length], false)
        }

        // Balance notches round an armhole and the sleeve cap set into it:
        // one on the front, two on the back (so a sleeve can't go in the
        // wrong way round), a third of the armhole up from the underarm,
        // the same distance along the cap.
        const otherPiece = byId.get(other.piece)
        const isBodice = (entry: { place: { anchor: string } }) => entry.place.anchor === 'front' || entry.place.anchor === 'back'

        // Bodice to sleeve only: a side seam runs from an underarm too, but bodice to bodice.
        if (otherPiece && other.piece !== piece.id && isBodice(piece) !== isBodice(otherPiece)) {
          const bodice = isBodice(piece) ? piece : otherPiece
          const bodiceSide = bodice === piece ? side : other
          const bodiceEnd = underarmEnd(bodice, bodiceSide)

          if (bodiceEnd) {
            // The sleeve's underarm is the end that meets the bodice's (a.from meets b.to).
            const ownEnd = bodice === piece ? bodiceEnd : bodiceEnd === 'from' ? 'to' : 'from'
            const bodiceRun = outlineRun({ flat: flats.get(bodice.id)!, outline: bodice.outline, from: bodiceSide.from, to: bodiceSide.to })
            const fromUnderarm = polylineLength(bodiceRun) * BALANCE_AT
            const offsets = bodice.place.anchor === 'back' ? [-DOUBLE_NOTCH_GAP_MM / 2, DOUBLE_NOTCH_GAP_MM / 2] : [0]
            const total = polylineLength(run)

            for (const offset of offsets) {
              const along = fromUnderarm + offset
              const mark = pointAlong(run, ownEnd === 'from' ? along : total - along)
              notchAt(mark.at, mark.out, true)
            }
          }
        }
      }
    })

    const marks = {
      pockets: (pattern.trims?.pockets ?? [])
        .filter((pocket) => pocket.piece === piece.id)
        .flatMap((pocket) => {
          const flap = flapShape(pocket)
          return flap ? [pocketOutline(pocket), pocketOutline(flap)] : [pocketOutline(pocket)]
        }),
      buttons: (pattern.trims?.buttons ?? []).filter((button) => button.piece === piece.id).map((button): { at: Point2; sizeMm: number } => ({ at: [button.x, button.y], sizeMm: button.size })),
    }

    return {
      ...grainOf(sewLine),
      marks,
      cut: cutNote({ pattern, piece, labels }),
      id: piece.id,
      label: piece.label,
      panel: piece.panel,
      fabric: piece.fabric ?? null,
      mirrored: piece.mirrored,
      sewLine,
      vertices: cutVertices({ outline: piece.outline, corners: flat.corners, sewIndex, cutFrom, cutLine }),
      cutLine,
      holes,
      bounds,
      widthMm: bounds.maxX - bounds.minX,
      heightMm: bounds.maxY - bounds.minY,
      areaMm2: Math.abs(ringArea(sewLine)) - holes.reduce((sum, hole) => sum + Math.abs(ringArea(hole.sewLine)), 0),
      seams,
      notches,
    }
  })

  // Each pocket is a cut piece too, cut from its host's cloth, and so is its flap.
  const pockets = (pattern.trims?.pockets ?? []).flatMap((pocket): ExportPiece[] => {
    const host = pieces.find((piece) => piece.id === pocket.piece)

    if (!host) {
      return []
    }

    const name = trimName({ trims: pattern.trims, id: pocket.id })
    const flap = flapShape(pocket)
    const button = flapButtonAt(pocket)
    const buttons = button ? [{ at: button, sizeMm: FLAP_BUTTON_MM }] : []
    const cut = ({ id, label, shape }: { id: string; label: string; shape: typeof pocket }): ExportPiece => {
      const sewLine = dedupe(pocketOutline(shape))
      const cutLine = offsetRing({ ring: sewLine, distance: allowance })
      const bounds = boundsOf([cutLine])

      return {
        ...grainOf(sewLine),
        id,
        label,
        panel: host.panel,
        fabric: host.fabric ?? null,
        mirrored: false,
        sewLine,
        vertices: [],
        cutLine,
        holes: [],
        bounds,
        widthMm: bounds.maxX - bounds.minX,
        heightMm: bounds.maxY - bounds.minY,
        areaMm2: Math.abs(ringArea(sewLine)),
        cut: { quantity: 1, note: 'Cut 1' },
        seams: [],
        notches: [],
        marks: { pockets: [], buttons },
        // A flap is cut from the same cloth as its pocket, and takes its print.
        sewnOnto: { piece: host.id, label: host.label, edges: [...shape.sewn], print: pocket.print ?? 'matched' },
      }
    }

    return [cut({ id: `pocket-${pocket.id}`, label: name, shape: pocket }), ...(flap ? [cut({ id: `flap-${pocket.id}`, label: `${name} flap`, shape: flap })] : [])]
  })

  return [...drawn, ...pockets]
}

/** One size's pieces. */
export type SizedPieces = { size: FitSize; pieces: ExportPiece[] }

/**
 * What grading couldn't keep true, each with the sizes it happens in.
 * `seams`: sew seams whose two sides differ in a graded size by more than
 * `seamCheck` allows. `pieces`: the studio's sewability check
 * (`validateGeometry`) faulting a piece or trim in a graded size where the
 * sample passed it (seam lengths are left to `seamCheck`, which measures
 * them against the sample's own difference).
 */
export type GradedCheck = {
  seams: { seamId: string; /** As in the piece notes: A, B, … */ label: string; /** "Hood, left side to Back". */ between: string; sizes: FitSize[] }[]
  pieces: { name: string; problem: string; sizes: FitSize[] }[]
}

/** A graded set and its check. */
export type GradedExport = { sizes: SizedPieces[]; check: GradedCheck }

const PROBLEMS: Record<Exclude<GeometryIssue['code'], 'seam-length'>, string> = {
  'crosses-itself': 'crosses itself',
  clockwise: 'is drawn inside out',
  'too-small': 'is too small to sew',
  'sharp-corner': 'has a corner too sharp to sew',
  'outside-frame': 'reaches past its print area',
  'seams-overlap': 'has seams that overlap',
  'hole-crosses': 'has a cut-out that crosses an edge',
  'hole-outside': 'has a cut-out outside it',
  'hole-near-edge': 'has a cut-out too near an edge',
  'hole-too-small': 'has a cut-out too small to stay open',
  'trim-outside': 'reaches past the edge of its piece',
  'trim-near-edge': 'is too near a seam or edge',
  'trim-over-hole': 'is over a cut-out',
  'trims-overlap': 'overlaps another trim',
  'collar-no-neck': 'has a collar with no neckline',
  'pocket-on-dress': 'has a pocket on a dress',
}

/** One issue, keyed so the same fault in two sizes is one entry. */
function issueKey(issue: GeometryIssue) {
  return JSON.stringify([issue.code, 'piece' in issue ? issue.piece : '', 'trim' in issue ? issue.trim : '', 'point' in issue ? issue.point : '', 'hole' in issue ? issue.hole : ''])
}

/**
 * The pieces in every size (`grading.ts`), smallest first, and what
 * grading couldn't keep true (`GradedCheck`): a graded draft for pattern
 * CAD, the sample size exactly as `exportPieces` draws it. A size that
 * fails its check is still drawn; the files say what to look at.
 */
export function gradedExport({
  pattern,
  sizes = FIT_SIZES,
  base = DEFAULT_FIT_SIZE,
  allowances = ALLOWANCES,
}: {
  pattern: CanonicalPattern
  sizes?: readonly FitSize[]
  base?: FitSize
  allowances?: Allowances
}): GradedExport {
  const labelOf = (id: string) => pattern.pieces.find((piece) => piece.id === id)?.label || id
  const sampleIssues = new Set(validateGeometry({ pattern }).map(issueKey))
  const seams = new Map<string, GradedCheck['seams'][number]>()
  const pieces = new Map<string, GradedCheck['pieces'][number]>()
  const graded = sizes.map((size) => ({ size, pattern: gradePattern({ pattern, size, base }) }))

  for (const { size, pattern: sized } of graded.filter((entry) => entry.size !== base)) {
    for (const entry of seamCheck({ pattern: sized, base: pattern }).filter((result) => !result.ok)) {
      const index = pattern.seams.findIndex((seam) => seam.id === entry.seam)
      const seam = pattern.seams[index]!
      const found = seams.get(entry.seam) ?? {
        seamId: entry.seam,
        label: seamLabel(index),
        between: `${labelOf(seam.a.piece)} to ${[seam.b, ...(seam.chain ?? [])].map((side) => labelOf(side.piece)).join(' then ')}`,
        sizes: [],
      }
      found.sizes.push(size)
      seams.set(entry.seam, found)
    }

    for (const issue of validateGeometry({ pattern: sized })) {
      const key = issueKey(issue)

      if (issue.code === 'seam-length' || sampleIssues.has(key)) {
        continue
      }

      const name = 'piece' in issue ? labelOf(issue.piece) : 'name' in issue ? issue.name : 'The pattern'
      const found = pieces.get(key) ?? { name, problem: PROBLEMS[issue.code], sizes: [] }

      if (!found.sizes.includes(size)) {
        found.sizes.push(size)
      }

      pieces.set(key, found)
    }
  }

  return {
    sizes: graded.map(({ size, pattern: sized }) => ({ size, pieces: exportPieces({ pattern: sized, allowances }) })),
    check: { seams: [...seams.values()], pieces: [...pieces.values()] },
  }
}

/** The pieces in every size, without the check: `gradedExport`'s `sizes`. */
export function exportGradedPieces(options: Parameters<typeof gradedExport>[0]): SizedPieces[] {
  return gradedExport(options).sizes
}

/**
 * A graded check as the files' annotation lines (sizes named; the files
 * name each size anyway): none when every seam and piece passed.
 */
export function gradedCheckLines(check: GradedCheck): string[] {
  return [
    ...(check.seams.length ? [`Seam check failed: ${check.seams.map((seam) => `${seam.label} ${seam.seamId}, ${seam.between} (${seam.sizes.join(' ')})`).join('; ')}`] : []),
    ...(check.pieces.length ? [`Check before cutting: ${check.pieces.map((piece) => `${piece.name} ${piece.problem} (${piece.sizes.join(' ')})`).join('; ')}`] : []),
  ]
}

/** Straight grain: up the piece through its middle. */
function grainOf(sewLine: readonly Point2[]): { grain: [Point2, Point2] } {
  const sewBounds = boundsOf([sewLine])
  const middleX = (sewBounds.minX + sewBounds.maxX) / 2
  const span = (sewBounds.maxY - sewBounds.minY) * 0.35
  const middleY = (sewBounds.minY + sewBounds.maxY) / 2
  return {
    grain: [
      [middleX, middleY - span],
      [middleX, middleY + span],
    ],
  }
}

/** "512 mm", "512.5 mm": a tenth of a millimetre at most. */
export function formatMm(value: number) {
  return `${Math.round(value * 10) / 10} mm`
}
