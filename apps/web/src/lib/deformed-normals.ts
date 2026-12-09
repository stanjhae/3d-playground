import { BufferAttribute, type BufferGeometry } from 'three'

/**
 * Normals that follow a deformed copy of a mesh.
 *
 * The shape sliders and the try-on fit move a model's vertices but keep its
 * authored normals, so the cloth's shading stays where it was before the
 * move (a wider body still lit like the narrow one). Recomputing normals
 * from scratch would lose the model's own smoothing and split its UV seams
 * into hard lines, because a seam's vertices are separate copies.
 *
 * So each authored normal is turned by the same rotation as the surface
 * around it: the area-weighted face normal at that point, before and after,
 * summed over every copy of the vertex (welded by position). Where the
 * surface didn't turn, the normal is left exactly as authored.
 */

/** Copies of each vertex: `group[i]` is the weld group of vertex i. */
type Weld = { group: Int32Array; groups: number }

const welds = new WeakMap<BufferGeometry, Weld>()
const restNormals = new WeakMap<BufferGeometry, Float32Array>()

/** Grid for welding: positions within about a micrometre (in model units of metres) are one point. */
const WELD_SCALE = 1e6

function weldOf(geometry: BufferGeometry): Weld {
  const cached = welds.get(geometry)

  if (cached) {
    return cached
  }

  const position = geometry.getAttribute('position')
  const count = position.count
  const group = new Int32Array(count)
  // Buckets by an integer hash of the quantised position; a bucket keeps its
  // group ids, and each group its first vertex, to check equality exactly.
  const buckets = new Map<number, number[]>()
  const keys = new Int32Array(count * 3)
  let groups = 0
  const firstOf: number[] = []

  for (let at = 0; at < count; at += 1) {
    const ix = Math.round(position.getX(at) * WELD_SCALE)
    const iy = Math.round(position.getY(at) * WELD_SCALE)
    const iz = Math.round(position.getZ(at) * WELD_SCALE)
    keys[at * 3] = ix
    keys[at * 3 + 1] = iy
    keys[at * 3 + 2] = iz
    const hash = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) | 0
    let bucket = buckets.get(hash)

    if (!bucket) {
      bucket = []
      buckets.set(hash, bucket)
    }

    let found = -1

    for (const candidate of bucket) {
      const first = firstOf[candidate]!

      if (keys[first * 3] === ix && keys[first * 3 + 1] === iy && keys[first * 3 + 2] === iz) {
        found = candidate
        break
      }
    }

    if (found < 0) {
      found = groups
      groups += 1
      firstOf.push(at)
      bucket.push(found)
    }

    group[at] = found
  }

  const weld = { group, groups }
  welds.set(geometry, weld)
  return weld
}

/** Area-weighted face normals summed per weld group, unnormalised. */
function groupNormals({
  positions,
  index,
  weld,
}: {
  positions: ArrayLike<number>
  index: ArrayLike<number> | null
  weld: Weld
}) {
  const sums = new Float32Array(weld.groups * 3)
  const triangles = index ? index.length / 3 : positions.length / 9

  for (let face = 0; face < triangles; face += 1) {
    const a = index ? index[face * 3]! : face * 3
    const b = index ? index[face * 3 + 1]! : face * 3 + 1
    const c = index ? index[face * 3 + 2]! : face * 3 + 2
    const abx = positions[b * 3]! - positions[a * 3]!
    const aby = positions[b * 3 + 1]! - positions[a * 3 + 1]!
    const abz = positions[b * 3 + 2]! - positions[a * 3 + 2]!
    const acx = positions[c * 3]! - positions[a * 3]!
    const acy = positions[c * 3 + 1]! - positions[a * 3 + 1]!
    const acz = positions[c * 3 + 2]! - positions[a * 3 + 2]!
    // Cross product: twice the face's area along its normal.
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx

    for (const vertex of [a, b, c]) {
      const g = weld.group[vertex]! * 3
      sums[g] += nx
      sums[g + 1] += ny
      sums[g + 2] += nz
    }
  }

  return sums
}

function positionArray(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position')
  const out = new Float32Array(position.count * 3)

  for (let at = 0; at < position.count; at += 1) {
    out[at * 3] = position.getX(at)
    out[at * 3 + 1] = position.getY(at)
    out[at * 3 + 2] = position.getZ(at)
  }

  return out
}

function indexArray(geometry: BufferGeometry): ArrayLike<number> | null {
  const index = geometry.getIndex()

  if (!index) {
    return null
  }

  if (index.array instanceof Uint16Array || index.array instanceof Uint32Array) {
    return index.array
  }

  const out = new Uint32Array(index.count)

  for (let at = 0; at < index.count; at += 1) {
    out[at] = index.getX(at)
  }

  return out
}

/**
 * Normals for `positions`, a moved copy of `original`'s vertices (same
 * count and order, in the same space): each of `original`'s normals turned
 * by the rotation of the surface around it. Null when `original` has no
 * normals to follow, so the caller keeps whatever it had.
 */
export function followNormals({
  original,
  positions,
}: {
  original: BufferGeometry
  positions: ArrayLike<number>
}): Float32Array | null {
  const normal = original.getAttribute('normal')
  const position = original.getAttribute('position')

  if (!normal || !position || normal.count !== position.count || positions.length !== position.count * 3) {
    return null
  }

  const weld = weldOf(original)
  const index = indexArray(original)
  let rest = restNormals.get(original)

  if (!rest) {
    rest = groupNormals({ positions: positionArray(original), index, weld })
    restNormals.set(original, rest)
  }

  const moved = groupNormals({ positions, index, weld })
  const out = new Float32Array(position.count * 3)

  for (let at = 0; at < position.count; at += 1) {
    let nx = normal.getX(at)
    let ny = normal.getY(at)
    let nz = normal.getZ(at)
    const g = weld.group[at]! * 3
    let ax = rest[g]!
    let ay = rest[g + 1]!
    let az = rest[g + 2]!
    let bx = moved[g]!
    let by = moved[g + 1]!
    let bz = moved[g + 2]!
    const aLength = Math.hypot(ax, ay, az)
    const bLength = Math.hypot(bx, by, bz)

    if (aLength > 0 && bLength > 0) {
      ax /= aLength
      ay /= aLength
      az /= aLength
      bx /= bLength
      by /= bLength
      bz /= bLength
      // Rodrigues: rotate n about axis a×b by the angle between a and b.
      const kx = ay * bz - az * by
      const ky = az * bx - ax * bz
      const kz = ax * by - ay * bx
      const sin = Math.hypot(kx, ky, kz)
      const cos = ax * bx + ay * by + az * bz

      if (sin > 1e-9) {
        const ux = kx / sin
        const uy = ky / sin
        const uz = kz / sin
        const dot = ux * nx + uy * ny + uz * nz
        const cx = uy * nz - uz * ny
        const cy = uz * nx - ux * nz
        const cz = ux * ny - uy * nx
        const rx = nx * cos + cx * sin + ux * dot * (1 - cos)
        const ry = ny * cos + cy * sin + uy * dot * (1 - cos)
        const rz = nz * cos + cz * sin + uz * dot * (1 - cos)
        nx = rx
        ny = ry
        nz = rz
      } else if (cos < 0) {
        // The surface flipped over: so does its normal.
        nx = -nx
        ny = -ny
        nz = -nz
      }
    }

    const length = Math.hypot(nx, ny, nz) || 1
    out[at * 3] = nx / length
    out[at * 3 + 1] = ny / length
    out[at * 3 + 2] = nz / length
  }

  return out
}

/**
 * Give `geometry` (a moved copy of `original`) normals that follow the
 * move; leaves it alone when `original` has none.
 */
export function applyFollowedNormals({ geometry, original }: { geometry: BufferGeometry; original: BufferGeometry }) {
  const normals = followNormals({ original, positions: geometry.getAttribute('position').array })

  if (normals) {
    geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  }
}
