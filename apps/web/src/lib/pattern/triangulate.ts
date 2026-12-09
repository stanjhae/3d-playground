import Constrainautor from '@kninnug/constrainautor'
import Delaunator from 'delaunator'

/**
 * Meshes a flat pattern piece: its resampled outline plus an even
 * triangular lattice inside it, joined by a constrained Delaunay
 * triangulation (every outline and hole edge is a mesh edge) and trimmed
 * to the outline. Deterministic: same input, same triangles.
 *
 * Drape engine 2 (`DRAPE_ENGINE_VERSION`): engine 1 was an unconstrained
 * O(n²) Bowyer–Watson, which on a concave outline could join two outline
 * points across a notch. Any change to the triangles this returns changes
 * drapes, so it needs a new engine version.
 */
export type Point2 = readonly [number, number]

export type PieceMesh = {
  /** Outline points first (in order), then each hole's ring (in order), then the lattice. */
  points: Point2[]
  /** Points on the outline. */
  boundaryCount: number
  /** Points on each hole's ring, in hole order, after the outline. */
  holeCounts: number[]
  triangles: Uint32Array
}

export function pointInPolygon(p: Point2, polygon: readonly Point2[]) {
  let inside = false

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i]!
    const [xj, yj] = polygon[j]!

    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }

  return inside
}

function distanceToSegment(p: Point2, a: Point2, b: Point2) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const len2 = ux * ux + uy * uy
  let t = len2 > 0 ? ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const dx = p[0] - (a[0] + ux * t)
  const dy = p[1] - (a[1] + uy * t)
  return Math.sqrt(dx * dx + dy * dy)
}

export function distanceToPolygon(p: Point2, polygon: readonly Point2[]) {
  let best = Infinity

  for (let i = 0; i < polygon.length; i += 1) {
    best = Math.min(best, distanceToSegment(p, polygon[i]!, polygon[(i + 1) % polygon.length]!))
  }

  return best
}

/** Twice the signed area of a, b, c: positive when counter-clockwise. */
function cross(a: Point2, b: Point2, c: Point2) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

/** One counter-clockwise triangle, or nothing for a sliver of no area. */
function pushCounterClockwise(out: number[], points: readonly Point2[], a: number, b: number, c: number) {
  const area = cross(points[a]!, points[b]!, points[c]!)

  if (area > 0) {
    out.push(a, b, c)
  } else if (area < 0) {
    out.push(a, c, b)
  }
}

/** Delaunay triangulation (Delaunator); returns counter-clockwise index triples. */
export function delaunay(points: readonly Point2[]): number[] {
  if (points.length < 3) {
    return []
  }

  const { triangles } = Delaunator.from(points as Point2[])
  const out: number[] = []

  for (let t = 0; t < triangles.length; t += 3) {
    pushCounterClockwise(out, points, triangles[t]!, triangles[t + 1]!, triangles[t + 2]!)
  }

  return out
}

const nextHalfedge = (e: number) => (e % 3 === 2 ? e - 2 : e + 1)

/**
 * The triangles inside `rings` (even-odd: an outline and its holes), from
 * a Delaunay triangulation forced to keep every ring edge, so the outline
 * and holes are mesh edges even where the outline is concave.
 *
 * Four frame points well outside the piece go in with it, so no ring edge
 * lies on the convex hull (a straight run of outline points on the hull is
 * where constraining goes wrong: float noise puts them a hair off line).
 * Inside and outside then come from the mesh itself: a flood from the
 * frame that changes sides at each ring edge, so a sliver along a straight
 * edge is judged by where it is, not by a centroid on the line. Should a
 * ring edge still not be kept (an outline that touches itself, which
 * validation refuses), the flood can't be trusted, and each triangle is
 * judged by its centroid.
 */
function constrainedTriangles(points: readonly Point2[], rings: readonly (readonly Point2[])[]): number[] {
  const n = points.length

  if (n < 3) {
    return []
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const [px, py] of points) {
    minX = Math.min(minX, px)
    minY = Math.min(minY, py)
    maxX = Math.max(maxX, px)
    maxY = Math.max(maxY, py)
  }

  const pad = Math.max(maxX - minX, maxY - minY, 1)
  const all: Point2[] = [
    ...points,
    [minX - pad, minY - pad],
    [maxX + pad, minY - pad],
    [maxX + pad, maxY + pad],
    [minX - pad, maxY + pad],
  ]
  const del = Delaunator.from(all)
  const { triangles, halfedges } = del
  const con = new Constrainautor(del)
  const ringEdge = new Set<number>()
  let first = 0
  let kept = true

  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const a = first + i
      const b = first + ((i + 1) % ring.length)
      ringEdge.add(a < b ? a * n + b : b * n + a)

      try {
        con.constrainOne(a, b)
      } catch {
        kept = false
      }
    }

    first += ring.length
  }

  const isRingEdge = (e: number) => {
    const a = triangles[e]!
    const b = triangles[nextHalfedge(e)]!
    return a < n && b < n && ringEdge.has(a < b ? a * n + b : b * n + a)
  }

  const count = triangles.length / 3
  const inside = new Uint8Array(count)

  if (kept) {
    // Depth = ring edges crossed from the frame; odd is cloth.
    const depth = new Int32Array(count).fill(-1)
    let seeds: number[] = []

    for (let e = 0; e < triangles.length; e += 1) {
      if (halfedges[e] === -1) {
        seeds.push(Math.floor(e / 3))
      }
    }

    for (let level = 0; seeds.length > 0; level += 1) {
      const next: number[] = []
      const stack = seeds.filter((t) => depth[t] === -1)
      stack.forEach((t) => (depth[t] = level))

      while (stack.length > 0) {
        const t = stack.pop()!

        for (let k = 0; k < 3; k += 1) {
          const e = t * 3 + k
          const twin = halfedges[e]!

          if (twin === -1) {
            continue
          }

          const other = Math.floor(twin / 3)

          if (depth[other] !== -1) {
            continue
          }

          if (isRingEdge(e)) {
            next.push(other)
          } else {
            depth[other] = level
            stack.push(other)
          }
        }
      }

      seeds = next
    }

    for (let t = 0; t < count; t += 1) {
      inside[t] = depth[t]! % 2 === 1 ? 1 : 0
    }
  } else {
    for (let t = 0; t < count; t += 1) {
      const [a, b, c] = [all[triangles[t * 3]!]!, all[triangles[t * 3 + 1]!]!, all[triangles[t * 3 + 2]!]!]
      inside[t] = pointInRings([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3], rings) ? 1 : 0
    }
  }

  const out: number[] = []

  for (let t = 0; t < count; t += 1) {
    const [a, b, c] = [triangles[t * 3]!, triangles[t * 3 + 1]!, triangles[t * 3 + 2]!]

    if (inside[t] && a < n && b < n && c < n) {
      pushCounterClockwise(out, points, a, b, c)
    }
  }

  return out
}

/** Even-odd inside test over several rings: an outline and its holes. */
export function pointInRings(p: Point2, rings: readonly (readonly Point2[])[]) {
  let inside = false

  for (const ring of rings) {
    if (pointInPolygon(p, ring)) {
      inside = !inside
    }
  }

  return inside
}

/**
 * The piece's mesh from its closed outline (already resampled at about
 * `spacing`, counter-clockwise, no repeated last point) and its holes
 * (resampled the same way, clockwise). Without holes the mesh is exactly
 * what it was before holes existed.
 */
export function triangulatePiece({
  outline,
  holes = [],
  spacing,
}: {
  outline: readonly Point2[]
  holes?: readonly (readonly Point2[])[]
  spacing: number
}): PieceMesh {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const [px, py] of outline) {
    minX = Math.min(minX, px)
    minY = Math.min(minY, py)
    maxX = Math.max(maxX, px)
    maxY = Math.max(maxY, py)
  }

  const lattice: Point2[] = []
  const rowStep = (spacing * Math.sqrt(3)) / 2
  const margin = spacing * 0.55
  let row = 0

  for (let y = minY + rowStep / 2; y < maxY; y += rowStep, row += 1) {
    const offset = row % 2 === 0 ? 0 : spacing / 2

    for (let x = minX + offset; x < maxX; x += spacing) {
      const p: Point2 = [x, y]

      if (
        pointInPolygon(p, outline) &&
        distanceToPolygon(p, outline) >= margin &&
        holes.every((hole) => !pointInPolygon(p, hole) && distanceToPolygon(p, hole) >= margin)
      ) {
        lattice.push(p)
      }
    }
  }

  const rings = [outline, ...holes]
  const points = [...outline, ...holes.flat(), ...lattice]
  const triangles = constrainedTriangles(points, rings)

  return { points, boundaryCount: outline.length, holeCounts: holes.map((hole) => hole.length), triangles: Uint32Array.from(triangles) }
}
