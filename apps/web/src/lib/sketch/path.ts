/**
 * Sketch paths: a list of points joined by curves. A smooth point's
 * curve passes through it without a corner (Catmull-Rom tangents, so the
 * person only places points and the curve follows); a corner meets its
 * neighbours at an angle. Millimetres throughout.
 */
export type SketchPoint = { x: number; y: number; smooth?: boolean }

export type Pt = [number, number]

/** Handles may reach at most this share of their edge, so a curve can't loop past its neighbour. */
const HANDLE_REACH = 0.45

function clampTo([x, y]: Pt, max: number): Pt {
  const length = Math.hypot(x, y)
  return length > max && length > 0 ? [(x * max) / length, (y * max) / length] : [x, y]
}

/**
 * Each point's incoming and outgoing handle, as offsets: zero for corners
 * and an open path's ends, the Catmull-Rom tangent for smooth points.
 */
export function pathHandles({ points, closed }: { points: readonly SketchPoint[]; closed: boolean }): { hi: Pt; ho: Pt }[] {
  const n = points.length

  return points.map((point, index) => {
    const end = !closed && (index === 0 || index === n - 1)

    if (!point.smooth || end || n < 3) {
      return { hi: [0, 0], ho: [0, 0] }
    }

    const prev = points[(index - 1 + n) % n]!
    const next = points[(index + 1) % n]!
    const tangent: Pt = [(next.x - prev.x) / 6, (next.y - prev.y) / 6]
    const ho = clampTo(tangent, Math.hypot(next.x - point.x, next.y - point.y) * HANDLE_REACH)
    const hi = clampTo([-tangent[0], -tangent[1]], Math.hypot(prev.x - point.x, prev.y - point.y) * HANDLE_REACH)
    return { hi, ho }
  })
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t
  const b0 = u * u * u
  const b1 = 3 * u * u * t
  const b2 = 3 * u * t * t
  const b3 = t * t * t
  return [b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0], b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1]]
}

/** The path as a polyline, each curved edge in `steps` pieces; `anchors[i]` is point i's index in it. */
export function flattenPath({ points, closed, steps = 10 }: { points: readonly SketchPoint[]; closed: boolean; steps?: number }): {
  points: Pt[]
  anchors: number[]
} {
  const handles = pathHandles({ points, closed })
  const out: Pt[] = []
  const anchors: number[] = []
  const edges = closed ? points.length : points.length - 1

  points.forEach((point, index) => {
    anchors.push(out.length)
    out.push([point.x, point.y])

    if (index >= edges) {
      return
    }

    const next = points[(index + 1) % points.length]!
    const ho = handles[index]!.ho
    const hi = handles[(index + 1) % points.length]!.hi
    const curved = ho[0] !== 0 || ho[1] !== 0 || hi[0] !== 0 || hi[1] !== 0

    if (!curved) {
      return
    }

    const p0: Pt = [point.x, point.y]
    const p3: Pt = [next.x, next.y]

    for (let k = 1; k < steps; k += 1) {
      out.push(cubic(p0, [p0[0] + ho[0], p0[1] + ho[1]], [p3[0] + hi[0], p3[1] + hi[1]], p3, k / steps))
    }
  })

  return { points: out, anchors }
}

/** The path as SVG path data, in its own coordinates (the caller flips y). */
export function pathData({ points, closed, map }: { points: readonly SketchPoint[]; closed: boolean; map: (x: number, y: number) => Pt }): string {
  if (points.length === 0) {
    return ''
  }

  const handles = pathHandles({ points, closed })
  const at = (x: number, y: number) => map(x, y).map((value) => Math.round(value * 100) / 100).join(' ')
  let d = `M ${at(points[0]!.x, points[0]!.y)}`
  const edges = closed ? points.length : points.length - 1

  for (let index = 0; index < edges; index += 1) {
    const point = points[index]!
    const next = points[(index + 1) % points.length]!
    const ho = handles[index]!.ho
    const hi = handles[(index + 1) % points.length]!.hi
    d += ` C ${at(point.x + ho[0], point.y + ho[1])}, ${at(next.x + hi[0], next.y + hi[1])}, ${at(next.x, next.y)}`
  }

  return closed ? `${d} Z` : d
}

export function polylineLength(points: readonly Pt[]) {
  let total = 0

  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1])
  }

  return total
}

/** Signed area, positive when counter-clockwise. */
export function signedArea(points: readonly Pt[]) {
  let area = 0

  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[(i + 1) % points.length]!
    area += x0 * y1 - x1 * y0
  }

  return area / 2
}

function segmentHit(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b[0] - a[0]
  const ry = b[1] - a[1]
  const sx = d[0] - c[0]
  const sy = d[1] - c[1]
  const denominator = rx * sy - ry * sx

  if (denominator === 0) {
    return null
  }

  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / denominator
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / denominator
  // Strictly inside both: touching ends isn't a crossing.
  return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9 ? [a[0] + rx * t, a[1] + ry * t] : null
}

/** A place a polyline crosses itself: segment `i` (from point i) meets the later segment `j`. */
export type Crossing = { at: Pt; i: number; j: number }

/** Every place a polyline crosses itself, in order along it. */
export function allCrossings(points: readonly Pt[], { closed = true }: { closed?: boolean } = {}): Crossing[] {
  const n = points.length
  const edges = closed ? n : n - 1
  const out: Crossing[] = []

  for (let i = 0; i < edges; i += 1) {
    for (let j = i + 2; j < edges; j += 1) {
      if (closed && i === 0 && j === n - 1) {
        continue
      }

      const hit = segmentHit(points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!)

      if (hit) {
        out.push({ at: hit, i, j })
      }
    }
  }

  return out
}

/** Where a closed polyline first crosses itself, or null when it doesn't. */
export function firstCrossing(points: readonly Pt[]): Pt | null {
  const n = points.length

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) {
        continue
      }

      const hit = segmentHit(points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!)

      if (hit) {
        return hit
      }
    }
  }

  return null
}

function distanceToSegment(p: Pt, a: Pt, b: Pt) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const len2 = ux * ux + uy * uy
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2)) : 0
  return Math.hypot(p[0] - a[0] - ux * t, p[1] - a[1] - uy * t)
}

/** Ramer–Douglas–Peucker on an open polyline: the indices kept, ends included. */
function simplifyIndices(points: readonly Pt[], epsilon: number): number[] {
  const keep = new Set([0, points.length - 1])
  const stack: [number, number][] = [[0, points.length - 1]]

  while (stack.length > 0) {
    const [first, last] = stack.pop()!
    let worst = -1
    let worstDistance = epsilon

    for (let i = first + 1; i < last; i += 1) {
      const distance = distanceToSegment(points[i]!, points[first]!, points[last]!)

      if (distance > worstDistance) {
        worst = i
        worstDistance = distance
      }
    }

    if (worst >= 0) {
      keep.add(worst)
      stack.push([first, worst], [worst, last])
    }
  }

  return [...keep].sort((a, b) => a - b)
}

/** Turning angle at `b` going a → b → c, degrees: positive to the left (counter-clockwise). */
export function turnDegrees(a: Pt, b: Pt, c: Pt) {
  const ax = b[0] - a[0]
  const ay = b[1] - a[1]
  const bx = c[0] - b[0]
  const by = c[1] - b[1]
  return (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI
}

/** A turn sharper than this in a freehand stroke stays a corner. */
const CORNER_DEGREES = 50

/**
 * A freehand stroke as a few editable points: simplified to within
 * `tolerance` mm (looser until at most `maxPoints` remain), sharp turns
 * kept as corners and the rest smooth. A closed stroke drops its repeated
 * end.
 */
export function strokeToPoints({
  samples,
  closed,
  tolerance = 7,
  maxPoints = 28,
}: {
  samples: readonly Pt[]
  closed: boolean
  tolerance?: number
  maxPoints?: number
}): SketchPoint[] {
  const clean: Pt[] = []

  for (const sample of samples) {
    const last = clean[clean.length - 1]

    if (Number.isFinite(sample[0]) && Number.isFinite(sample[1]) && (!last || Math.hypot(sample[0] - last[0], sample[1] - last[1]) >= 2)) {
      clean.push([sample[0], sample[1]])
    }
  }

  if (closed && clean.length > 2) {
    const [first, last] = [clean[0]!, clean[clean.length - 1]!]

    if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 2) {
      clean.push([first[0], first[1]])
    }
  }

  if (clean.length < 2) {
    return clean.map(([x, y]) => ({ x: Math.round(x), y: Math.round(y) }))
  }

  let epsilon = tolerance
  let kept = simplifyIndices(clean, epsilon)
  const limit = closed ? maxPoints + 1 : maxPoints

  while (kept.length > limit) {
    epsilon *= 1.4
    kept = simplifyIndices(clean, epsilon)
  }

  let chosen = kept.map((index) => clean[index]!)

  if (closed) {
    // The repeated end goes; the loop closes on its own.
    chosen = chosen.slice(0, -1)
  }

  const n = chosen.length
  return chosen.map(([x, y], index) => {
    const end = !closed && (index === 0 || index === n - 1)
    const turn = end || n < 3 ? 180 : Math.abs(turnDegrees(chosen[(index - 1 + n) % n]!, chosen[index]!, chosen[(index + 1) % n]!))
    return turn > CORNER_DEGREES ? { x: Math.round(x), y: Math.round(y) } : { x: Math.round(x), y: Math.round(y), smooth: true }
  })
}
