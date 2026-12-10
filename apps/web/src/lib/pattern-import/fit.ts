import type { PatternPoint } from '../pattern/pattern-document.ts'
import type { Point2 } from '../pattern/triangulate.ts'

/**
 * Turning an imported outline (a closed polyline, as DXF and most SVG
 * pattern files carry it) back into whole-millimetre Bézier points.
 *
 * Two passes:
 * - **Exact.** Our own exports flatten each Bézier edge at evenly spaced
 *   `t` (`bezier.ts`). Fitted at those `t`, every edge comes back with the
 *   handles it was drawn with. Where the file marks the outline's own
 *   points (AAMA turn and curve points), those are the breaks; otherwise
 *   the fewest edges that each fit one cubic exactly.
 * - **Close.** Anything else (a curve flattened some other way, a hand
 *   drawing): corners where the line turns sharply, and between them as
 *   few cubics as keep within `tolerance` of the line.
 */

type Pair = [number, number]

export type FitOptions = {
  /** Indices into the ring that are outline points for certain (AAMA turn and curve points, notches). */
  breaks?: readonly number[]
  /** Of those, the ones the line runs on through (AAMA curve points). */
  smooth?: readonly number[]
  /** Most points the outline may end with. */
  maxPoints?: number
  /** How far an exact fit may stray, millimetres: the file's own rounding. */
  exactMm?: number
}

/** A fitted outline, and the ring index each point came from. */
export type FitResult = { outline: Omit<PatternPoint, 'id'>[]; from: number[]; exact: boolean }

const round = (value: number) => Math.round(value) + 0

/** No more points than this in one exact edge: `bezier.ts` flattens an edge into 64 steps at most. */
const MAX_STEPS = 64

/** Above this turn (degrees) a vertex is a corner for the close fit. */
export const CORNER_DEGREES = 32

export function turnDegrees(a: Point2, b: Point2, c: Point2) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const vx = c[0] - b[0]
  const vy = c[1] - b[1]
  const lu = Math.hypot(ux, uy)
  const lv = Math.hypot(vx, vy)

  if (lu < 1e-9 || lv < 1e-9) {
    return 0
  }

  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))
  return (Math.acos(cos) * 180) / Math.PI
}

type Cubic = [Point2, Point2, Point2, Point2]

function bez(c: Cubic, t: number): Point2 {
  const u = 1 - t
  const b0 = u * u * u
  const b1 = 3 * u * u * t
  const b2 = 3 * u * t * t
  const b3 = t * t * t
  return [b0 * c[0][0] + b1 * c[1][0] + b2 * c[2][0] + b3 * c[3][0], b0 * c[0][1] + b1 * c[1][1] + b2 * c[2][1] + b3 * c[3][1]]
}

/**
 * The cubic from `run[0]` to its last point through the points between,
 * at the parameters given: least squares for the two inner control
 * points. Null when the parameters can't pin them (fewer than two inner
 * points spread out).
 */
function fitAt(run: readonly Point2[], ts: readonly number[]): Cubic | null {
  const p0 = run[0]!
  const p3 = run[run.length - 1]!
  let a11 = 0
  let a12 = 0
  let a22 = 0
  let rx1 = 0
  let ry1 = 0
  let rx2 = 0
  let ry2 = 0

  for (let i = 1; i < run.length - 1; i += 1) {
    const t = ts[i]!
    const u = 1 - t
    const b0 = u * u * u
    const b1 = 3 * u * u * t
    const b2 = 3 * u * t * t
    const b3 = t * t * t
    const rx = run[i]![0] - b0 * p0[0] - b3 * p3[0]
    const ry = run[i]![1] - b0 * p0[1] - b3 * p3[1]
    a11 += b1 * b1
    a12 += b1 * b2
    a22 += b2 * b2
    rx1 += b1 * rx
    ry1 += b1 * ry
    rx2 += b2 * rx
    ry2 += b2 * ry
  }

  const det = a11 * a22 - a12 * a12

  if (Math.abs(det) < 1e-12) {
    return null
  }

  return [p0, [(a22 * rx1 - a12 * rx2) / det, (a22 * ry1 - a12 * ry2) / det], [(a11 * rx2 - a12 * rx1) / det, (a11 * ry2 - a12 * ry1) / det], p3]
}

/** Three points: the quadratic through the middle one at t = ½, raised to a cubic. */
function quadraticThrough(run: readonly Point2[]): Cubic {
  const [p0, m, p3] = [run[0]!, run[1]!, run[2]!]
  const q: Point2 = [2 * m[0] - (p0[0] + p3[0]) / 2, 2 * m[1] - (p0[1] + p3[1]) / 2]
  return [p0, [p0[0] + ((q[0] - p0[0]) * 2) / 3, p0[1] + ((q[1] - p0[1]) * 2) / 3], [p3[0] + ((q[0] - p3[0]) * 2) / 3, p3[1] + ((q[1] - p3[1]) * 2) / 3], p3]
}

function uniform(count: number) {
  return Array.from({ length: count }, (_, i) => i / (count - 1))
}

/** How far the run's inner points are from the cubic at their parameters. */
function strayAt(run: readonly Point2[], ts: readonly number[], cubic: Cubic) {
  let worst = 0

  for (let i = 1; i < run.length - 1; i += 1) {
    const p = bez(cubic, ts[i]!)
    worst = Math.max(worst, Math.hypot(p[0] - run[i]![0], p[1] - run[i]![1]))
  }

  return worst
}

/** One edge fitted at evenly spaced `t`, as our exports flatten it, or null if it isn't one. */
function exactEdge(run: readonly Point2[], tolerance: number): Cubic | null {
  if (run.length === 2) {
    return [run[0]!, run[0]!, run[1]!, run[1]!]
  }

  // Three or four points fit some cubic whatever they are, so they're a
  // curve only if they sag as little as our flattening leaves a curve
  // flattened into so few steps; else they're two or three straight edges.
  if (run.length <= 4 && sag(run) > 0.3 * (run.length - 1) ** 2) {
    return null
  }

  if (run.length === 3) {
    return quadraticThrough(run)
  }

  const ts = uniform(run.length)
  const cubic = fitAt(run, ts)
  return cubic && strayAt(run, ts, cubic) <= tolerance ? cubic : null
}

/** How far the run strays from its chord. */
function sag(run: readonly Point2[]) {
  const a = run[0]!
  const b = run[run.length - 1]!
  return Math.max(...run.map((p) => distanceToSegment(p, a, b)))
}

function distanceToSegment(p: Point2, a: Point2, b: Point2) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const len2 = ux * ux + uy * uy
  let t = len2 > 0 ? ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - (a[0] + ux * t), p[1] - (a[1] + uy * t))
}

/** Parameters by length along the run, 0 to 1. */
function chordParams(run: readonly Point2[]) {
  const ts = [0]

  for (let i = 1; i < run.length; i += 1) {
    ts.push(ts[i - 1]! + Math.hypot(run[i]![0] - run[i - 1]![0], run[i]![1] - run[i - 1]![1]))
  }

  const total = ts[ts.length - 1]! || 1
  return ts.map((t) => t / total)
}

/** A few Newton steps pulling each parameter to the nearest point on the cubic. */
function reparameterise(run: readonly Point2[], ts: number[], c: Cubic) {
  return ts.map((t, i) => {
    if (i === 0 || i === ts.length - 1) {
      return t
    }

    const u = 1 - t
    const p = bez(c, t)
    const d1: Point2 = [
      3 * (u * u * (c[1][0] - c[0][0]) + 2 * u * t * (c[2][0] - c[1][0]) + t * t * (c[3][0] - c[2][0])),
      3 * (u * u * (c[1][1] - c[0][1]) + 2 * u * t * (c[2][1] - c[1][1]) + t * t * (c[3][1] - c[2][1])),
    ]
    const d2: Point2 = [6 * (u * (c[2][0] - 2 * c[1][0] + c[0][0]) + t * (c[3][0] - 2 * c[2][0] + c[1][0])), 6 * (u * (c[2][1] - 2 * c[1][1] + c[0][1]) + t * (c[3][1] - 2 * c[2][1] + c[1][1]))]
    const dx = p[0] - run[i]![0]
    const dy = p[1] - run[i]![1]
    const numerator = dx * d1[0] + dy * d1[1]
    const denominator = d1[0] * d1[0] + d1[1] * d1[1] + dx * d2[0] + dy * d2[1]
    return denominator === 0 ? t : Math.max(0, Math.min(1, t - numerator / denominator))
  })
}

/** The run as cubics within `tolerance`, split where it strays most. Each entry is [start index, cubic or null for straight]. */
function closeRun(run: readonly Point2[], offset: number, tolerance: number): { start: number; cubic: Cubic | null }[] {
  const a = run[0]!
  const b = run[run.length - 1]!

  if (run.every((p) => distanceToSegment(p, a, b) <= tolerance * 0.6)) {
    return [{ start: offset, cubic: null }]
  }

  if (run.length === 3) {
    return [{ start: offset, cubic: quadraticThrough(run) }]
  }

  let ts = chordParams(run)
  let cubic = fitAt(run, ts)

  for (let pass = 0; pass < 4 && cubic; pass += 1) {
    ts = reparameterise(run, ts, cubic)
    cubic = fitAt(run, ts)
  }

  if (cubic && strayAt(run, ts, cubic) <= tolerance) {
    return [{ start: offset, cubic }]
  }

  // Split where it strays most (never at an end).
  let split = Math.floor(run.length / 2)

  if (cubic) {
    let worst = -1

    for (let i = 1; i < run.length - 1; i += 1) {
      const p = bez(cubic, ts[i]!)
      const away = Math.hypot(p[0] - run[i]![0], p[1] - run[i]![1])

      if (away > worst) {
        worst = away
        split = i
      }
    }
  }

  return [...closeRun(run.slice(0, split + 1), offset, tolerance), ...closeRun(run.slice(split), offset + split, tolerance)]
}

/** The ring from `start` round to `end` (inclusive), wrapping. */
function ringRun(ring: readonly Point2[], start: number, end: number) {
  const n = ring.length
  const out: Point2[] = []

  for (let i = start; ; i = (i + 1) % n) {
    out.push(ring[i]!)

    if (i === end % n && out.length > 1) {
      return out
    }
  }
}

/**
 * The fewest edges, each one cubic at evenly spaced `t`, along the open
 * run (both ends fixed). A three- or four-point edge fits almost anything,
 * so it costs a little more than a longer one and never wins a tie.
 * Indices into the run where edges start (0 first), or null when some
 * stretch fits nothing.
 */
function segmentRun(run: readonly Point2[], tolerance: number): number[] | null {
  const n = run.length - 1
  const cost = new Array<number>(n + 1).fill(Infinity)
  const back = new Array<number>(n + 1).fill(-1)
  cost[0] = 0

  for (let j = 1; j <= n; j += 1) {
    for (let i = Math.max(0, j - MAX_STEPS); i < j; i += 1) {
      if (cost[i]! === Infinity) {
        continue
      }

      const piece = run.slice(i, j + 1)

      if (!exactEdge(piece, tolerance)) {
        continue
      }

      const step = 1 + (piece.length === 3 || piece.length === 4 ? 0.25 : 0)

      if (cost[i]! + step < cost[j]! - 1e-9) {
        cost[j] = cost[i]! + step
        back[j] = i
      }
    }
  }

  if (cost[n] === Infinity) {
    return null
  }

  const starts: number[] = []

  for (let j = n; j > 0; j = back[j]!) {
    starts.push(back[j]!)
  }

  return starts.reverse()
}

/** The exact edges round the ring, keeping every `fixed` index a point. Ring indices, or null. */
function exactSegments(ring: readonly Point2[], fixed: readonly number[], tolerance: number): number[] | null {
  const out: number[] = []

  for (let k = 0; k < fixed.length; k += 1) {
    const start = fixed[k]!
    const end = fixed[(k + 1) % fixed.length]!
    const run = ringRun(ring, start, fixed.length === 1 ? start + ring.length : end)
    const starts = segmentRun(run, tolerance)

    if (!starts) {
      return null
    }

    out.push(...starts.map((offset) => (start + offset) % ring.length))
  }

  return out
}

/** Points from edges: each break with the handles of the edge after it (`cubics[k]`, null when straight) and before it. */
function toOutline(ring: readonly Point2[], breaks: readonly number[], cubics: readonly (Cubic | null)[], smooth: ReadonlySet<number>) {
  const outline: Omit<PatternPoint, 'id'>[] = breaks.map((index) => ({ x: round(ring[index]![0]), y: round(ring[index]![1]) }))

  breaks.forEach((_, k) => {
    const cubic = cubics[k]

    if (!cubic) {
      return
    }

    const a = outline[k]!
    const b = outline[(k + 1) % outline.length]!
    const ho: Pair = [round(cubic[1][0] - cubic[0][0]), round(cubic[1][1] - cubic[0][1])]
    const hi: Pair = [round(cubic[2][0] - cubic[3][0]), round(cubic[2][1] - cubic[3][1])]

    if (ho[0] !== 0 || ho[1] !== 0) {
      a.ho = ho
    }

    if (hi[0] !== 0 || hi[1] !== 0) {
      b.hi = hi
    }
  })

  outline.forEach((point, k) => {
    if (smooth.has(breaks[k]!) || (point.hi && point.ho && inLine(point.hi, point.ho))) {
      point.k = 's'
    }
  })

  return outline
}

/** Each edge between consecutive breaks fitted exactly (a straight one as its two ends), or null where it doesn't fit. */
function edgesBetween(ring: readonly Point2[], breaks: readonly number[], tolerance: number) {
  return breaks.map((start, k) => exactEdge(ringRun(ring, start, breaks[(k + 1) % breaks.length]!), tolerance))
}

/** A two-point edge is straight: no handles. */
function straightOrCurve(cubic: Cubic | null): Cubic | null {
  return cubic && (cubic[1] !== cubic[0] || cubic[2] !== cubic[3]) ? cubic : null
}

/** Handles pointing opposite ways along one line, within a degree or two. */
function inLine(hi: Pair, ho: Pair) {
  const cross = hi[0] * ho[1] - hi[1] * ho[0]
  return hi[0] * ho[0] + hi[1] * ho[1] < 0 && Math.abs(cross) <= 0.03 * Math.hypot(...hi) * Math.hypot(...ho)
}

/** The ring's corners for the close fit: sharp turns, plus any given breaks. */
function cornersOf(ring: readonly Point2[], given: readonly number[]) {
  const n = ring.length
  const corners = new Set(given)

  for (let i = 0; i < n; i += 1) {
    if (turnDegrees(ring[(i - 1 + n) % n]!, ring[i]!, ring[(i + 1) % n]!) > CORNER_DEGREES) {
      corners.add(i)
    }
  }

  if (corners.size === 0) {
    corners.add(0)
  }

  return [...corners].sort((a, b) => a - b)
}

function closeFit(ring: readonly Point2[], given: readonly number[], smooth: ReadonlySet<number>, tolerance: number) {
  const corners = cornersOf(ring, given)
  const edges: { start: number; cubic: Cubic | null }[] = []

  corners.forEach((start, k) => {
    const end = corners[(k + 1) % corners.length]!
    const run = ringRun(ring, start, end === start ? start + ring.length : end)
    edges.push(...closeRun(run, start, tolerance).map((edge) => ({ ...edge, start: edge.start % ring.length })))
  })

  const breaks = edges.map((edge) => edge.start)
  return { breaks, outline: toOutline(ring, breaks, edges.map((edge) => edge.cubic), smooth) }
}

/**
 * Whole-millimetre Bézier points for a closed ring (counter-clockwise or
 * not; the order is kept), with the ring index each came from.
 */
export function fitOutline(ring: readonly Point2[], { breaks = [], smooth = [], maxPoints = 64, exactMm = 0.02 }: FitOptions = {}): FitResult {
  const smoothSet = new Set(smooth)
  const sorted = [...new Set(breaks)].sort((a, b) => a - b)

  // Exact, from the file's own marks: every run between them one edge.
  if (sorted.length >= 3) {
    const fits = edgesBetween(ring, sorted, exactMm * 5)

    if (fits.every(Boolean)) {
      return { outline: toOutline(ring, sorted, fits.map(straightOrCurve), smoothSet), from: sorted, exact: true }
    }
  }

  // Exact edges between the marks (or, with none, from the sharpest corner, which is a point for certain).
  let sharpest = 0
  let sharpestTurn = -1

  ring.forEach((point, i) => {
    const turn = turnDegrees(ring[(i - 1 + ring.length) % ring.length]!, point, ring[(i + 1) % ring.length]!)

    if (turn > sharpestTurn) {
      sharpestTurn = turn
      sharpest = i
    }
  })

  const exact = exactSegments(ring, sorted.length > 0 ? sorted : [sharpest], exactMm)

  // The close fit for comparison: an exact fit that needs far more points is a flattened curve, not ours.
  for (const tolerance of [0.5, 1, 2, 4]) {
    const close = closeFit(ring, sorted, smoothSet, tolerance)

    if (exact && exact.length <= maxPoints && exact.length <= Math.max(close.breaks.length * 2, close.breaks.length + 4)) {
      return { outline: toOutline(ring, exact, edgesBetween(ring, exact, Infinity).map(straightOrCurve), smoothSet), from: exact, exact: true }
    }

    if (close.breaks.length <= maxPoints) {
      return { outline: close.outline, from: close.breaks, exact: false }
    }
  }

  const coarse = closeFit(ring, sorted, smoothSet, 8)
  return { outline: coarse.outline, from: coarse.breaks, exact: false }
}

/** A polyline's vertices with near-repeats (and a closing repeat) dropped. */
export function cleanRing(points: readonly Point2[], epsilon = 1e-3): Point2[] {
  const out: Point2[] = []

  for (const point of points) {
    const last = out[out.length - 1]

    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > epsilon) {
      out.push(point)
    }
  }

  while (out.length > 2 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= epsilon) {
    out.pop()
  }

  return out
}
