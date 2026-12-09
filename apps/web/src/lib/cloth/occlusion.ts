/**
 * Baked ambient occlusion for a draped cloth, per vertex (Phase D, fold
 * readability): how much of the sky above each vertex its own cloth hides,
 * so the inside of a fold reads darker without any work per frame. Plain
 * TypeScript with no three.js, so the cloth worker can run it once the drape
 * settles, and so it gives the same answer for the same mesh anywhere: a
 * stored drape (the source of truth, `docs/decisions.md`, 16 Nov rule 2) is
 * baked again on load rather than storing the result, which leaves the
 * stored mesh and its hash rules as they are.
 *
 * Each vertex casts `SAMPLES` rays over the hemisphere about its normal,
 * cosine-weighted, out to `RADIUS`; a hit closer in hides more. Candidate
 * triangles come from a uniform grid of `RADIUS` cells, culled to those in
 * reach and in front of the vertex before any ray is cast.
 */

/** How far a fold can shade from, metres: about a fold's depth. */
export const OCCLUSION_RADIUS = 0.06
/** Rays per vertex. Fixed, so a bake is repeatable. */
export const OCCLUSION_SAMPLES = 24
/** How dark a fully closed vertex goes: 1 − this. */
export const OCCLUSION_STRENGTH = 0.85

/** Fixed directions over the unit hemisphere about +z, cosine-weighted (a Fibonacci spiral). */
const HEMISPHERE: readonly [number, number, number][] = Array.from({ length: OCCLUSION_SAMPLES }, (_, i) => {
  const golden = Math.PI * (3 - Math.sqrt(5))
  const r = Math.sqrt((i + 0.5) / OCCLUSION_SAMPLES)
  const phi = i * golden
  return [r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(Math.max(0, 1 - r * r))]
})

/** Möller–Trumbore: the distance along the ray to the triangle, or Infinity. */
function rayTriangle(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  p: ArrayLike<number>,
  a: number,
  b: number,
  c: number,
) {
  const e1x = p[b]! - p[a]!
  const e1y = p[b + 1]! - p[a + 1]!
  const e1z = p[b + 2]! - p[a + 2]!
  const e2x = p[c]! - p[a]!
  const e2y = p[c + 1]! - p[a + 1]!
  const e2z = p[c + 2]! - p[a + 2]!
  const hx = dy * e2z - dz * e2y
  const hy = dz * e2x - dx * e2z
  const hz = dx * e2y - dy * e2x
  const det = e1x * hx + e1y * hy + e1z * hz

  if (Math.abs(det) < 1e-14) {
    return Infinity
  }

  const inv = 1 / det
  const sx = ox - p[a]!
  const sy = oy - p[a + 1]!
  const sz = oz - p[a + 2]!
  const u = (sx * hx + sy * hy + sz * hz) * inv

  if (u < 0 || u > 1) {
    return Infinity
  }

  const qx = sy * e1z - sz * e1y
  const qy = sz * e1x - sx * e1z
  const qz = sx * e1y - sy * e1x
  const v = (dx * qx + dy * qy + dz * qz) * inv

  if (v < 0 || u + v > 1) {
    return Infinity
  }

  const t = (e2x * qx + e2y * qy + e2z * qz) * inv
  return t > 0 ? t : Infinity
}

/**
 * Per vertex, how open it is: 255 for nothing overhead, down to
 * 255 × (1 − `OCCLUSION_STRENGTH`) for a vertex closed in on every side.
 * Positions in metres; normals unit length, pointing out of the cloth.
 */
export function bakeOcclusion({
  positions,
  normals,
  indices,
  radius = OCCLUSION_RADIUS,
}: {
  positions: ArrayLike<number>
  normals: ArrayLike<number>
  indices: ArrayLike<number>
  radius?: number
}): Uint8Array {
  const vertexCount = positions.length / 3
  const triangleCount = indices.length / 3
  const out = new Uint8Array(vertexCount)
  const cell = radius
  // Cells keyed by number: ±512 cells on each axis (±30 m at 6 cm) is plenty.
  const key = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512)
  const grid = new Map<number, number[]>()

  // Each triangle into every cell its bounding box touches.
  for (let t = 0; t < triangleCount; t += 1) {
    const a = indices[t * 3]! * 3
    const b = indices[t * 3 + 1]! * 3
    const c = indices[t * 3 + 2]! * 3
    const lo = (axis: number) => Math.floor(Math.min(positions[a + axis]!, positions[b + axis]!, positions[c + axis]!) / cell)
    const hi = (axis: number) => Math.floor(Math.max(positions[a + axis]!, positions[b + axis]!, positions[c + axis]!) / cell)

    for (let x = lo(0); x <= hi(0); x += 1) {
      for (let y = lo(1); y <= hi(1); y += 1) {
        for (let z = lo(2); z <= hi(2); z += 1) {
          const at = key(x, y, z)
          const list = grid.get(at)
          if (list) list.push(t)
          else grid.set(at, [t])
        }
      }
    }
  }

  const candidates: number[] = []
  const seen = new Uint32Array(triangleCount)
  let stamp = 0

  for (let v = 0; v < vertexCount; v += 1) {
    const px = positions[v * 3]!
    const py = positions[v * 3 + 1]!
    const pz = positions[v * 3 + 2]!
    let nx = normals[v * 3]!
    let ny = normals[v * 3 + 1]!
    let nz = normals[v * 3 + 2]!
    const length = Math.hypot(nx, ny, nz)

    if (!(length > 0)) {
      out[v] = 255
      continue
    }

    nx /= length
    ny /= length
    nz /= length
    stamp += 1
    candidates.length = 0
    const cx = Math.floor(px / cell)
    const cy = Math.floor(py / cell)
    const cz = Math.floor(pz / cell)

    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (let z = cz - 1; z <= cz + 1; z += 1) {
          for (const t of grid.get(key(x, y, z)) ?? []) {
            if (seen[t] === stamp) continue
            seen[t] = stamp
            const a = indices[t * 3]!
            const b = indices[t * 3 + 1]!
            const c = indices[t * 3 + 2]!

            // Its own triangles can't shade it.
            if (a === v || b === v || c === v) continue

            // Wholly behind the vertex, or wholly out of reach: no ray gets there.
            let ahead = false
            let near = false

            for (let k = 0; k < 3; k += 1) {
              const w = (k === 0 ? a : k === 1 ? b : c) * 3
              const ox = positions[w]! - px
              const oy = positions[w + 1]! - py
              const oz = positions[w + 2]! - pz
              ahead ||= ox * nx + oy * ny + oz * nz > 1e-5
              near ||= ox * ox + oy * oy + oz * oz < radius * radius
            }

            if (ahead && near) candidates.push(t)
          }
        }
      }
    }

    if (candidates.length === 0) {
      out[v] = 255
      continue
    }

    // A tangent frame about the normal.
    const [tx, ty, tz] = Math.abs(nx) < 0.9 ? [0, -nz, ny] : [nz, 0, -nx]
    const tl = Math.hypot(tx, ty, tz)
    const ux = tx / tl
    const uy = ty / tl
    const uz = tz / tl
    const wx = ny * uz - nz * uy
    const wy = nz * ux - nx * uz
    const wz = nx * uy - ny * ux
    // Off the surface a little, so the ray doesn't start on a neighbour.
    const ox = px + nx * 1e-4
    const oy = py + ny * 1e-4
    const oz = pz + nz * 1e-4
    let hidden = 0

    for (const [hx, hy, hz] of HEMISPHERE) {
      const dx = ux * hx + wx * hy + nx * hz
      const dy = uy * hx + wy * hy + ny * hz
      const dz = uz * hx + wz * hy + nz * hz
      let nearest = radius

      for (const t of candidates) {
        const hit = rayTriangle(ox, oy, oz, dx, dy, dz, positions, indices[t * 3]! * 3, indices[t * 3 + 1]! * 3, indices[t * 3 + 2]! * 3)
        if (hit < nearest) nearest = hit
      }

      // Closer in hides more; nothing within reach hides nothing.
      hidden += 1 - nearest / radius
    }

    const open = 1 - OCCLUSION_STRENGTH * (hidden / HEMISPHERE.length)
    out[v] = Math.round(open * 255)
  }

  return out
}
