import { type SketchPoint, flattenPath } from '../sketch/path.ts'
import type { Pt } from './rectify.ts'

/**
 * A traced outline as a few editable sketch points.
 *
 * Schneider's algorithm (Graphics Gems, 1990) fits cubic Béziers to each
 * run between corners, splitting where the fit is worst until every point
 * is within tolerance. A sketch point stores no handles (its curve is
 * Catmull-Rom through its neighbours, `path.ts`), so the fit's joints
 * become the points: corners stay corners, joints inside a run are smooth.
 * Then, where the sketch's own curve strays from the trace, the farthest
 * traced point is added, until it's within tolerance or the point budget
 * is spent. Pure and deterministic.
 */

export type Bezier = [Pt, Pt, Pt, Pt]

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
const scale = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s]
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
const length = (a: Pt) => Math.hypot(a[0], a[1])
const unit = (a: Pt): Pt => {
  const l = length(a)
  return l > 0 ? [a[0] / l, a[1] / l] : [0, 0]
}

export function bezierAt([p0, p1, p2, p3]: Bezier, t: number): Pt {
  const u = 1 - t
  const b0 = u * u * u
  const b1 = 3 * u * u * t
  const b2 = 3 * u * t * t
  const b3 = t * t * t
  return [b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0], b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1]]
}

function derivative([p0, p1, p2, p3]: Bezier, t: number): Pt {
  const u = 1 - t
  return add(add(scale(sub(p1, p0), 3 * u * u), scale(sub(p2, p1), 6 * u * t)), scale(sub(p3, p2), 3 * t * t))
}

function second([p0, p1, p2, p3]: Bezier, t: number): Pt {
  return add(scale(add(sub(p2, scale(p1, 2)), p0), 6 * (1 - t)), scale(add(sub(p3, scale(p2, 2)), p1), 6 * t))
}

function chordParameters(points: readonly Pt[]): number[] {
  const u = [0]

  for (let i = 1; i < points.length; i += 1) {
    u.push(u[i - 1]! + length(sub(points[i]!, points[i - 1]!)))
  }

  const total = u[u.length - 1]! || 1
  return u.map((value) => value / total)
}

/** The least-squares Bézier through `points` with the given end tangents (Schneider's generateBezier). */
function generate(points: readonly Pt[], u: readonly number[], tangent1: Pt, tangent2: Pt): Bezier {
  const first = points[0]!
  const last = points[points.length - 1]!
  let c00 = 0
  let c01 = 0
  let c11 = 0
  let x0 = 0
  let x1 = 0

  points.forEach((point, i) => {
    const t = u[i]!
    const s = 1 - t
    const a1 = scale(tangent1, 3 * s * s * t)
    const a2 = scale(tangent2, 3 * s * t * t)
    c00 += dot(a1, a1)
    c01 += dot(a1, a2)
    c11 += dot(a2, a2)
    const rest = sub(point, add(scale(first, s * s * s + 3 * s * s * t), scale(last, 3 * s * t * t + t * t * t)))
    x0 += dot(a1, rest)
    x1 += dot(a2, rest)
  })

  const det = c00 * c11 - c01 * c01
  const chord = length(sub(last, first))
  let alpha1 = det !== 0 ? (x0 * c11 - x1 * c01) / det : 0
  let alpha2 = det !== 0 ? (c00 * x1 - c01 * x0) / det : 0

  // Degenerate or wild: fall back to a third of the chord (Wu–Barsky).
  if (det === 0 || alpha1 < chord * 1e-6 || alpha2 < chord * 1e-6) {
    alpha1 = alpha2 = chord / 3
  }

  return [first, add(first, scale(tangent1, alpha1)), add(last, scale(tangent2, alpha2)), last]
}

/** One Newton–Raphson step towards each point's nearest parameter. */
function reparameterise(curve: Bezier, points: readonly Pt[], u: readonly number[]): number[] {
  return points.map((point, i) => {
    const t = u[i]!
    const d = sub(bezierAt(curve, t), point)
    const d1 = derivative(curve, t)
    const d2 = second(curve, t)
    const numerator = dot(d, d1)
    const denominator = dot(d1, d1) + dot(d, d2)
    const next = denominator !== 0 ? t - numerator / denominator : t
    return Math.min(1, Math.max(0, next))
  })
}

function worstPoint(curve: Bezier, points: readonly Pt[], u: readonly number[]): { index: number; distance: number } {
  let index = Math.floor(points.length / 2)
  let distance = 0

  for (let i = 1; i < points.length - 1; i += 1) {
    const d = length(sub(bezierAt(curve, u[i]!), points[i]!))

    if (d > distance) {
      distance = d
      index = i
    }
  }

  return { index, distance }
}

/** Schneider's fitCubic on an open run, with its end tangents given (unit vectors along the curve). */
export function fitRun(points: readonly Pt[], tangent1: Pt, tangent2: Pt, tolerance: number): Bezier[] {
  if (points.length === 2) {
    const chord = length(sub(points[1]!, points[0]!)) / 3
    return [[points[0]!, add(points[0]!, scale(tangent1, chord)), add(points[1]!, scale(tangent2, chord)), points[1]!]]
  }

  let u = chordParameters(points)
  let curve = generate(points, u, tangent1, tangent2)
  let worst = worstPoint(curve, points, u)

  if (worst.distance <= tolerance) {
    return [curve]
  }

  if (worst.distance <= tolerance * 4) {
    for (let iteration = 0; iteration < 6; iteration += 1) {
      u = reparameterise(curve, points, u)
      curve = generate(points, u, tangent1, tangent2)
      worst = worstPoint(curve, points, u)

      if (worst.distance <= tolerance) {
        return [curve]
      }
    }
  }

  // Split at the worst point, with the tangent through it.
  const split = Math.min(points.length - 2, Math.max(1, worst.index))
  const centre = unit(sub(points[split - 1]!, points[split + 1]!))
  return [...fitRun(points.slice(0, split + 1), tangent1, centre, tolerance), ...fitRun(points.slice(split), scale(centre, -1), tangent2, tolerance)]
}

/** Cumulative arc length round a closed polyline, from point 0. */
function arcLengths(points: readonly Pt[]) {
  const out = [0]

  for (let i = 1; i <= points.length; i += 1) {
    out.push(out[i - 1]! + length(sub(points[i % points.length]!, points[i - 1]!)))
  }

  return out
}

/** The point `distance` along the closed polyline from point `index` (negative: back), by arc length. */
function pointAlong(points: readonly Pt[], arcs: readonly number[], index: number, distance: number): Pt {
  const total = arcs[arcs.length - 1]!
  let target = (((arcs[index]! + distance) % total) + total) % total
  let k = 0

  while (k < points.length - 1 && arcs[k + 1]! < target) {
    k += 1
  }

  target -= arcs[k]!
  const a = points[k]!
  const b = points[(k + 1) % points.length]!
  const span = length(sub(b, a)) || 1
  return add(a, scale(sub(b, a), target / span))
}

/**
 * Where a closed outline has corners: points whose turn, measured over
 * `reach` mm either side so a wobble doesn't count, is sharper than
 * `degrees` and the sharpest nearby.
 */
export function findCorners(points: readonly Pt[], { reach, degrees }: { reach: number; degrees: number }): number[] {
  const arcs = arcLengths(points)
  const turns = points.map((point, index) => {
    const before = unit(sub(point, pointAlong(points, arcs, index, -reach)))
    const after = unit(sub(pointAlong(points, arcs, index, reach), point))
    return (Math.acos(Math.max(-1, Math.min(1, dot(before, after)))) * 180) / Math.PI
  })
  const corners: number[] = []
  const n = points.length
  const total = arcs[n]!
  const gap = (a: number, b: number) => (arcs[b]! - arcs[a]! + total) % total

  turns.forEach((turn, index) => {
    if (turn < degrees) {
      return
    }

    // The sharpest within reach either side (the first, on a tie).
    for (let k = 1; k < n; k += 1) {
      const ahead = (index + k) % n
      const behind = (index - k + n) % n

      if (Math.min(gap(index, ahead), gap(behind, index)) > reach) {
        break
      }

      for (const other of [ahead, behind]) {
        if (Math.min(gap(index, other), gap(other, index)) > reach) {
          continue
        }

        if (turns[other]! > turn || (turns[other] === turn && other < index)) {
          return
        }
      }
    }

    corners.push(index)
  })

  return corners
}

/** Schneider on a closed outline: runs between corners (or two far points when it has none), each fitted alone. */
export function fitClosed(points: readonly Pt[], { tolerance, corners }: { tolerance: number; corners: readonly number[] }): { curves: Bezier[]; starts: number[] } {
  const n = points.length
  const cuts = [...corners]

  if (cuts.length === 0) {
    let far = 0

    points.forEach((point, index) => {
      if (length(sub(point, points[0]!)) > length(sub(points[far]!, points[0]!))) {
        far = index
      }
    })

    cuts.push(0, far)
  } else if (cuts.length === 1) {
    cuts.push((cuts[0]! + Math.floor(n / 2)) % n)
  }

  cuts.sort((a, b) => a - b)
  const isCorner = new Set(corners)
  const tangentAt = (index: number, forward: boolean): Pt => {
    const prev = points[(index - 1 + n) % n]!
    const next = points[(index + 1) % n]!
    const here = points[index]!

    if (isCorner.has(index)) {
      return forward ? unit(sub(next, here)) : unit(sub(prev, here))
    }

    const through = unit(sub(next, prev))
    return forward ? through : scale(through, -1)
  }

  const curves: Bezier[] = []
  const starts: number[] = []

  cuts.forEach((from, k) => {
    const to = cuts[(k + 1) % cuts.length]!
    const run: Pt[] = []
    const indices: number[] = []

    for (let i = from; ; i = (i + 1) % n) {
      run.push(points[i]!)
      indices.push(i)

      if (i === to && run.length > 1) {
        break
      }
    }

    const fitted = fitRun(run, tangentAt(from, true), tangentAt(to, false), tolerance)
    // Each curve's start, as an index into `points`: the joints are points of the run.
    let cursor = 0

    for (const curve of fitted) {
      while (cursor < run.length - 1 && (run[cursor]![0] !== curve[0][0] || run[cursor]![1] !== curve[0][1])) {
        cursor += 1
      }

      starts.push(indices[cursor]!)
      curves.push(curve)
    }
  })

  return { curves, starts }
}

function distanceToPolyline(point: Pt, line: readonly Pt[]) {
  let best = Infinity

  for (let i = 0; i < line.length; i += 1) {
    const a = line[i]!
    const b = line[(i + 1) % line.length]!
    const ab = sub(b, a)
    const len2 = dot(ab, ab)
    const t = len2 > 0 ? Math.max(0, Math.min(1, dot(sub(point, a), ab) / len2)) : 0
    best = Math.min(best, length(sub(point, add(a, scale(ab, t)))))
  }

  return best
}

/** How far the sketch points' curve strays from the trace at worst, and where (an index into `points`), per sketch edge. */
function strays(points: readonly Pt[], chosen: readonly number[], smooth: ReadonlySet<number>): { edge: number; index: number; distance: number }[] {
  const sketch: SketchPoint[] = chosen.map((index) => ({ x: points[index]![0], y: points[index]![1], smooth: smooth.has(index) }))
  const flat = flattenPath({ points: sketch, closed: true, steps: 12 })
  const n = points.length

  return chosen.map((from, edge) => {
    const to = chosen[(edge + 1) % chosen.length]!
    const start = flat.anchors[edge]!
    const end = edge + 1 < chosen.length ? flat.anchors[edge + 1]! : flat.points.length
    const piece = flat.points.slice(start, end + 1)

    if (edge + 1 === chosen.length) {
      piece.push(flat.points[0]!)
    }

    let worst = { index: from, distance: 0 }

    for (let i = (from + 1) % n; i !== to; i = (i + 1) % n) {
      const distance = distanceToPolyline(points[i]!, piece.length > 1 ? piece : [piece[0]!, piece[0]!])

      if (distance > worst.distance) {
        worst = { index: i, distance }
      }
    }

    return { edge, ...worst }
  })
}

/** A closed polyline with points added so none is more than `spacing` from the next; the originals kept. */
export function resample(points: readonly Pt[], spacing: number): Pt[] {
  return points.flatMap((point, index) => {
    const next = points[(index + 1) % points.length]!
    const steps = Math.max(1, Math.ceil(length(sub(next, point)) / spacing))
    return Array.from({ length: steps }, (_, k): Pt => (k === 0 ? point : add(point, scale(sub(next, point), k / steps))))
  })
}

export type FitOptions = {
  /** How far the sketch may stray from the trace, mm. */
  tolerance?: number
  /** Most sketch points. */
  maxPoints?: number
  /** Corners: turns sharper than this, degrees, measured over `cornerReach` mm. */
  cornerDegrees?: number
  cornerReach?: number
}

/**
 * A closed traced outline (mm) as sketch points: corners, then the fit's
 * joints, then the trace's farthest points until the sketch's curve is
 * within `tolerance` or `maxPoints` are used. Coordinates stay as given
 * (not rounded); the caller places and rounds them.
 */
export function outlineToSketchPoints(
  traced: readonly Pt[],
  { tolerance = 0.6, maxPoints = 60, cornerDegrees = 35, cornerReach = 4 }: FitOptions = {},
): { points: SketchPoint[]; error: number } {
  // Every millimetre or so, so the curve can't stray between two far-apart points unseen.
  const outline = resample(traced, 1)
  const n = outline.length

  if (n < 3) {
    return { points: outline.map(([x, y]) => ({ x, y })), error: 0 }
  }

  const corners = findCorners(outline, { reach: cornerReach, degrees: cornerDegrees })
  let fitTolerance = tolerance

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { starts } = fitClosed(outline, { tolerance: fitTolerance, corners })
    const chosen = [...new Set(starts)].sort((a, b) => a - b)

    if (chosen.length > maxPoints) {
      fitTolerance *= 1.4
      continue
    }

    const smooth = new Set(chosen.filter((index) => !corners.includes(index)))

    // Where Catmull-Rom strays from the trace, add the traced point it misses most.
    for (;;) {
      const all = strays(outline, chosen, smooth)
      const top = all.reduce((a, b) => (b.distance > a.distance ? b : a))

      if (top.distance <= tolerance || chosen.length >= maxPoints) {
        return {
          points: chosen.map((index) => ({ x: outline[index]![0], y: outline[index]![1], ...(smooth.has(index) ? { smooth: true } : {}) })),
          error: top.distance,
        }
      }

      chosen.splice(top.edge + 1, 0, top.index)
      smooth.add(top.index)
    }
  }

  return { points: corners.map((index) => ({ x: outline[index]![0], y: outline[index]![1] })), error: Infinity }
}
