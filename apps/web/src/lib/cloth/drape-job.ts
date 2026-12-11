import { clothFromPattern } from '../pattern/build-cloth.ts'
import type { CanonicalPattern } from '../pattern/pattern-document.ts'
import { addTrims } from '../pattern/trim-cloth.ts'
import { type ColliderBuild, DRAPE_SHAPE, bodyColliders } from './colliders.ts'
import { bakeOcclusion } from './occlusion.ts'
import type { SelfCollisionMode } from './self-collision.ts'
import { DRAPE_ENGINE_VERSION, SOLVER_VERSION, simulateCloth } from './solver.ts'

/**
 * One drape, start to finish, as the cloth worker runs it: build the cloth
 * from the pattern, simulate until it settles, and hand back a render-ready
 * mesh. Pure apart from `post`, so tests run it without a worker.
 */
export type DrapeRequest = {
  type: 'drape'
  job: number
  pattern: CanonicalPattern
  build?: ColliderBuild
  spacing?: number
  /** Cloth-to-cloth collision: full unless the device asked for the light mode ('off' is for measuring only). */
  collision?: SelfCollisionMode
}

export type DrapedMesh = {
  /** Metres, xyz per vertex. */
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  /** Millimetres on its piece, xy per vertex. */
  flat: Float32Array
  /** Index into `pieceIds`, per vertex. */
  pieceOf: Uint16Array
  pieceIds: string[]
  solverVersion: number
  /** `DRAPE_ENGINE_VERSION` that meshed it; 1 for meshes stored before engine versions. */
  engineVersion: number
  settled: boolean
  /** Simulated seconds. */
  seconds: number
  /**
   * Baked ambient occlusion per vertex, 255 open (`occlusion.ts`). Not
   * stored: a stored mesh is baked again when it loads (`withOcclusion`).
   */
  occlusion?: Uint8Array
}

/** Bake a mesh's ambient occlusion in the cloth worker (a stored drape, on load). */
export type OcclusionRequest = { type: 'occlusion'; job: number; positions: Float32Array; normals: Float32Array; indices: Uint32Array }

export type DrapeMessage =
  | { type: 'progress'; job: number; fraction: number }
  | { type: 'done'; job: number; mesh: DrapedMesh }
  | { type: 'failed'; job: number; message: string }
  | { type: 'occluded'; job: number; occlusion: Uint8Array }

export const MAX_DRAPE_SECONDS = 10

/** Smooth vertex normals, area-weighted. */
export function vertexNormals(positions: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const normals = new Float32Array(positions.length)

  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3
    const b = indices[t + 1]! * 3
    const c = indices[t + 2]! * 3
    const ux = positions[b]! - positions[a]!
    const uy = positions[b + 1]! - positions[a + 1]!
    const uz = positions[b + 2]! - positions[a + 2]!
    const vx = positions[c]! - positions[a]!
    const vy = positions[c + 1]! - positions[a + 1]!
    const vz = positions[c + 2]! - positions[a + 2]!
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx

    for (const v of [a, b, c]) {
      normals[v] = normals[v]! + nx
      normals[v + 1] = normals[v + 1]! + ny
      normals[v + 2] = normals[v + 2]! + nz
    }
  }

  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1
    normals[i] = normals[i]! / len
    normals[i + 1] = normals[i + 1]! / len
    normals[i + 2] = normals[i + 2]! / len
  }

  return normals
}

/**
 * One normal for each set of particles a seam sews together, the average of
 * theirs: each piece is meshed apart, so without this a seam shows as a
 * crease of light across the garment even where the cloth runs smoothly
 * over it. Edges not sewn (a hem, an armhole without a sleeve) keep their
 * own. In place; `stitches` are particle pairs.
 */
export function shareSeamNormals(normals: Float32Array, stitches: ArrayLike<number>) {
  const parent = new Map<number, number>()
  const root = (v: number): number => {
    let r = v

    while (parent.has(r) && parent.get(r) !== r) {
      r = parent.get(r)!
    }

    parent.set(v, r)
    return r
  }

  for (let k = 0; k + 1 < stitches.length; k += 2) {
    const a = root(stitches[k]!)
    const b = root(stitches[k + 1]!)

    if (a !== b) {
      parent.set(Math.max(a, b), Math.min(a, b))
    }

    parent.set(a, root(a))
  }

  const sums = new Map<number, [number, number, number]>()

  for (const v of parent.keys()) {
    const r = root(v)
    const sum = sums.get(r) ?? [0, 0, 0]
    sum[0] += normals[v * 3]!
    sum[1] += normals[v * 3 + 1]!
    sum[2] += normals[v * 3 + 2]!
    sums.set(r, sum)
  }

  for (const v of parent.keys()) {
    const [x, y, z] = sums.get(root(v))!
    const length = Math.hypot(x, y, z)

    // Two sides facing exactly apart have no shared normal: leave them.
    if (length > 1e-6) {
      normals[v * 3] = x / length
      normals[v * 3 + 1] = y / length
      normals[v * 3 + 2] = z / length
    }
  }

  return normals
}

export function runDrapeJob(request: DrapeRequest, post: (message: DrapeMessage, transfer?: Transferable[]) => void) {
  try {
    // Pockets drape with the garment; a pattern without them is built as before.
    const built = addTrims({
      built: clothFromPattern({ pattern: request.pattern, colliders: bodyColliders({ build: request.build }), spacing: request.spacing }),
      pattern: request.pattern,
    })
    let lastPost = -1
    const result = simulateCloth(built.input, {
      maxSeconds: MAX_DRAPE_SECONDS,
      selfCollision: request.collision ?? 'full',
      onProgress: ({ seconds }) => {
        // About ten a second of simulated time is plenty for a progress bar.
        if (seconds - lastPost >= 0.1) {
          lastPost = seconds
          post({ type: 'progress', job: request.job, fraction: Math.min(0.99, seconds / 4) })
        }
      },
    })
    const positions = Float32Array.from(result.positions)
    const indices = Uint32Array.from(built.triangles)
    const normals = vertexNormals(positions, indices)

    // Engine 3, the round drape body: seams don't show as creases of light.
    if (DRAPE_SHAPE === 'round') {
      shareSeamNormals(normals, built.input.stitches)
    }

    const mesh: DrapedMesh = {
      positions,
      normals,
      indices,
      flat: Float32Array.from(built.flat),
      pieceOf: built.pieceOf,
      pieceIds: built.pieceIds,
      solverVersion: SOLVER_VERSION,
      engineVersion: DRAPE_ENGINE_VERSION,
      settled: result.settled,
      seconds: result.seconds,
    }
    // Once the drape has settled: folds read darker, at no cost per frame.
    mesh.occlusion = bakeOcclusion(mesh)
    post({ type: 'done', job: request.job, mesh }, [
      mesh.positions.buffer,
      mesh.normals.buffer,
      mesh.indices.buffer,
      mesh.flat.buffer,
      mesh.pieceOf.buffer,
      mesh.occlusion.buffer,
    ])
  } catch (error) {
    post({ type: 'failed', job: request.job, message: error instanceof Error ? error.message : 'The drape failed' })
  }
}

export function runOcclusionJob(request: OcclusionRequest, post: (message: DrapeMessage, transfer?: Transferable[]) => void) {
  try {
    const occlusion = bakeOcclusion(request)
    post({ type: 'occluded', job: request.job, occlusion }, [occlusion.buffer])
  } catch (error) {
    post({ type: 'failed', job: request.job, message: error instanceof Error ? error.message : 'The bake failed' })
  }
}
