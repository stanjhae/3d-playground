import { Matrix3, Vector3 } from 'three'

import { armFrame, type ArmPose, DEFAULT_ARM_POSE, DEFAULT_LEG_POSE, LEG_LENGTH, LEG_RADIUS, legFrame, type LegPose } from './avatar-geometry'
import { avatarFitShapes } from './garment-fit'

/**
 * Measuring a garment model's sleeves against the mannequin's arms, for
 * `MODEL_ARM_POSE` (avatar-geometry.ts) and its tests. Nothing in the app
 * imports this: it reads models in the body's own frame (metres, y up,
 * the wearer facing +z), as the tests load them.
 */

/** A model's mesh: flat xyz in the body's frame, and its triangles. */
export type MeasuredMesh = { name: string; positions: ArrayLike<number>; indices: ArrayLike<number> | null }

/** One side's sleeve cloth: triangles as flat xyz triplets (9 numbers each). */
export type SleeveCloth = { triangles: Float32Array; side: 'left' | 'right'; grid: Map<string, number[]> }

/** Rays only look this far (metres): across the body, from one arm to the cloth past the other side. */
const RAY_REACH = 0.45
const CELL = 0.02

/** Each triangle filed under every grid cell its bounding box touches. */
function gridOf(triangles: Float32Array) {
  const grid = new Map<string, number[]>()
  for (let at = 0; at < triangles.length; at += 9) {
    const lo = [0, 1, 2].map((axis) => Math.floor(Math.min(triangles[at + axis]!, triangles[at + 3 + axis]!, triangles[at + 6 + axis]!) / CELL))
    const hi = [0, 1, 2].map((axis) => Math.floor(Math.max(triangles[at + axis]!, triangles[at + 3 + axis]!, triangles[at + 6 + axis]!) / CELL))
    for (let x = lo[0]!; x <= hi[0]!; x += 1)
      for (let y = lo[1]!; y <= hi[1]!; y += 1)
        for (let z = lo[2]!; z <= hi[2]!; z += 1) {
          const key = `${x},${y},${z}`
          let list = grid.get(key)
          if (!list) grid.set(key, (list = []))
          list.push(at)
        }
  }
  return grid
}

/** The arm's left is the body's -x (avatar-arm-left), as `createProceduralAvatar` builds it. */
export const sideSign = (side: 'left' | 'right') => (side === 'left' ? -1 : 1)

/**
 * The sleeves, found by shape: a model's parts are merged per material,
 * but each sleeve panel stays its own island of connected cloth. A sleeve
 * island lies all on one side, starts at the armhole (above 1.25 m), hangs
 * below it, and reaches out past the shoulder (|x| over 22 cm) without
 * crossing the torso's middle (|x| under 9 cm). A part named for a sleeve
 * counts whatever its shape. Cuffs and pockets, which stay low, don't.
 */
export function sleeveCloth({ meshes, lift = 0 }: { meshes: readonly MeasuredMesh[]; lift?: number }): Record<'left' | 'right', SleeveCloth> {
  const out = { left: [] as number[], right: [] as number[] }

  for (const mesh of meshes) {
    const { positions } = mesh
    const count = positions.length / 3
    const indices = mesh.indices ?? Array.from({ length: count }, (_, index) => index)
    const parent = new Int32Array(count).map((_, index) => index)
    const find = (index: number): number => {
      while (parent[index] !== index) {
        parent[index] = parent[parent[index]!]!
        index = parent[index]!
      }
      return index
    }
    // Panels sewn at a seam share positions, not vertices: weld by position too.
    const welded = new Map<string, number>()
    for (let index = 0; index < count; index += 1) {
      const key = `${Math.round(positions[index * 3]! * 2000)},${Math.round(positions[index * 3 + 1]! * 2000)},${Math.round(positions[index * 3 + 2]! * 2000)}`
      const other = welded.get(key)
      if (other === undefined) welded.set(key, index)
      else parent[find(index)] = find(other)
    }
    for (let at = 0; at < indices.length; at += 3) {
      const a = find(indices[at]!)
      parent[find(indices[at + 1]!)] = a
      parent[find(indices[at + 2]!)] = a
    }

    type Island = { minAbsX: number; maxAbsX: number; minY: number; maxY: number; sign: number; mixed: boolean; size: number }
    const islands = new Map<number, Island>()
    for (let index = 0; index < count; index += 1) {
      const root = find(index)
      const x = positions[index * 3]!
      const y = positions[index * 3 + 1]! - lift
      let island = islands.get(root)
      if (!island) islands.set(root, (island = { minAbsX: Infinity, maxAbsX: 0, minY: Infinity, maxY: -Infinity, sign: 0, mixed: false, size: 0 }))
      island.size += 1
      island.minAbsX = Math.min(island.minAbsX, Math.abs(x))
      island.maxAbsX = Math.max(island.maxAbsX, Math.abs(x))
      island.minY = Math.min(island.minY, y)
      island.maxY = Math.max(island.maxY, y)
      if (Math.abs(x) > 0.01) {
        if (!island.sign) island.sign = Math.sign(x)
        else if (island.sign !== Math.sign(x)) island.mixed = true
      }
    }

    const named = /sleeve/i.test(mesh.name)
    const isSleeve = (island: Island) =>
      island.sign !== 0 &&
      !island.mixed &&
      (named || (island.size >= 200 && island.minAbsX >= 0.09 && island.maxAbsX >= 0.22 && island.maxY >= 1.25 && island.minY < 1.25))

    for (let at = 0; at < indices.length; at += 3) {
      const island = islands.get(find(indices[at]!))!
      if (!isSleeve(island)) continue
      const list = island.sign < 0 ? out.left : out.right
      for (let corner = 0; corner < 3; corner += 1) {
        const index = indices[at + corner]!
        list.push(positions[index * 3]!, positions[index * 3 + 1]! - lift, positions[index * 3 + 2]!)
      }
    }
  }

  return {
    left: { triangles: Float32Array.from(out.left), side: 'left', grid: gridOf(Float32Array.from(out.left)) },
    right: { triangles: Float32Array.from(out.right), side: 'right', grid: gridOf(Float32Array.from(out.right)) },
  }
}

/**
 * A model's cloth for one arm (all of it but the far sleeve): what hides
 * the arm. Under the armpit the sleeve opens into the body of the garment,
 * and the arm's inner side is inside that.
 */
export function garmentCloth({ meshes, lift = 0 }: { meshes: readonly MeasuredMesh[]; lift?: number }): Record<'left' | 'right', SleeveCloth> {
  return clothBySide({ meshes, lift, across: 0.25 })
}

/**
 * A model's cloth for one leg: the cloth on that leg's side of the body's
 * middle. Below the crotch each trouser leg is a tube of its own, and a
 * ray out of the inner side of one leg would meet the other trouser leg
 * across the gap and count a point that pokes out there as inside.
 */
export function trouserCloth({ meshes, lift = 0 }: { meshes: readonly MeasuredMesh[]; lift?: number }): Record<'left' | 'right', SleeveCloth> {
  return clothBySide({ meshes, lift, across: 0 })
}

/** All a model's cloth, as one (for the seat, which neither side's cloth closes round). */
export function wholeCloth({ meshes, lift = 0 }: { meshes: readonly MeasuredMesh[]; lift?: number }): SleeveCloth {
  return clothBySide({ meshes, lift, across: Infinity }).left
}

/**
 * How high a model's crotch is: its lowest cloth at the body's middle.
 * Above it the seat joins the trouser legs across the middle, so one
 * side's `trouserCloth` doesn't close round the leg there.
 */
export function trouserCrotch({ meshes, lift = 0 }: { meshes: readonly MeasuredMesh[]; lift?: number }) {
  let crotch = Infinity
  for (const { positions } of meshes) {
    for (let at = 0; at < positions.length; at += 3) {
      if (Math.abs(positions[at]!) < 0.005) crotch = Math.min(crotch, positions[at + 1]! - lift)
    }
  }
  return crotch
}

/** Each side's cloth: the triangles on that side of the middle, or reaching `across` it (metres). */
function clothBySide({ meshes, lift, across }: { meshes: readonly MeasuredMesh[]; lift: number; across: number }): Record<'left' | 'right', SleeveCloth> {
  const out = { left: [] as number[], right: [] as number[] }

  for (const { positions, indices: given } of meshes) {
    const indices = given ?? Array.from({ length: positions.length / 3 }, (_, index) => index)
    for (let at = 0; at < indices.length; at += 3) {
      const x = (positions[indices[at]! * 3]! + positions[indices[at + 1]! * 3]! + positions[indices[at + 2]! * 3]!) / 3
      for (const list of [x < across ? out.left : null, x > -across ? out.right : null]) {
        if (!list) continue
        for (let corner = 0; corner < 3; corner += 1) {
          const index = indices[at + corner]!
          list.push(positions[index * 3]!, positions[index * 3 + 1]! - lift, positions[index * 3 + 2]!)
        }
      }
    }
  }

  return {
    left: { triangles: Float32Array.from(out.left), side: 'left', grid: gridOf(Float32Array.from(out.left)) },
    right: { triangles: Float32Array.from(out.right), side: 'right', grid: gridOf(Float32Array.from(out.right)) },
  }
}

const edge1 = new Vector3()
const edge2 = new Vector3()
const pvec = new Vector3()
const tvec = new Vector3()
const qvec = new Vector3()
const v0 = new Vector3()

const seen = new Set<number>()
const probe = new Vector3()

/** Every hit of a ray on the cloth within `reach`, in metres along it. */
function hitsAlong({ triangles, grid }: SleeveCloth, origin: Vector3, direction: Vector3, reach: number) {
  const candidates: number[] = []
  const hits: number[] = []
  seen.clear()

  // The cells along the ray (and their neighbours, so a ray grazing a cell's edge still sees it).
  for (let s = 0; s <= reach + CELL / 2; s += CELL / 2) {
    probe.copy(origin).addScaledVector(direction, s)
    const [cx, cy, cz] = [Math.floor(probe.x / CELL), Math.floor(probe.y / CELL), Math.floor(probe.z / CELL)]
    for (let dx = -1; dx <= 1; dx += 1)
      for (let dy = -1; dy <= 1; dy += 1)
        for (let dz = -1; dz <= 1; dz += 1) {
          for (const at of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
            if (!seen.has(at)) {
              seen.add(at)
              candidates.push(at)
            }
          }
        }
  }

  for (const at of candidates) {
    v0.fromArray(triangles, at)
    edge1.fromArray(triangles, at + 3).sub(v0)
    edge2.fromArray(triangles, at + 6).sub(v0)
    pvec.crossVectors(direction, edge2)
    const det = edge1.dot(pvec)
    if (Math.abs(det) < 1e-12) continue
    const inv = 1 / det
    tvec.copy(origin).sub(v0)
    const u = tvec.dot(pvec) * inv
    if (u < 0 || u > 1) continue
    qvec.crossVectors(tvec, edge1)
    const v = direction.dot(qvec) * inv
    if (v < 0 || u + v > 1) continue
    const t = edge2.dot(qvec) * inv
    if (t > 0 && t <= reach) hits.push(t)
  }

  return hits
}

/** The nearest hit of a ray on the cloth, in metres along it (Infinity: none). */
function firstHit(cloth: SleeveCloth, origin: Vector3, direction: Vector3) {
  return Math.min(Infinity, ...hitsAlong(cloth, origin, direction, RAY_REACH))
}

/** How far down the arm (from the shoulder pivot) the sleeve reaches. */
export function sleeveReach({ cloth, pose = DEFAULT_ARM_POSE }: { cloth: SleeveCloth; pose?: ArmPose }) {
  return reachAlong({ cloth, frame: armFrame({ side: cloth.side, pose }) })
}

/** How far down the leg (from the hip joint) the trouser leg reaches: its hem. */
export function trouserReach({ cloth, pose = DEFAULT_LEG_POSE }: { cloth: SleeveCloth; pose?: LegPose }) {
  return reachAlong({ cloth, frame: legFrame({ side: cloth.side, pose }) })
}

/** The cloth's furthest point down a limb's axis. */
function reachAlong({ cloth, frame: { origin, dir } }: { cloth: SleeveCloth; frame: Pick<LimbFrame, 'origin' | 'dir'> }) {
  const point = new Vector3()
  let reach = 0
  for (let at = 0; at < cloth.triangles.length; at += 3) {
    reach = Math.max(reach, point.fromArray(cloth.triangles, at).sub(origin).dot(dir))
  }
  return reach
}

export type ArmSample = { t: number; angle: number; clearance: number }

/**
 * Samples the arm's surface down the sleeve (from just under the armhole
 * to just above the cuff) and says how far inside the sleeve each point
 * is: the distance out to the cloth, square to the arm, if there is cloth
 * both ways (a point is inside a tube when the cloth is on both sides of
 * it), else minus the distance it stands outside (−Infinity when no cloth
 * is out there at all, as when the arm hangs clear of the sleeve).
 */
export function armInSleeve({
  cloth,
  pose = DEFAULT_ARM_POSE,
  radius,
  from = 0.07,
  to,
  step = 0.015,
  angles = 16,
  hidden,
}: {
  cloth: SleeveCloth
  pose?: ArmPose
  /** The arm's radius in the body's frame (`armRadius(pose)`). */
  radius: number
  from?: number
  to?: number
  step?: number
  angles?: number
  /** True for a point something else hides (the body itself, where the arm meets the shoulder): it counts as covered. */
  hidden?: (point: Vector3) => boolean
}): ArmSample[] {
  const end = Math.min(to ?? sleeveReach({ cloth, pose }) - 0.02, 0.55)
  return limbInCloth({ cloth, frame: armFrame({ side: cloth.side, pose }), radius, from, to: end, step, angles, hidden })
}

/**
 * Samples the leg's surface down the trouser leg (from `from` metres
 * below the hip joint to `to`, above the hem), as `armInSleeve` does an
 * arm's down its sleeve.
 */
export function legInTrousers({
  cloth,
  pose = DEFAULT_LEG_POSE,
  radius,
  from,
  to,
  step,
  angles,
  hidden,
}: {
  /** One side's `trouserCloth`. */
  cloth: SleeveCloth
  pose?: LegPose
  /** The leg's radius in the body's frame (`LEG_RADIUS * pose.girth`). */
  radius: number
  from: number
  to: number
  step?: number
  angles?: number
  hidden?: (point: Vector3) => boolean
}): ArmSample[] {
  return limbInCloth({ cloth, frame: legFrame({ side: cloth.side, pose }), radius, from, to, step, angles, hidden })
}

/** A limb's frame: where it starts, the way down it, and two directions square to it. */
export type LimbFrame = { origin: Vector3; dir: Vector3; out: Vector3; forward: Vector3 }

/**
 * Samples a limb's surface (an arm in a sleeve, a leg in a trouser leg)
 * from `from` to `to` metres down its axis and says how far inside the
 * cloth each point is, as `armInSleeve` describes.
 */
export function limbInCloth({
  cloth,
  frame: { origin, dir, out, forward },
  radius,
  from,
  to,
  step = 0.015,
  angles = 16,
  hidden,
}: {
  cloth: SleeveCloth
  frame: LimbFrame
  radius: number
  from: number
  to: number
  step?: number
  angles?: number
  hidden?: (point: Vector3) => boolean
}): ArmSample[] {
  const samples: ArmSample[] = []
  const radial = new Vector3()
  const point = new Vector3()
  const back = new Vector3()

  for (let t = from; t <= to + 1e-9; t += step) {
    for (let k = 0; k < angles; k += 1) {
      const angle = (2 * Math.PI * k) / angles
      radial.copy(out).multiplyScalar(Math.cos(angle)).addScaledVector(forward, Math.sin(angle))
      point.copy(origin).addScaledVector(dir, t).addScaledVector(radial, radius)
      const ahead = firstHit(cloth, point, radial)
      back.copy(radial).negate()
      const behind = firstHit(cloth, point, back)
      let clearance: number
      if (ahead < Infinity && behind < Infinity) {
        clearance = ahead
      } else if (behind < Infinity) {
        // The cloth is all behind the point (between it and the arm's axis, or past the axis): it pokes out.
        clearance = -behind
      } else {
        clearance = -Infinity
      }
      if (clearance < 0 && hidden?.(point)) {
        clearance = 0
      }
      samples.push({ t, angle, clearance })
    }
  }

  return samples
}

const BODY_PARTS = new Set(['avatar-torso', 'avatar-hips', 'avatar-shoulders', 'avatar-neck', 'avatar-bust-left', 'avatar-bust-right'])

/**
 * Whether a point (base frame) is inside the mannequin's own body, not its
 * arms: where the arm meets the shoulder and the armpit, the body hides it.
 * The house figure at base measurements, as the models are measured, its
 * hips shaped by `legPose`'s seat; with `legs`, its legs hide too.
 */
export function insideBody({ legPose = DEFAULT_LEG_POSE, legs = false }: { legPose?: LegPose; legs?: boolean } = {}): (point: Vector3) => boolean {
  const shapes = avatarFitShapes({ measurements: BASE_FIGURE, legPose }).filter((shape) => BODY_PARTS.has(shape.name))
  const local = new Vector3()
  const legAxes = legs ? (['left', 'right'] as const).map((side) => legFrame({ side, pose: legPose })) : []
  const radius = LEG_RADIUS * legPose.girth
  return (point) =>
    shapes.some((shape) => {
      local.copy(point).applyMatrix4(shape.inverse)
      const y = Math.max(-shape.half, Math.min(shape.half, local.y))
      return Math.hypot(local.x, local.y - y, local.z) < shape.radius
    }) ||
    legAxes.some(({ origin, dir }) => {
      local.copy(point).sub(origin)
      const along = Math.max(0, Math.min(LEG_LENGTH, local.dot(dir)))
      return local.addScaledVector(dir, -along).length() < radius
    })
}

/**
 * Samples the seat: the hips' round bottom, below where the legs leave
 * them, between and behind and in front of the legs. The studio looks at
 * the figure from the side, front and back, so each point's clearance is
 * how far the cloth is out from it level with the floor, the way its
 * surface faces (forward and back both, under the seat, which faces down
 * between the legs): −Infinity when there's none, as the point shows from
 * there. Points inside the legs or the rest of the body count as covered.
 * The house figure at base measurements, its hips shaped by `pose`'s seat.
 */
export function seatInTrousers({
  cloth,
  pose = DEFAULT_LEG_POSE,
  rings = 8,
  angles = 24,
}: {
  /** All the model's cloth (`wholeCloth`). */
  cloth: SleeveCloth
  pose?: LegPose
  rings?: number
  angles?: number
}): { y: number; angle: number; clearance: number }[] {
  const hips = avatarFitShapes({ measurements: BASE_FIGURE, legPose: pose }).find((shape) => shape.name === 'avatar-hips')!
  const hidden = insideBody({ legPose: pose, legs: true })
  const normals = new Matrix3().getNormalMatrix(hips.matrix)
  const samples: { y: number; angle: number; clearance: number }[] = []
  const point = new Vector3()
  const nudged = new Vector3()
  const normal = new Vector3()
  // From round the bottom pole (which faces the floor) up to the cap's rim (its widest): the round of the seat.
  for (let ring = 1; ring <= rings; ring += 1) {
    const polar = (ring / rings) * (Math.PI / 2)
    for (let k = 0; k < angles; k += 1) {
      const angle = (2 * Math.PI * k) / angles
      normal.set(Math.sin(polar) * Math.cos(angle), -Math.cos(polar), Math.sin(polar) * Math.sin(angle))
      point.copy(normal).multiplyScalar(hips.radius).setY(point.y - hips.half).applyMatrix4(hips.matrix)
      normal.applyMatrix3(normals).normalize()
      // Nudged out a hair, so a point on the hips' own surface isn't hidden by them.
      if (hidden(nudged.copy(point).addScaledVector(normal, 0.002))) {
        samples.push({ y: point.y, angle, clearance: 0 })
        continue
      }
      const level = new Vector3(normal.x, 0, normal.z)
      const ways = level.length() > 0.35 ? [level.normalize()] : [new Vector3(0, 0, 1), new Vector3(0, 0, -1)]
      const clearance = Math.max(...ways.map((way) => firstHit(cloth, point, way)))
      samples.push({ y: point.y, angle, clearance: clearance === Infinity ? -Infinity : clearance })
    }
  }
  return samples
}

const BASE_FIGURE = { height: 180, chest: 102, waist: 80 }
