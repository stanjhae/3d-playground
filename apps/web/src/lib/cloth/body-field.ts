import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'

/**
 * A figure's real body as something cloth can rest on: the distance from
 * its skin on a grid (negative inside), measured once from the body mesh
 * with `three-mesh-bvh`, then read by the solver (`ClothInput.field`).
 *
 * Asking the tree for the nearest skin at every particle and substep is
 * some five million questions a drape; asking it once per grid cell near
 * the skin is about a hundred thousand, and reading the grid back costs
 * less than testing the capsules of the drape body.
 */

/** A figure as drawn, in the room's own metres: floor at 0, facing +z. */
export type BodyMesh = {
  /** Names the body in every cache and stored drape (`bodyKeyOf`). */
  key: string
  positions: Float32Array
  index: Uint32Array
  /** The figure's size against the base body: across, up (`BASE_CHEST_CM`, `BASE_HEIGHT_CM`). */
  scale: readonly [number, number]
}

export type BodyField = {
  /** The grid's first corner, metres. */
  origin: readonly [number, number, number]
  cell: number
  size: readonly [number, number, number]
  /** Metres from the skin, negative inside, x fastest then y then z. */
  distance: Float32Array
  /** Up to this height and down to the next, cloth holds (a waistband on the hips), metres. */
  hold: readonly [number, number]
}

/** The grid's spacing near the skin, metres. */
const CELL = 0.012
/** The first pass: one cell in this many each way, measured everywhere. */
const COARSE = 4
/** Nearer the skin than this, a cell is measured itself; further, it is read off the coarse pass. */
const BAND = 0.03
/** Room round the body, metres. */
const PAD = 0.05

/** The base body's hips, where a waistband rests (`bodyColliders`' hips), metres. */
const HIPS = [0.84, 0.96] as const

/** The skin, its split vertices welded, with a normal at each: which side of it a point is on reads off these. */
function weld({ positions, index }: Pick<BodyMesh, 'positions' | 'index'>) {
  const ids = new Map<string, number>()
  const points: number[] = []
  const of = new Uint32Array(positions.length / 3)

  for (let v = 0; v < of.length; v += 1) {
    const [x, y, z] = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!]
    const key = `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`
    let id = ids.get(key)

    if (id === undefined) {
      id = points.length / 3
      ids.set(key, id)
      points.push(x, y, z)
    }

    of[v] = id
  }

  const triangles: number[] = []
  const normals = new Float64Array(points.length)
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  const [u, w, n] = [new Vector3(), new Vector3(), new Vector3()]

  for (let t = 0; t + 2 < index.length; t += 3) {
    const tri = [of[index[t]!]!, of[index[t + 1]!]!, of[index[t + 2]!]!]

    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) {
      continue
    }

    triangles.push(...tri)
    const corners = [a, b, c].map((corner, k) => corner.fromArray(points, tri[k]! * 3))
    n.crossVectors(u.subVectors(b, a), w.subVectors(c, a)).normalize()

    // Weighted by the angle at each corner, so a fan of slivers doesn't outvote a broad face.
    corners.forEach((corner, k) => {
      const angle = u.subVectors(corners[(k + 1) % 3]!, corner).angleTo(w.subVectors(corners[(k + 2) % 3]!, corner))
      const o = tri[k]! * 3
      normals[o] = normals[o]! + n.x * angle
      normals[o + 1] = normals[o + 1]! + n.y * angle
      normals[o + 2] = normals[o + 2]! + n.z * angle
    })
  }

  return { points: Float32Array.from(points), triangles: Uint32Array.from(triangles), normals }
}

/** Signed distance from the skin at any point, through a tree over its triangles. */
export function skinDistance(body: Pick<BodyMesh, 'positions' | 'index'>) {
  const { points, triangles, normals } = weld(body)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(points, 3))
  geometry.setIndex(new BufferAttribute(triangles, 1))
  // The tree sorts the index in place: the triangles are read back from it.
  const tree = new MeshBVH(geometry)
  const index = geometry.getIndex()!.array
  const point = new Vector3()
  const hit = { point: new Vector3(), distance: 0, faceIndex: 0 }
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]

  return (x: number, y: number, z: number) => {
    tree.closestPointToPoint(point.set(x, y, z), hit)
    const [i, j, k] = [index[hit.faceIndex * 3]!, index[hit.faceIndex * 3 + 1]!, index[hit.faceIndex * 3 + 2]!]
    a.fromArray(points, i * 3)
    b.fromArray(points, j * 3)
    c.fromArray(points, k * 3)
    // Where on the triangle: the three corners' normals, blended there.
    const area = (p: Vector3, q: Vector3) => {
      const [px, py, pz] = [p.x - hit.point.x, p.y - hit.point.y, p.z - hit.point.z]
      const [qx, qy, qz] = [q.x - hit.point.x, q.y - hit.point.y, q.z - hit.point.z]
      return Math.hypot(py * qz - pz * qy, pz * qx - px * qz, px * qy - py * qx)
    }
    const [wa, wb, wc] = [area(b, c), area(c, a), area(a, b)]
    const side = [0, 1, 2].reduce(
      (sum, axis) =>
        sum +
        (normals[i * 3 + axis]! * wa + normals[j * 3 + axis]! * wb + normals[k * 3 + axis]! * wc) * (point.getComponent(axis) - hit.point.getComponent(axis)),
      0,
    )
    return side < 0 ? -hit.distance : hit.distance
  }
}

/** Reads a grid at a point between its cells; the nearest edge's value outside it. */
function readAt(grid: { data: Float32Array; size: readonly [number, number, number] }, x: number, y: number, z: number) {
  const [nx, ny, nz] = grid.size
  const i = Math.max(0, Math.min(nx - 2, Math.floor(x)))
  const j = Math.max(0, Math.min(ny - 2, Math.floor(y)))
  const k = Math.max(0, Math.min(nz - 2, Math.floor(z)))
  const [fx, fy, fz] = [x - i, y - j, z - k]
  const o = i + nx * (j + ny * k)
  const d = grid.data
  const row = (at: number) => d[at]! * (1 - fx) + d[at + 1]! * fx
  const sheet = (at: number) => row(at) * (1 - fy) + row(at + nx) * fy
  return sheet(o) * (1 - fz) + sheet(o + nx * ny) * fz
}

export function buildBodyField(body: BodyMesh, { cell = CELL }: { cell?: number } = {}): BodyField {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]

  for (let o = 0; o < body.positions.length; o += 1) {
    const axis = o % 3
    min[axis] = Math.min(min[axis]!, body.positions[o]!)
    max[axis] = Math.max(max[axis]!, body.positions[o]!)
  }

  const at = skinDistance(body)
  const origin = min.map((value) => value - PAD) as [number, number, number]
  // Whole coarse cells, so every fine cell lies between coarse ones.
  const coarse = min.map((value, axis) => Math.ceil((max[axis]! + PAD - (value - PAD)) / (cell * COARSE)) + 1) as [number, number, number]
  const size = coarse.map((count) => (count - 1) * COARSE + 1) as [number, number, number]
  const rough = new Float32Array(coarse[0] * coarse[1] * coarse[2])
  const step = cell * COARSE
  let o = 0

  for (let k = 0; k < coarse[2]; k += 1) {
    for (let j = 0; j < coarse[1]; j += 1) {
      for (let i = 0; i < coarse[0]; i += 1) {
        rough[o] = at(origin[0] + i * step, origin[1] + j * step, origin[2] + k * step)
        o += 1
      }
    }
  }

  const distance = new Float32Array(size[0] * size[1] * size[2])
  const grid = { data: rough, size: coarse }
  // How wrong the coarse reading can be: half a coarse cell's diagonal.
  const near = BAND + (step * Math.sqrt(3)) / 2
  o = 0

  for (let k = 0; k < size[2]; k += 1) {
    for (let j = 0; j < size[1]; j += 1) {
      for (let i = 0; i < size[0]; i += 1) {
        const guess = readAt(grid, i / COARSE, j / COARSE, k / COARSE)
        distance[o] = Math.abs(guess) < near ? at(origin[0] + i * cell, origin[1] + j * cell, origin[2] + k * cell) : guess
        o += 1
      }
    }
  }

  return { origin, cell, size, distance, hold: [HIPS[0] * body.scale[1], HIPS[1] * body.scale[1]] }
}
