import { clothFromPattern } from '../pattern/build-cloth.ts'
import type { CanonicalPattern } from '../pattern/pattern-document.ts'
import { addTrims } from '../pattern/trim-cloth.ts'
import { startOnBody } from '../pattern/body-start.ts'
import type { BodyField, BodyMesh } from './body-field.ts'
import { type ColliderBuild, DRAPE_SHAPE, type DrapeShape, bodyColliders } from './colliders.ts'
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
  /** The figure to drape on: its real skin, in place of the standard drape body's capsules. */
  body?: BodyMesh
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
 * Where a seam's sides meet at more than `fold[1]` degrees the cloth really
 * folds there (a boxy tee's side seam stands out from the body like a
 * ridge, its front and back about 100° apart), and each side keeps its own
 * normal; below `fold[0]` they share one; between, the two are eased. Averaged
 * across such a fold, the seam's normal pointed some 50° off the faces either
 * side of it, and the shading between them made a scalloped line down the
 * seam (14 Dec). Eased rather than switched, so a seam whose angle wanders
 * about the limit doesn't flicker from one to the other along its length.
 */
export const SEAM_FOLD_DEGREES: readonly [number, number] = [30, 60]

/**
 * One normal for each set of particles a seam sews together, the average of
 * theirs: each piece is meshed apart, so without this a seam shows as a
 * crease of light across the garment even where the cloth runs smoothly
 * over it. A set whose normals spread wider is a fold and keeps them
 * (`SEAM_FOLD_DEGREES`). Edges not sewn (a hem, an armhole without a
 * sleeve) keep their own. In place; `stitches` are particle pairs.
 */
export function shareSeamNormals(normals: Float32Array, stitches: ArrayLike<number>, { fold = SEAM_FOLD_DEGREES }: { fold?: readonly [number, number] } = {}) {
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

  const groups = new Map<number, number[]>()

  for (const v of parent.keys()) {
    const r = root(v)
    const list = groups.get(r)

    if (list) {
      list.push(v)
    } else {
      groups.set(r, [v])
    }
  }

  const [smooth, folded] = fold.map((degrees) => (degrees * Math.PI) / 180) as [number, number]

  for (const list of groups.values()) {
    let x = 0
    let y = 0
    let z = 0
    // The widest angle between two of the set's own normals.
    let least = 1

    for (let i = 0; i < list.length; i += 1) {
      const a = list[i]! * 3
      x += normals[a]!
      y += normals[a + 1]!
      z += normals[a + 2]!

      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j]! * 3
        least = Math.min(least, normals[a]! * normals[b]! + normals[a + 1]! * normals[b + 1]! + normals[a + 2]! * normals[b + 2]!)
      }
    }

    const length = Math.hypot(x, y, z)

    // Two sides facing exactly apart have no shared normal: leave them.
    if (length <= 1e-6) {
      continue
    }

    const angle = Math.acos(Math.max(-1, Math.min(1, least)))
    const t = Math.max(0, Math.min(1, (folded - angle) / (folded - smooth)))
    // Smoothstep: how much of the shared normal each keeps.
    const share = t * t * (3 - 2 * t)

    if (share === 0) {
      continue
    }

    for (const v of list) {
      const o = v * 3
      const nx = normals[o]! + ((x / length) - normals[o]!) * share
      const ny = normals[o + 1]! + ((y / length) - normals[o + 1]!) * share
      const nz = normals[o + 2]! + ((z / length) - normals[o + 2]!) * share
      const l = Math.hypot(nx, ny, nz) || 1
      normals[o] = nx / l
      normals[o + 1] = ny / l
      normals[o + 2] = nz / l
    }
  }

  return normals
}

/** A finished drape's normals: smooth, and on the round body (engine 4) shared across seams that run smoothly. */
export function drapeNormals({
  positions,
  indices,
  stitches,
  shape = DRAPE_SHAPE,
}: {
  positions: ArrayLike<number>
  indices: ArrayLike<number>
  stitches: ArrayLike<number>
  shape?: DrapeShape
}) {
  const normals = vertexNormals(positions, indices)
  return shape === 'round' ? shareSeamNormals(normals, stitches) : normals
}

export function runDrapeJob(
  request: DrapeRequest,
  post: (message: DrapeMessage, transfer?: Transferable[]) => void,
  /** `request.body` measured (`buildBodyField`), by whoever runs the job: only a figure's drape loads that code. */
  field?: BodyField,
) {
  try {
    const { body, pattern } = request

    if (body && !field) {
      throw new Error('A figure needs its body measured first')
    }

    const cloth = clothFromPattern({ pattern, colliders: body ? [] : bodyColliders({ build: request.build }), spacing: request.spacing })
    // Pockets drape with the garment; a pattern without them is built as before.
    const built = addTrims({ built: body ? startOnBody({ built: cloth, pattern, body }) : cloth, pattern })

    if (field) {
      built.input.field = field
    }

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
    const normals = drapeNormals({ positions, indices, stitches: built.input.stitches })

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
