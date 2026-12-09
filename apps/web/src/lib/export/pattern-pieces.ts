import { DEFAULT_FIT_SIZE, FIT_SIZES, type FitSize } from '../fit-estimate.ts'
import { flattenOutline, outlineRun, polylineLength } from '../pattern/bezier.ts'
import { gradePattern } from '../pattern/grading.ts'
import { expandPieces } from '../pattern/mirror.ts'
import type { CanonicalPattern, PatternFabric, PatternPoint, PocketEdge, PocketPrint } from '../pattern/pattern-document.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import { FLAP_BUTTON_MM, flapButtonAt, flapShape, pocketOutline, trimName } from '../pattern/trims.ts'

/**
 * Pattern pieces ready to leave the studio (M5): each piece's sew line, its
 * cut line a seam allowance outside it, its seams labelled and measured,
 * all in real millimetres in the piece's own frame (y up, as stored). The
 * SVG, DXF and tech pack all draw from this, so they agree.
 */

/** One allowance all round, the usual default in CLO 3D and Browzwear. */
export const SEAM_ALLOWANCE_MM = 10

/** Flattening tolerance for curves, millimetres: far below a cutter's. */
const TOLERANCE_MM = 0.25

/** Past this many allowances out, a sharp corner is cut square instead of running to a point. */
const MITRE_LIMIT = 2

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

export type Notch = { at: Point2; /** Unit vector pointing out of the piece. */ out: Point2 }

/**
 * An outline point as drawn, before its curves are flattened: `smooth`
 * where the line runs on through it (a curve point, AAMA layer 3), not
 * where it turns (a turn point, layer 2).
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
  /** The outline's own points on the sew line, in order; none for a pocket, drawn from its measures. */
  vertices: Vertex[]
  /** Where the cloth is cut: the sew line pushed out by the allowance. */
  cutLine: Point2[]
  /** Cut-outs: each hole's sew line (clockwise) and its cut line, an allowance inside the hole. */
  holes: { sewLine: Point2[]; cutLine: Point2[] }[]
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

function dedupe(points: readonly Point2[]): Point2[] {
  const out: Point2[] = []

  for (const point of points) {
    const last = out[out.length - 1]

    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-6) {
      out.push(point)
    }
  }

  while (out.length > 1 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= 1e-6) {
    out.pop()
  }

  return out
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
  const count = points.length

  if (count < 3 || distance === 0) {
    return [...points]
  }

  const out: Point2[] = []

  for (let i = 0; i < count; i += 1) {
    const previous = points[(i - 1 + count) % count]!
    const point = points[i]!
    const next = points[(i + 1) % count]!
    const n1 = rightNormal(previous, point)
    const n2 = rightNormal(point, next)
    const sum: Point2 = [n1[0] + n2[0], n1[1] + n2[1]]
    const sumLength = Math.hypot(sum[0], sum[1])
    // cos of half the turn: the mitre is distance / that.
    const cosHalf = sumLength / 2

    if (sumLength < 1e-9) {
      // Doubles straight back on itself: step out on both sides.
      out.push([point[0] + n1[0] * distance, point[1] + n1[1] * distance], [point[0] + n2[0] * distance, point[1] + n2[1] * distance])
      continue
    }

    const mitre = distance / cosHalf
    const direction: Point2 = [sum[0] / sumLength, sum[1] / sumLength]
    // Which way it turns: a left turn on a counter-clockwise ring is a
    // convex corner, where the offset opens out and may need squaring off.
    const turn = (point[0] - previous[0]) * (next[1] - point[1]) - (point[1] - previous[1]) * (next[0] - point[0])
    const opensOut = distance > 0 ? turn > 0 : turn < 0

    if (opensOut && Math.abs(mitre) > MITRE_LIMIT * Math.abs(distance)) {
      out.push([point[0] + n1[0] * distance, point[1] + n1[1] * distance], [point[0] + n2[0] * distance, point[1] + n2[1] * distance])
    } else {
      out.push([point[0] + direction[0] * mitre, point[1] + direction[1] * mitre])
    }
  }

  return out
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

/** The run's halfway point along its length, and the way out of the piece there. */
function midway(run: readonly Point2[]): { at: Point2; out: Point2 } {
  const total = polylineLength(run)
  let walked = 0

  for (let i = 1; i < run.length; i += 1) {
    const a = run[i - 1]!
    const b = run[i]!
    const step = Math.hypot(b[0] - a[0], b[1] - a[1])

    if (walked + step >= total / 2 && step > 0) {
      const t = (total / 2 - walked) / step
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out: rightNormal(a, b) }
    }

    walked += step
  }

  return { at: run[0] ?? [0, 0], out: [0, 1] }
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

/** Every piece of a pattern, mirrors drawn out, with its seams and allowance. */
export function exportPieces({
  pattern,
  allowance = SEAM_ALLOWANCE_MM,
}: {
  pattern: CanonicalPattern
  allowance?: number
}): ExportPiece[] {
  const pieces = expandPieces({ pattern })
  const labels = new Map(pieces.map((piece) => [piece.id, piece.label]))
  const flats = new Map(pieces.map((piece) => [piece.id, flattenOutline({ outline: piece.outline, tolerance: TOLERANCE_MM })]))

  const drawn = pieces.map((piece): ExportPiece => {
    const flat = flats.get(piece.id)!
    const sewLine = dedupe(flat.points)
    const cutLine = offsetRing({ ring: sewLine, distance: allowance })
    const holes = (piece.holes ?? []).map((hole) => {
      const holeSew = dedupe(flattenOutline({ outline: hole, tolerance: TOLERANCE_MM }).points)
      return { sewLine: holeSew, cutLine: offsetRing({ ring: holeSew, distance: allowance }) }
    })
    const bounds = boundsOf([cutLine])
    const seams: SeamEdge[] = []
    const notches: Notch[] = []

    pattern.seams.forEach((seam, index) => {
      for (const [side, other] of [
        [seam.a, seam.b],
        [seam.b, seam.a],
      ] as const) {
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
          joins: labels.get(other.piece) ?? other.piece,
          lengthMm: polylineLength(run),
          labelAt: [middle.at[0] - middle.out[0] * inset, middle.at[1] - middle.out[1] * inset],
          run,
          kind: seam.kind,
        })

        for (const end of [run[0]!, run[run.length - 1]!]) {
          const at = sewLine.findIndex((point) => Math.hypot(point[0] - end[0], point[1] - end[1]) < 1e-6)
          const before = sewLine[(at - 1 + sewLine.length) % sewLine.length]!
          const after = sewLine[(at + 1) % sewLine.length]!
          const n1 = rightNormal(before, end)
          const n2 = rightNormal(end, after)
          const length = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]) || 1
          const out: Point2 = at >= 0 ? [(n1[0] + n2[0]) / length, (n1[1] + n2[1]) / length] : [0, 1]

          if (!notches.some((notch) => Math.hypot(notch.at[0] - end[0], notch.at[1] - end[1]) < 1e-6)) {
            notches.push({ at: end, out })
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
      id: piece.id,
      label: piece.label,
      panel: piece.panel,
      fabric: piece.fabric ?? null,
      mirrored: piece.mirrored,
      sewLine,
      vertices: piece.outline.map((point) => ({ at: [point.x, point.y], smooth: isSmooth(point) })),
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
 * The pieces in every size (`grading.ts`), smallest first: a graded draft
 * for pattern CAD, the sample size exactly as `exportPieces` draws it.
 */
export function exportGradedPieces({
  pattern,
  sizes = FIT_SIZES,
  base = DEFAULT_FIT_SIZE,
  allowance = SEAM_ALLOWANCE_MM,
}: {
  pattern: CanonicalPattern
  sizes?: readonly FitSize[]
  base?: FitSize
  allowance?: number
}): SizedPieces[] {
  return sizes.map((size) => ({ size, pieces: exportPieces({ pattern: gradePattern({ pattern, size, base }), allowance }) }))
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
