import { type UvRect, panelPointToUv } from '../panel-uv.ts'

/**
 * Where a panel point lands on a ready-made garment (no cloth sim): the
 * inverse of printing. A print goes from a panel point to the model's print
 * UVs (`panelPointToUv`); a trim goes from the same panel point to the
 * triangle whose print UVs hold it, and from there to its place on the
 * surface, with the surface's normal and every other attribute (its own
 * UVs, so a pocket can wear the same print and cloth as what it covers).
 *
 * Pure: arrays in the garment's frame in, numbers out. Each panel's
 * triangles are indexed in a grid over its UV rectangle the first time
 * that panel is asked for, so a garment with trims on its front never
 * indexes its sleeves.
 */

export type SurfacePart = {
  /** Vertex positions in the garment's frame, xyz. */
  positions: ArrayLike<number>
  /** Vertex normals in the garment's frame, xyz. */
  normals: ArrayLike<number>
  /** The print UVs, uv per vertex (−1 where it doesn't print). */
  printUv: ArrayLike<number>
  /** Triangles; null for a non-indexed geometry. */
  index: ArrayLike<number> | null
}

export type SurfaceHit = {
  part: number
  /** The triangle's three vertices. */
  tri: [number, number, number]
  /** Barycentric weights, summing to 1. */
  weights: [number, number, number]
  point: [number, number, number]
  /** Unit, turned away from the body. */
  normal: [number, number, number]
}

export type SurfaceMap = {
  /** The surface under a panel point, or null where the garment doesn't print. */
  locate: (panel: string, x: number, y: number) => SurfaceHit | null
  /**
   * Whether the cloth itself is under a panel point: `locate` without the
   * seam sliver's snap, which reaches up to `SNAP` past a free edge too (a
   * waist's, a neckline's) and so read a trouser waist about 15 mm high.
   */
  covers: (panel: string, x: number, y: number) => boolean
  /** Millimetres across the panel's full width and height, measured on the model; null when it has no cloth. */
  scale: (panel: string) => { mmX: number; mmY: number } | null
  /** The garment's vertical axis, seen from above (x, z). */
  axis: [number, number]
}

const GRID = 48
/** A point in a seam's sliver of unprinted UV snaps to cloth this close (UV units). */
const SNAP = 0.012

type Tri = { part: number; a: number; b: number; c: number }

export function createSurfaceMap({ parts, rects }: { parts: readonly SurfacePart[]; rects: Record<string, UvRect> }): SurfaceMap {
  // The body's axis: "out" points away from it.
  let sx = 0
  let sz = 0
  let count = 0

  for (const part of parts) {
    for (let i = 0; i < part.positions.length; i += 3) {
      sx += part.positions[i]!
      sz += part.positions[i + 2]!
      count += 1
    }
  }

  const axis: [number, number] = [sx / Math.max(1, count), sz / Math.max(1, count)]
  const indexes = new Map<string, { rect: UvRect; cells: Tri[][] }>()
  const scales = new Map<string, { mmX: number; mmY: number } | null>()

  const triCount = (part: SurfacePart) => (part.index ? part.index.length : part.positions.length / 3) / 3
  const vertex = (part: SurfacePart, t: number, k: number) => (part.index ? part.index[t * 3 + k]! : t * 3 + k)

  const panelTriangles = (panel: string) => {
    const known = indexes.get(panel)

    if (known) {
      return known
    }

    const rect = rects[panel]

    if (!rect) {
      return null
    }

    const cells: Tri[][] = Array.from({ length: GRID * GRID }, () => [])
    const du = rect.u1 - rect.u0
    const dv = rect.v1 - rect.v0
    const cellOf = (u: number, v: number) => [
      Math.min(GRID - 1, Math.max(0, Math.floor(((u - rect.u0) / du) * GRID))),
      Math.min(GRID - 1, Math.max(0, Math.floor(((v - rect.v0) / dv) * GRID))),
    ]

    parts.forEach((part, p) => {
      const uv = part.printUv

      for (let t = 0; t < triCount(part); t += 1) {
        const a = vertex(part, t, 0)
        const b = vertex(part, t, 1)
        const c = vertex(part, t, 2)
        const us = [uv[a * 2]!, uv[b * 2]!, uv[c * 2]!]
        const vs = [uv[a * 2 + 1]!, uv[b * 2 + 1]!, uv[c * 2 + 1]!]

        if (us.some((u) => u < 0) || vs.some((v) => v < 0)) {
          continue
        }

        const minU = Math.min(...us)
        const maxU = Math.max(...us)
        const minV = Math.min(...vs)
        const maxV = Math.max(...vs)

        // Only this panel's cloth, with a margin for the snap.
        if (maxU < rect.u0 - SNAP || minU > rect.u1 + SNAP || maxV < rect.v0 - SNAP || minV > rect.v1 + SNAP) {
          continue
        }

        const [i0, j0] = cellOf(minU - SNAP, minV - SNAP)
        const [i1, j1] = cellOf(maxU + SNAP, maxV + SNAP)

        for (let i = i0!; i <= i1!; i += 1) {
          for (let j = j0!; j <= j1!; j += 1) {
            cells[j * GRID + i]!.push({ part: p, a, b, c })
          }
        }
      }
    })

    const built = { rect, cells }
    indexes.set(panel, built)
    return built
  }

  const hitOn = (tri: Tri, weights: [number, number, number]): SurfaceHit => {
    const part = parts[tri.part]!
    const ids: [number, number, number] = [tri.a, tri.b, tri.c]
    const point: [number, number, number] = [0, 0, 0]
    const normal: [number, number, number] = [0, 0, 0]

    for (let k = 0; k < 3; k += 1) {
      for (let d = 0; d < 3; d += 1) {
        point[d] += part.positions[ids[k]! * 3 + d]! * weights[k]!
        normal[d] += part.normals[ids[k]! * 3 + d]! * weights[k]!
      }
    }

    let length = Math.hypot(normal[0], normal[1], normal[2])

    if (length < 1e-9) {
      // A degenerate normal: the triangle's own.
      const [ax, ay, az] = [0, 1, 2].map((d) => part.positions[tri.a * 3 + d]!)
      const e1 = [0, 1, 2].map((d) => part.positions[tri.b * 3 + d]! - [ax, ay, az][d]!)
      const e2 = [0, 1, 2].map((d) => part.positions[tri.c * 3 + d]! - [ax, ay, az][d]!)
      normal[0] = e1[1]! * e2[2]! - e1[2]! * e2[1]!
      normal[1] = e1[2]! * e2[0]! - e1[0]! * e2[2]!
      normal[2] = e1[0]! * e2[1]! - e1[1]! * e2[0]!
      length = Math.hypot(normal[0], normal[1], normal[2]) || 1
    }

    // Out is away from the body's axis; a normal pointing in is turned round.
    const sign = normal[0] * (point[0] - axis[0]) + normal[2] * (point[2] - axis[1]) < 0 ? -1 : 1
    normal[0] = (normal[0] / length) * sign
    normal[1] = (normal[1] / length) * sign
    normal[2] = (normal[2] / length) * sign
    return { part: tri.part, tri: ids, weights, point, normal }
  }

  const locate = (panel: string, x: number, y: number): SurfaceHit | null => find(panel, x, y, true)
  const covers = (panel: string, x: number, y: number) => find(panel, x, y, false) !== null

  function find(panel: string, x: number, y: number, snap: boolean): SurfaceHit | null {
    const index = panelTriangles(panel)

    if (!index) {
      return null
    }

    const { u, v } = panelPointToUv({ panel, x, y, rects })
    const { rect, cells } = index
    const i = Math.min(GRID - 1, Math.max(0, Math.floor(((u - rect.u0) / (rect.u1 - rect.u0)) * GRID)))
    const j = Math.min(GRID - 1, Math.max(0, Math.floor(((v - rect.v0) / (rect.v1 - rect.v0)) * GRID)))
    let best: { tri: Tri; weights: [number, number, number]; out: number } | null = null
    let near: { tri: Tri; weights: [number, number, number]; gap: number } | null = null

    for (const tri of cells[j * GRID + i]!) {
      const uv = parts[tri.part]!.printUv
      const weights = barycentric(u, v, uv[tri.a * 2]!, uv[tri.a * 2 + 1]!, uv[tri.b * 2]!, uv[tri.b * 2 + 1]!, uv[tri.c * 2]!, uv[tri.c * 2 + 1]!)

      if (!weights) {
        continue
      }

      const gap = -Math.min(weights[0], weights[1], weights[2])

      if (gap <= 1e-6) {
        // Inside. A garment with thickness prints its outside and its
        // inside the same: the one further from the body is the outside.
        const positions = parts[tri.part]!.positions
        const px = weights[0] * positions[tri.a * 3]! + weights[1] * positions[tri.b * 3]! + weights[2] * positions[tri.c * 3]!
        const pz = weights[0] * positions[tri.a * 3 + 2]! + weights[1] * positions[tri.b * 3 + 2]! + weights[2] * positions[tri.c * 3 + 2]!
        const out = Math.hypot(px - axis[0], pz - axis[1])

        if (!best || out > best.out) {
          best = { tri, weights, out }
        }
      } else if (!best && (!near || gap < near.gap)) {
        near = { tri, weights, gap }
      }
    }

    if (best) {
      return hitOn(best.tri, best.weights)
    }

    // In a seam's sliver: the nearest cloth, clamped onto its triangle.
    if (snap && near && near.gap < 0.6) {
      const clamped = near.weights.map((w) => Math.max(0, w))
      const sum = clamped[0]! + clamped[1]! + clamped[2]!
      return hitOn(near.tri, [clamped[0]! / sum, clamped[1]! / sum, clamped[2]! / sum])
    }

    return null
  }

  /**
   * Walk the surface across the middle of the panel, in short steps, three
   * rows each way: the path's length is the cloth's width there. Steps of
   * a fortieth of the panel ride over the model's small wrinkles, which a
   * per-triangle measure would count as width.
   */
  const scale = (panel: string) => {
    if (scales.has(panel)) {
      return scales.get(panel)!
    }

    const walk = (along: (t: number, row: number) => [number, number]) => {
      const lengths: number[] = []

      for (const row of [0.35, 0.5, 0.65]) {
        let length = 0
        let previous: [number, number, number] | null = null
        let covered = 0

        for (let step = 0; step <= 20; step += 1) {
          const [x, y] = along(0.25 + (step / 20) * 0.5, row)
          const hit = locate(panel, x, y)

          if (hit && previous) {
            length += Math.hypot(hit.point[0] - previous[0], hit.point[1] - previous[1], hit.point[2] - previous[2])
            covered += 1
          }

          previous = hit ? hit.point : null
        }

        // A row that misses cloth for much of its way says little.
        if (covered >= 16) {
          lengths.push((length / covered) * 20 * 2)
        }
      }

      return lengths.length ? lengths.reduce((sum, value) => sum + value, 0) / lengths.length : null
    }

    const across = walk((t, row) => [t, row])
    const down = walk((t, row) => [row, t])
    const measured = across && down ? { mmX: across * 1000, mmY: down * 1000 } : null
    scales.set(panel, measured)
    return measured
  }

  return { locate, covers, scale, axis }
}

/** Weights of (u, v) in the UV triangle, or null when it is degenerate. */
export function barycentric(u: number, v: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): [number, number, number] | null {
  const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)

  if (Math.abs(det) < 1e-14) {
    return null
  }

  const w0 = ((by - cy) * (u - cx) + (cx - bx) * (v - cy)) / det
  const w1 = ((cy - ay) * (u - cx) + (ax - cx) * (v - cy)) / det
  return [w0, w1, 1 - w0 - w1]
}

/** Any float attribute of a part at a hit (its UVs, say), interpolated. */
export function interpolate({ array, itemSize, hit }: { array: ArrayLike<number>; itemSize: number; hit: SurfaceHit }) {
  const out = new Array<number>(itemSize).fill(0)

  for (let k = 0; k < 3; k += 1) {
    for (let d = 0; d < itemSize; d += 1) {
      out[d]! += array[hit.tri[k]! * itemSize + d]! * hit.weights[k]!
    }
  }

  return out
}

export type SurfaceReach = {
  /** The point on the cloth: the target itself, or the last point on the way to it. */
  point: [number, number, number]
  normal: [number, number, number]
  /**
   * How much further the target is than `point`, along the line from
   * `from`: 1 when it is on the cloth. A caller carries the rest on in its
   * own space (a handle, on screen).
   */
  past: number
}

/**
 * Where a panel point lands on the garment, even past the printable cloth:
 * a resize handle sits on a corner of the selected item, and a large
 * item's corner may run off its panel, past a seam or into the air beside
 * the garment. Located directly where the garment prints there; otherwise
 * the last point on the cloth on the way out from `from` (the item's
 * centre), and how much further the target is. Null only when `from`
 * itself is off the cloth.
 */
export function reachOnSurface({ map, panel, from, to }: { map: SurfaceMap; panel: string; from: { x: number; y: number }; to: { x: number; y: number } }): SurfaceReach | null {
  // A point off the panel would be clamped to its edge (`panelPointToUv`): it isn't there.
  const on = (x: number, y: number) => (x >= 0 && x <= 1 && y >= 0 && y <= 1 ? map.locate(panel, x, y) : null)
  const direct = on(to.x, to.y)

  if (direct) {
    return { point: direct.point, normal: direct.normal, past: 1 }
  }

  let last = on(from.x, from.y)

  if (!last) {
    return null
  }

  let low = 0
  let high = 1

  for (let step = 0; step < 14; step += 1) {
    const middle = (low + high) / 2
    const hit = on(from.x + (to.x - from.x) * middle, from.y + (to.y - from.y) * middle)

    if (hit) {
      low = middle
      last = hit
    } else {
      high = middle
    }
  }

  return { point: last.point, normal: last.normal, past: low > 1e-3 ? 1 / low : Number.POSITIVE_INFINITY }
}
