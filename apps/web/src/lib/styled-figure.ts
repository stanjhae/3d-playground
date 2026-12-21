import {
  type Bone,
  BufferAttribute,
  type BufferGeometry,
  Group,
  type InterleavedBufferAttribute,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'

import {
  armFrame,
  type ArmPose,
  BASE_CHEST_CM,
  BASE_HEIGHT_CM,
  DEFAULT_ARM_POSE,
  DEFAULT_LEG_POSE,
  LEG_LENGTH,
  legFrame,
  type LegPose,
} from './avatar-geometry'
import { clothProbe, POKE_REACH, skinCover, uncoveredIndex } from './avatar-cover'
import { coverBaseTop, dressBaseLayer } from './base-layer'

/**
 * The styled figures (`public/models/avatars`, `scripts/build-avatars.mjs`)
 * stand in their own frame: real metres, floor at 0, facing +z, T-pose rest.
 * This is the size each was drawn at, measured from the built model (girth
 * round the chest under the arms, and standing height), so each is scaled to
 * the body's base frame (`BASE_*_CM`) and then, with the procedural figure
 * and the garment, to each preset.
 */
export const STYLED_FIGURE_SIZE: Readonly<Record<'male' | 'female', { chestCm: number; heightCm: number; standsBackCm: number }>> = {
  // `standsBackCm`: the pack's figures stand with their spine and legs a few
  // centimetres behind z = 0 (the pelvis at z −4.3 cm), where the procedural
  // body, and every garment cut for it, is centred.
  male: { chestCm: 104, heightCm: 181, standsBackCm: 3 },
  female: { chestCm: 97, heightCm: 177, standsBackCm: 3 },
}

/**
 * Front to back, the figures against their width as modelled. They were drawn
 * 14% shallower (0.86) so the garments draped on the shallow procedural body
 * sat over them; from the side that read as a board, not a body (client, side
 * view, Dec 2026; audit, 14 Dec). At their own depth the skin a garment
 * doesn't reach is sunk under it or left out (`coverSkin`), and every garment
 * was checked on both figures from four sides (docs/evidence/avatars-2026-12-14).
 */
export const STYLED_FIGURE_DEPTH = 1

/** Scales a styled figure from its own frame to the body's base frame. */
export function styledFigureScale({ build }: { build: 'male' | 'female' }): [number, number, number] {
  const size = STYLED_FIGURE_SIZE[build]
  const across = BASE_CHEST_CM / size.chestCm
  return [across, BASE_HEIGHT_CM / size.heightCm, across * STYLED_FIGURE_DEPTH]
}

/** Moves a styled figure (scaled) forward onto the body's centre line, in the base frame. */
export function styledFigureOffset({ build }: { build: 'male' | 'female' }): [number, number, number] {
  return [0, 0, (STYLED_FIGURE_SIZE[build].standsBackCm / 100) * styledFigureScale({ build })[2]]
}

/** What each part of the skin does under a garment. */
export type SkinRegion = 'torso' | 'arm' | 'leg' | 'hand' | 'foot' | 'kept'

/** Which region a bone's skin is in (bone names as the Quaternius rig has them). */
export function skinRegionForBone(name: string): SkinRegion {
  if (/^(upperarm|lowerarm)_/.test(name)) return 'arm'
  if (/^(hand|index|middle|ring|pinky|thumb)_/.test(name)) return 'hand'
  if (/^(thigh|calf)_/.test(name)) return 'leg'
  if (/^(foot|ball)_/.test(name)) return 'foot'
  if (/^(root|pelvis|spine_\d+|clavicle_|neck_)/.test(name)) return 'torso'
  // The head always shows.
  return 'kept'
}

type BodySkin = {
  mesh: SkinnedMesh
  /** The index as built, before any skin was left out. */
  fullIndex: ArrayLike<number>
  /** The positions as built, before any skin was sunk under the cloth. */
  rest: Float32Array
  /** Per vertex, its neighbours along the skin (found once, when first needed). */
  neighbours?: number[][]
  /** Per vertex: the bone it mostly hangs from, its region. */
  bone: Bone[]
  region: SkinRegion[]
}

export type StyledFigure = {
  /** In the body's base frame (as the procedural root's children are). */
  root: Group
  body: BodySkin | null
}

/** The avatars' node names are unique, and no mesh shares a bone's. */
function boneByName(root: Object3D, name: string) {
  return root.getObjectByName(name) as Bone | undefined
}

function firstChildBone(bone: Bone) {
  return bone.children.find((child) => (child as Bone).isBone) as Bone | undefined
}

const tmpA = new Vector3()
const tmpB = new Vector3()
const tmpQ = new Quaternion()
const tmpQ2 = new Quaternion()

/**
 * Turns a bone (in the figure's own frame, the figure unscaled) so it points
 * from its joint along `dir`, after moving the joint to `origin` if given.
 */
function aimBone({ figure, bone, dir, origin }: { figure: Object3D; bone: Bone; dir: Vector3; origin?: Vector3 }) {
  const child = firstChildBone(bone)

  if (!child || !bone.parent) {
    return
  }

  if (origin) {
    figure.updateMatrixWorld(true)
    bone.position.copy(bone.parent.worldToLocal(origin.clone()))
  }

  figure.updateMatrixWorld(true)
  const from = bone.getWorldPosition(tmpA)
  const current = child.getWorldPosition(tmpB).sub(from).normalize()
  turnBone(bone, new Quaternion().setFromUnitVectors(current, dir.clone().normalize()))
  figure.updateMatrixWorld(true)
}

/** Turns a bone by `turn` in world space. */
function turnBone(bone: Bone, turn: Quaternion) {
  const world = bone.getWorldQuaternion(tmpQ)
  const parent = bone.parent!.getWorldQuaternion(tmpQ2)
  bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)))
}

/** Sets a bone's world rotation (the figure's matrices up to date). */
function setWorldQuaternion(bone: Bone, world: Quaternion) {
  const parent = bone.parent!.getWorldQuaternion(tmpQ2)
  bone.quaternion.copy(parent.invert().multiply(world))
}

/**
 * How far each arm's joint is moved to the shoulder pivot the garments are
 * cut for (0 keeps the figure's own shoulder, 1 meets the pivot). The male
 * figure's shoulder is within a few millimetres of it; the female figure's is
 * narrower than the garments' pivot, and meeting it fully would square her
 * shoulders, so it goes most of the way.
 */
export const ARM_JOINT_ALIGN: Readonly<Record<'male' | 'female', number>> = { male: 1, female: 0.75 }

/**
 * Each figure's upper arm against the house arm (`ARM_RADIUS`), in the body's
 * base frame: the male's is a third thicker (5.4–5.9 cm round against 4.2,
 * measured on the built model's upper-arm skin), the female's a little. The
 * try-on fit eases a sleeve round an arm this thick, or the arm pokes through
 * its hem (beta audit, 10 Dec: white notches where that skin was left out).
 */
export const STYLED_ARM_GIRTH: Readonly<Record<'male' | 'female', number>> = { male: 1.3, female: 1.08 }

/** The head against the pack's (the figures are drawn with small, heroic heads). */
export const HEAD_SCALE = 1.07
/** Each finger joint bends this far (radians) from the T-pose's flat hand. */
const FINGER_CURL = 0.2

/**
 * Curls the fingers a little from the rest pose's flat, spread hand, as a
 * relaxed hand hangs. In the rest pose each arm runs out along x, palm down,
 * so a finger curls about z, its tip turning down.
 */
function relaxHands(figure: Object3D) {
  const z = new Vector3(0, 0, 1)
  const joints: Bone[] = []

  figure.traverse((node) => {
    if ((node as Bone).isBone && /^(index|middle|ring|pinky)_0[123]_/.test(node.name)) {
      joints.push(node as Bone)
    }
  })

  for (const bone of joints) {
    if (!bone.parent) continue
    figure.updateMatrixWorld(true)
    const side = Math.sign(bone.getWorldPosition(tmpA).x) || 1
    turnBone(bone, new Quaternion().setFromAxisAngle(z, -side * FINGER_CURL))
  }

  figure.updateMatrixWorld(true)
}

/**
 * Poses a styled figure as the procedural one stands: each arm from its
 * shoulder pivot down the pose's angle (`armFrame`), each leg down the
 * pose's spread (`legFrame`). Directions and joints are given in the body's
 * base frame, so they're carried into the figure's own frame through its
 * scale.
 */
export function poseStyledFigure({
  figure,
  build,
  armPose = DEFAULT_ARM_POSE,
  legPose = DEFAULT_LEG_POSE,
}: {
  figure: Object3D
  build: 'male' | 'female'
  armPose?: ArmPose
  legPose?: LegPose
}) {
  const scale = new Vector3(...styledFigureScale({ build }))
  const offset = new Vector3(...styledFigureOffset({ build }))
  // Base frame → the figure's own: a point comes back off the offset and divides by the scale; a direction just divides (then is normalised).
  const pointToFigure = (v: Vector3) => v.clone().sub(offset).divide(scale)
  const toFigure = (v: Vector3) => v.clone().divide(scale)
  figure.updateMatrixWorld(true)
  relaxHands(figure)

  // A touch larger head: friendlier proportions than the pack's heroic ones.
  boneByName(figure, 'Head')?.scale.setScalar(HEAD_SCALE)

  // Each foot as it stands in the rest pose (flat, square to the front), before the legs turn.
  const restFeet = new Map(
    ['foot_l', 'foot_r'].flatMap((name) => {
      const foot = boneByName(figure, name)
      return foot ? [[name, foot.getWorldQuaternion(new Quaternion())] as const] : []
    }),
  )

  for (const name of ['upperarm_l', 'upperarm_r']) {
    const bone = boneByName(figure, name)

    if (!bone) continue

    const side = bone.getWorldPosition(new Vector3()).x < 0 ? 'left' : 'right'
    const frame = armFrame({ side, pose: armPose })
    const own = bone.getWorldPosition(new Vector3())
    const origin = own.lerp(pointToFigure(frame.origin), ARM_JOINT_ALIGN[build])
    aimBone({ figure, bone, dir: toFigure(frame.dir).normalize(), origin })

    // An arm hung on its own (`ArmPose.sides`, a short sleeve that hangs
    // back) follows its sleeve with the upper arm only: the forearm hangs as
    // the other arm's does, so the hand isn't left far behind the body.
    const forearm = boneByName(figure, name.replace('upperarm', 'lowerarm'))
    if (armPose.sides?.[side] && forearm) {
      const shared = armFrame({ side, pose: { ...armPose, sides: undefined } })
      aimBone({ figure, bone: forearm, dir: toFigure(shared.dir).normalize() })
    }
    // In a sleeve to the wrist the forearm keeps the sleeve's line (`ArmPose.longSleeve`).
    if (forearm && !armPose.longSleeve) bendForward({ figure, bone: forearm, angle: ELBOW_BEND })
  }

  for (const name of ['thigh_l', 'thigh_r']) {
    const bone = boneByName(figure, name)
    const calf = bone && firstChildBone(bone)
    const foot = calf && firstChildBone(calf)

    if (!bone || !calf || !foot) continue

    // From the figure's own hip joint to where the procedural leg's ankle is, so the
    // feet stand where every trouser leg was cut to fall (the figure's hips are
    // wider than the procedural body's, so its legs lean in a little, as a person's do).
    const hip = bone.getWorldPosition(new Vector3())
    const side = hip.x < 0 ? 'left' : 'right'
    const frame = legFrame({ side, pose: legPose })
    const ankleAt = pointToFigure(frame.origin.clone().addScaledVector(frame.dir, LEG_LENGTH))
    // Plumb: the ankle under the hip from the side. The procedural ankle is
    // under the procedural hip, which stands ~2.4 cm forward of this figure's,
    // so the feet stood ahead of the hips and the figure read as leaning back.
    ankleAt.z = hip.z + ANKLE_UNDER_HIP
    const toAnkle = ankleAt.sub(hip).normalize()
    // The knee eased a little forward of the hip-to-ankle line (`KNEE_BEND`),
    // the ankle kept on it: a relaxed stance rather than a locked one.
    const thighLength = calf.getWorldPosition(new Vector3()).distanceTo(hip)
    const calfLength = foot.getWorldPosition(new Vector3()).distanceTo(calf.getWorldPosition(new Vector3()))
    const knee = kneeOnBend({ hip, toAnkle, thighLength, calfLength, bend: KNEE_BEND })
    aimBone({ figure, bone, dir: knee.clone().sub(hip).normalize() })
    const ankle = hip.clone().addScaledVector(toAnkle, legReach({ thighLength, calfLength, bend: KNEE_BEND }))
    aimBone({ figure, bone: calf, dir: ankle.sub(calf.getWorldPosition(new Vector3())).normalize() })

    // The foot stands flat as it did at rest, not tipped with the leg, its toes turned a little out.
    const rest = restFeet.get(foot.name)
    if (rest) {
      const out = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (side === 'right' ? 1 : -1) * TOE_OUT)
      setWorldQuaternion(foot, out.multiply(rest.clone()))
      figure.updateMatrixWorld(true)
    }
  }
}

/** The elbow's bend, forward, from straight (radians): a relaxed arm isn't locked (bare, or in a short sleeve). */
export const ELBOW_BEND = 0.06
/** The knee's bend from straight (radians): a relaxed stance, slight. */
export const KNEE_BEND = 0.09
/** The ankle joint's offset forward of the hip joint, seen from the side (figure frame, metres): plumb. */
export const ANKLE_UNDER_HIP = 0
/** Each foot's toes turned out from straight ahead (radians). */
export const TOE_OUT = 0.1

/** Bends a limb bone forward (towards +z) by `angle`, about the axis across it. */
function bendForward({ figure, bone, angle }: { figure: Object3D; bone: Bone; angle: number }) {
  const child = firstChildBone(bone)

  if (!child || !bone.parent) return

  figure.updateMatrixWorld(true)
  const along = child.getWorldPosition(new Vector3()).sub(bone.getWorldPosition(new Vector3())).normalize()
  // Across the limb, so a turn about it swings the far end towards the front.
  const axis = new Vector3().crossVectors(along, new Vector3(0, 0, 1))
  if (axis.lengthSq() < 1e-8) return
  turnBone(bone, new Quaternion().setFromAxisAngle(axis.normalize(), angle))
  figure.updateMatrixWorld(true)
}

/** Hip to ankle, a leg bent `bend` at the knee. */
export function legReach({ thighLength, calfLength, bend }: { thighLength: number; calfLength: number; bend: number }) {
  return Math.sqrt(thighLength ** 2 + calfLength ** 2 + 2 * thighLength * calfLength * Math.cos(bend))
}

/**
 * Where the knee is for a leg bent `bend` at it, the ankle on the line from
 * the hip along `toAnkle`: forward of that line, square to it.
 */
export function kneeOnBend({ hip, toAnkle, thighLength, calfLength, bend }: { hip: Vector3; toAnkle: Vector3; thighLength: number; calfLength: number; bend: number }) {
  const reach = legReach({ thighLength, calfLength, bend })
  const atHip = Math.acos(Math.min(1, (thighLength ** 2 + reach ** 2 - calfLength ** 2) / (2 * thighLength * reach)))
  const forward = new Vector3(0, 0, 1).addScaledVector(toAnkle, -toAnkle.z).normalize()
  return hip.clone().addScaledVector(toAnkle, thighLength * Math.cos(atHip)).addScaledVector(forward, thighLength * Math.sin(atHip))
}

/** The skinned body mesh: the figure's skin (not its hair, brows or eyes). */
function findBody(figure: Object3D) {
  const body = figure.getObjectByName('Body')
  return body instanceof SkinnedMesh ? body : undefined
}

function tagBody(mesh: SkinnedMesh): BodySkin {
  const index = mesh.geometry.getIndex()!
  const skinIndex = mesh.geometry.getAttribute('skinIndex')
  const skinWeight = mesh.geometry.getAttribute('skinWeight')
  const bones = mesh.skeleton.bones
  const bone: Bone[] = []
  const region: SkinRegion[] = []

  for (let i = 0; i < skinIndex.count; i += 1) {
    let best = 0

    for (let k = 1; k < 4; k += 1) {
      if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k
    }

    const b = bones[skinIndex.getComponent(i, best)]
    bone.push(b)
    region.push(skinRegionForBone(b.name))
  }

  const rest = Float32Array.from(mesh.geometry.getAttribute('position').array as ArrayLike<number>)
  return { mesh, fullIndex: Array.from(index.array as ArrayLike<number>), rest, bone, region }
}

/**
 * A posed copy of a loaded styled figure, scaled to the body's base frame,
 * ready to stand where the procedural figure stands.
 */
export function createStyledFigure({
  scene,
  build,
  armPose,
  legPose,
}: {
  scene: Object3D
  build: 'male' | 'female'
  armPose?: ArmPose
  legPose?: LegPose
}): StyledFigure {
  const figure = cloneSkinned(scene)
  poseStyledFigure({ figure, build, armPose, legPose })
  figure.traverse((node) => {
    if (node instanceof Mesh) {
      node.castShadow = true
      node.receiveShadow = true
      // Posed bones carry the skin past the rest pose's bounds.
      node.frustumCulled = false
    }
  })

  const root = new Group()
  root.name = 'avatar-styled'
  root.scale.set(...styledFigureScale({ build }))
  root.position.set(...styledFigureOffset({ build }))
  root.add(figure)
  const body = findBody(figure)

  if (body) {
    // Its own index, as the skin it leaves out is this figure's alone.
    const source = body.geometry
    body.geometry = source.clone()
    // Measured once per loaded model; each figure after takes a copy.
    const eased = SHAPED_SKIN.get(source)
    if (eased) {
      for (const name of SHAPED_ATTRIBUTES) skinArray(body.geometry, name).set(eased[name])
    } else {
      easeShoulders(body)
      easeArmpits(body)
      shapeAnkles(body)
      const copy = (name: (typeof SHAPED_ATTRIBUTES)[number]) => skinArray(body.geometry, name).slice()
      SHAPED_SKIN.set(source, { skinIndex: copy('skinIndex'), skinWeight: copy('skinWeight'), position: copy('position') })
    }
    // The base layer under whatever it wears (`base-layer.ts`).
    body.material = dressBaseLayer({ material: body.material as MeshStandardMaterial, build })
  }

  return { root, body: body ? tagBody(body) : null }
}

/** What the load-time shaping changes: the skin's weights (shoulders, armpits) and its shape (ankles). */
const SHAPED_ATTRIBUTES = ['skinIndex', 'skinWeight', 'position'] as const
type ShapedSkin = Record<(typeof SHAPED_ATTRIBUTES)[number], ArrayLike<number>>

/** A body attribute's array (as loaded: bytes for the bones, floats for the weights and positions). */
function skinArray(geometry: BufferGeometry, name: (typeof SHAPED_ATTRIBUTES)[number]) {
  return geometry.getAttribute(name).array as Uint8Array | Uint16Array | Float32Array
}

/** Each loaded body's skin once `easeShoulders`, `easeArmpits` and `shapeAnkles` have run on a copy of it. */
const SHAPED_SKIN = new WeakMap<BufferGeometry, ShapedSkin>()

/**
 * Passes spreading the hand-over from collarbone to upper arm across the
 * shoulder cap (`easeShoulders`), and how far above the shoulder joint and in
 * from it toward the neck the cap reaches (metres, the figure's own frame).
 */
export const SHOULDER_EASE = { passes: 28, below: 0.03, inward: 0.11 } as const

/**
 * Rounds the shoulder over the top of each arm. The pack's skin hands over
 * from the collarbone to the upper arm in a band a few centimetres wide just
 * outside the shoulder joint; the arm, hung some 70° down from the T-pose at
 * that joint, swung the skin just outside it down and out, and the skin just
 * inside stayed level: a corner on top of the shoulder, with a dip under it,
 * the male's most of all (audit, 14 Dec). Spreading the hand-over across the
 * whole cap (each vertex's upper-arm share, of what it hangs from these two
 * bones, smoothed with its neighbours') turns the cap with the arm by degrees,
 * as a deltoid does. Below the joint (the armpit) and toward the neck it is
 * left as built. The figure's own copy of the weights changes, not the loaded
 * model's.
 */
export function easeShoulders(mesh: SkinnedMesh) {
  const geometry = mesh.geometry
  const position = geometry.getAttribute('position')
  const skinIndex = geometry.getAttribute('skinIndex')
  const skinWeight = geometry.getAttribute('skinWeight') as BufferAttribute
  const index = geometry.getIndex()
  const bones = mesh.skeleton.bones

  if (!index || !position || !skinIndex || !skinWeight) return

  // Weld by position: the mesh's seams split a vertex, and its halves must move alike.
  const { cluster, neighbours, count } = weldClusters({ position, index })

  const joint = new Vector3()
  const bind = new Matrix4()

  for (const side of ['l', 'r'] as const) {
    const clavicle = bones.findIndex((bone) => bone.name === `clavicle_${side}`)
    const upper = bones.findIndex((bone) => bone.name === `upperarm_${side}`)
    if (clavicle < 0 || upper < 0) continue

    // The shoulder joint where the skin was bound, in the geometry's own frame.
    joint.setFromMatrixPosition(bind.copy(mesh.skeleton.boneInverses[upper]).invert()).applyMatrix4(mesh.bindMatrixInverse)
    const out = Math.sign(joint.x) || 1

    // Per cluster: its upper-arm share, and whether it is on the cap (free to change).
    const share = new Float32Array(count).fill(-1)
    const free = new Uint8Array(count)
    for (let i = 0; i < position.count; i += 1) {
      let up = 0
      let clav = 0
      for (let k = 0; k < 4; k += 1) {
        const bone = skinIndex.getComponent(i, k)
        if (bone === upper) up += skinWeight.getComponent(i, k)
        else if (bone === clavicle) clav += skinWeight.getComponent(i, k)
      }
      const c = cluster[i]
      if (up + clav > 1e-3) share[c] = up / (up + clav)
      const onCap = position.getY(i) > joint.y - SHOULDER_EASE.below && (position.getX(i) - joint.x) * out > -SHOULDER_EASE.inward && up + clav > 0.5
      if (onCap) free[c] = 1
    }

    for (let pass = 0; pass < SHOULDER_EASE.passes; pass += 1) {
      const next = Float32Array.from(share)
      for (let c = 0; c < count; c += 1) {
        if (!free[c]) continue
        let total = share[c]
        let count = 1
        for (const n of neighbours[c]) {
          if (share[n] < 0) continue
          total += share[n]
          count += 1
        }
        next[c] = total / count
      }
      share.set(next)
    }

    for (let i = 0; i < position.count; i += 1) {
      const c = cluster[i]
      if (!free[c]) continue
      const slots = [0, 1, 2, 3]
      let upSlot = slots.find((k) => skinIndex.getComponent(i, k) === upper && skinWeight.getComponent(i, k) > 0)
      let clavSlot = slots.find((k) => skinIndex.getComponent(i, k) === clavicle && skinWeight.getComponent(i, k) > 0)
      const pair = (upSlot === undefined ? 0 : skinWeight.getComponent(i, upSlot)) + (clavSlot === undefined ? 0 : skinWeight.getComponent(i, clavSlot))
      // A bone the vertex doesn't hang from yet takes an empty slot (none free: left as it is).
      const empty = slots.filter((k) => k !== upSlot && k !== clavSlot && skinWeight.getComponent(i, k) === 0)
      if (upSlot === undefined) upSlot = empty.shift()
      if (clavSlot === undefined) clavSlot = empty.shift()
      if (upSlot === undefined || clavSlot === undefined) continue
      ;(skinIndex as BufferAttribute).setComponent(i, upSlot, upper)
      ;(skinIndex as BufferAttribute).setComponent(i, clavSlot, clavicle)
      skinWeight.setComponent(i, upSlot, pair * share[c])
      skinWeight.setComponent(i, clavSlot, pair * (1 - share[c]))
    }
  }

  ;(skinIndex as BufferAttribute).needsUpdate = true
  skinWeight.needsUpdate = true
}

/**
 * The armpit's region, below and either side of each shoulder joint (metres,
 * the figure's own frame), and the smoothing passes over it (`easeArmpits`).
 */
export const ARMPIT_EASE = { passes: 4, below: [0.03, 0.1], inward: 0.04, outward: 0.03 } as const

/**
 * Softens the fold at the front and back of each armpit. There the skin hangs
 * from four bones (collarbone, two spine bones, upper arm) and hands over from
 * torso to arm within a centimetre or two; the arm hung 70° down from the
 * T-pose pinched that hand-over into a crease (audit, 15 Dec). Each vertex's
 * whole weighting is averaged with its neighbours' a few times over the
 * region, its edge held, so the hand-over is spread and the skin folds by
 * degrees; each keeps its four strongest bones.
 */
export function easeArmpits(mesh: SkinnedMesh) {
  const geometry = mesh.geometry
  const position = geometry.getAttribute('position')
  const skinIndex = geometry.getAttribute('skinIndex') as BufferAttribute
  const skinWeight = geometry.getAttribute('skinWeight') as BufferAttribute
  const index = geometry.getIndex()
  const bones = mesh.skeleton.bones

  if (!index || !position || !skinIndex || !skinWeight) return

  const { cluster, neighbours, count } = weldClusters({ position, index })
  // Each cluster's weighting, as a sparse map bone → weight (a seam's halves share one).
  const weights: Map<number, number>[] = Array.from({ length: count }, () => new Map())
  for (let i = 0; i < position.count; i += 1) {
    const c = cluster[i]
    if (weights[c].size) continue
    for (let k = 0; k < 4; k += 1) {
      const w = skinWeight.getComponent(i, k)
      if (w > 0) weights[c].set(skinIndex.getComponent(i, k), (weights[c].get(skinIndex.getComponent(i, k)) ?? 0) + w)
    }
  }

  const free = new Uint8Array(count)
  const joint = new Vector3()
  const bind = new Matrix4()
  for (const side of ['l', 'r'] as const) {
    const upper = bones.findIndex((bone) => bone.name === `upperarm_${side}`)
    if (upper < 0) continue
    joint.setFromMatrixPosition(bind.copy(mesh.skeleton.boneInverses[upper]).invert()).applyMatrix4(mesh.bindMatrixInverse)
    const out = Math.sign(joint.x) || 1
    for (let i = 0; i < position.count; i += 1) {
      const drop = joint.y - position.getY(i)
      const across = (position.getX(i) - joint.x) * out
      if (drop > ARMPIT_EASE.below[0] && drop < ARMPIT_EASE.below[1] && across > -ARMPIT_EASE.inward && across < ARMPIT_EASE.outward) free[cluster[i]] = 1
    }
  }

  for (let pass = 0; pass < ARMPIT_EASE.passes; pass += 1) {
    const next = weights.map((w) => w)
    for (let c = 0; c < count; c += 1) {
      if (!free[c]) continue
      const sum = new Map(weights[c])
      for (const n of neighbours[c]) for (const [bone, w] of weights[n]) sum.set(bone, (sum.get(bone) ?? 0) + w)
      const total = [...sum.values()].reduce((a, b) => a + b, 0)
      next[c] = new Map([...sum].map(([bone, w]) => [bone, w / total]))
    }
    for (let c = 0; c < count; c += 1) weights[c] = next[c]
  }

  for (let i = 0; i < position.count; i += 1) {
    const c = cluster[i]
    if (!free[c]) continue
    const top = [...weights[c]].sort((a, b) => b[1] - a[1]).slice(0, 4)
    const total = top.reduce((a, [, w]) => a + w, 0)
    for (let k = 0; k < 4; k += 1) {
      skinIndex.setComponent(i, k, top[k]?.[0] ?? 0)
      skinWeight.setComponent(i, k, top[k] ? top[k][1] / total : 0)
    }
  }

  skinIndex.needsUpdate = true
  skinWeight.needsUpdate = true
}

/**
 * The ankle's shaping (`shapeAnkles`): how much of the leg's half-depth behind
 * its middle, and of its half-width, is taken in at the narrowest (fractions),
 * and the heights above the ankle joint it runs between (metres, the figure's
 * own frame), deepest halfway.
 */
export const ANKLE_SHAPE = { back: 0.3, sides: 0.1, from: 0.015, to: 0.15 } as const

/**
 * Narrows the leg above each heel. The pack's shin ran into the foot as one
 * column, no Achilles tendon, no narrowing (audit, 14 Dec); each ring of skin
 * from just above the ankle joint up the lower calf is taken in behind (and a
 * little at the sides) toward the ring's middle, most halfway up, none at
 * either end, so the heel stands out under a slimmer ankle. The mesh is too
 * coarse there (a ring of 8–16 vertices) for the ankle bones themselves. The
 * figure's own copy of the geometry changes.
 */
export function shapeAnkles(mesh: SkinnedMesh) {
  const geometry = mesh.geometry
  const position = geometry.getAttribute('position') as BufferAttribute
  const skinIndex = geometry.getAttribute('skinIndex')
  const skinWeight = geometry.getAttribute('skinWeight')
  const bones = mesh.skeleton.bones

  if (!position || !skinIndex || !skinWeight) return

  const joint = new Vector3()
  const bind = new Matrix4()
  const { from, to } = ANKLE_SHAPE

  for (const side of ['l', 'r'] as const) {
    const calf = bones.findIndex((bone) => bone.name === `calf_${side}`)
    const foot = bones.findIndex((bone) => bone.name === `foot_${side}`)
    if (calf < 0 || foot < 0) continue
    joint.setFromMatrixPosition(bind.copy(mesh.skeleton.boneInverses[foot]).invert()).applyMatrix4(mesh.bindMatrixInverse)

    // The lower leg's skin above this ankle (hung mostly from its calf and foot).
    const leg: number[] = []
    for (let i = 0; i < position.count; i += 1) {
      const h = position.getY(i) - joint.y
      if (h < from - 0.015 || h > to + 0.015 || Math.abs(position.getX(i) - joint.x) > 0.1) continue
      let w = 0
      for (let k = 0; k < 4; k += 1) {
        const bone = skinIndex.getComponent(i, k)
        if (bone === calf || bone === foot) w += skinWeight.getComponent(i, k)
      }
      if (w >= 0.5) leg.push(i)
    }

    const moved: [number, number, number][] = []
    for (const i of leg) {
      const h = position.getY(i) - joint.y
      if (h <= from || h >= to) continue
      // This vertex's ring: the leg's skin within a centimetre of its height; its middle, between the extremes.
      let x0 = Infinity
      let x1 = -Infinity
      let z0 = Infinity
      let z1 = -Infinity
      for (const j of leg) {
        if (Math.abs(position.getY(j) - position.getY(i)) > 0.01) continue
        x0 = Math.min(x0, position.getX(j))
        x1 = Math.max(x1, position.getX(j))
        z0 = Math.min(z0, position.getZ(j))
        z1 = Math.max(z1, position.getZ(j))
      }
      const amount = 0.5 - 0.5 * Math.cos((2 * Math.PI * (h - from)) / (to - from))
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      const dz = position.getZ(i) - cz
      const x = cx + (position.getX(i) - cx) * (1 - ANKLE_SHAPE.sides * amount)
      const z = dz < 0 ? cz + dz * (1 - ANKLE_SHAPE.back * amount) : position.getZ(i)
      moved.push([i, x, z])
    }
    // Rings are read from the shape as built, then moved together.
    for (const [i, x, z] of moved) {
      position.setX(i, x)
      position.setZ(i, z)
    }
  }

  position.needsUpdate = true
}

/** Welds a mesh's vertices by position (its seams split a vertex), with each weld's neighbours. */
function weldClusters({ position, index }: { position: BufferAttribute | InterleavedBufferAttribute; index: BufferAttribute }) {
  const key = new Map<string, number>()
  const cluster = new Int32Array(position.count)
  for (let i = 0; i < position.count; i += 1) {
    const k = `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`
    if (!key.has(k)) key.set(k, key.size)
    cluster[i] = key.get(k)!
  }
  const neighbours: Set<number>[] = Array.from({ length: key.size }, () => new Set())
  for (let t = 0; t + 2 < index.count; t += 3) {
    const corners = [cluster[index.getX(t)], cluster[index.getX(t + 1)], cluster[index.getX(t + 2)]]
    for (const a of corners) for (const b of corners) if (a !== b) neighbours[a].add(b)
  }
  return { cluster, neighbours, count: key.size }
}

/** The pelvis to the head: the axis the torso's skin is measured from. */
function spineAxis(figure: Object3D) {
  const pelvis = boneByName(figure, 'pelvis')
  const head = boneByName(figure, 'Head')
  return pelvis && head ? [pelvis.getWorldPosition(new Vector3()), head.getWorldPosition(new Vector3())] : null
}

/** The closest point to `p` on a→b; with `openStart`, on the line through a→b before a too. */
function closestOnSegment(p: Vector3, a: Vector3, b: Vector3, target: Vector3, openStart = false) {
  const ab = tmpB.copy(b).sub(a)
  const t = Math.min(1, Math.max(openStart ? -Infinity : 0, tmpA.copy(p).sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-12)))
  return target.copy(a).addScaledVector(ab, t)
}

/** Every cloth triangle under `garment`, in world space (9 floats each). */
export function clothTriangles(garment: Object3D) {
  const out: number[] = []
  const v = new Vector3()

  garment.updateMatrixWorld(true)
  garment.traverseVisible((node) => {
    if (!(node instanceof Mesh) || node instanceof SkinnedMesh) {
      return
    }

    const position = node.geometry.getAttribute('position')
    const index = node.geometry.getIndex()

    if (!position) {
      return
    }

    const count = index ? index.count : position.count

    for (let k = 0; k < count - (count % 3); k += 1) {
      const vertex = index ? index.getX(k) : k
      v.fromBufferAttribute(position, vertex).applyMatrix4(node.matrixWorld)
      out.push(v.x, v.y, v.z)
    }
  })

  return new Float32Array(out)
}

/**
 * Leaves out the skin the cloth wraps (`avatar-cover.ts`): the body draws
 * only triangles with a corner showing. `hideLimbs` leaves the arms and
 * hands out whatever the cloth (a jacket worn over the shoulders, its sleeves
 * empty: `ArmPose.covered`). `bareAbove` keeps the neck of a figure the cloth
 * was draped on: the collar already lies on its skin, and leaving triangles
 * out there frayed the neckline. Returns how many triangles were left out.
 */
export function coverSkin({
  figure,
  cloth,
  hideLimbs = false,
  bareAbove = Infinity,
}: {
  figure: StyledFigure
  cloth: Float32Array
  hideLimbs?: boolean
  /** Skin higher than this (the room's metres) is drawn as it is, whatever lies over it. */
  bareAbove?: number
}) {
  const body = figure.body

  if (!body) {
    return 0
  }

  const { mesh, bone, region, fullIndex } = body
  const count = bone.length
  const positions = new Float32Array(count * 3)
  const axes = new Float32Array(count * 3)
  const hideable = new Uint8Array(count)
  const v = new Vector3()
  const axis = new Vector3()

  // Measured from the skin as built, not as the last cover sank it.
  ;(mesh.geometry.getAttribute('position').array as Float32Array).set(body.rest)
  figure.root.updateMatrixWorld(true)
  mesh.skeleton.update()
  const spine = spineAxis(figure.root)
  const segments = new Map<Bone, [Vector3, Vector3] | null>()

  for (let i = 0; i < count; i += 1) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)
    positions.set([v.x, v.y, v.z], i * 3)

    let segment: [Vector3, Vector3] | null = null

    if (region[i] === 'torso') {
      segment = spine as [Vector3, Vector3] | null
    } else if (region[i] === 'arm' || region[i] === 'leg' || region[i] === 'hand' || region[i] === 'foot') {
      // A hand too, along its own bones, to measure how much of it is in its
      // sleeve (`wholeHands`; Runway's specks, beta 7 Dec), and a foot, how
      // much of it is under a skirt's hem.
      if (!segments.has(bone[i])) {
        const child = firstChildBone(bone[i])
        segments.set(bone[i], child ? [bone[i].getWorldPosition(new Vector3()), child.getWorldPosition(new Vector3())] : null)
      }

      segment = segments.get(bone[i]) ?? null
    }

    if (segment && v.y < bareAbove) {
      // A thigh's skin above its hip joint (the groin, the front of the hip) is
      // measured square to the thigh: from the joint, its rays tilted up into a
      // top's hem above it, and the skin below the hem was left out, opening
      // holes onto the cloth's inside (beta audit, 10 Dec: the hoodie's hem).
      closestOnSegment(v, segment[0], segment[1], axis, region[i] === 'leg' && /^thigh_/.test(bone[i].name))
      axes.set([axis.x, axis.y, axis.z], i * 3)
      hideable[i] = 1
    }
  }

  const normals = skinNormals({ positions, index: fullIndex })
  // Along the normal only on the torso: an arm's deltoid lies over a narrow armhole's edge, bare.
  const underReach = Float32Array.from(region, (entry) => (entry === 'torso' ? POKE_REACH : 0))
  // An arm pokes through a tight sleeve by a little; cloth deeper in it than
  // that is an armhole's edge passing under its bare skin. The torso may poke
  // deep (a garment cut for the procedural body, shallower than the figure).
  const pokeLimit = Float32Array.from(region, (entry) => (entry === 'torso' ? Infinity : entry === 'leg' ? LEG_POKE_LIMIT : LIMB_POKE_LIMIT))
  // Round an arm (or a hand in its cuff, a foot under a hem), a sleeve's width; round the torso, its own.
  const enclosureReach = Float32Array.from(region, (entry) =>
    entry === 'arm' || entry === 'leg' || entry === 'hand' || entry === 'foot' ? ARM_ENCLOSURE : entry === 'torso' ? TORSO_ENCLOSURE : 0,
  )
  const { covered, depth } = skinCover({ positions, normals, underReach, pokeLimit, enclosureReach, axes, hideable, cloth })
  // A hand or foot is only measured (`wholeHands`): sunk where it crosses the
  // cloth, a hand by a trouser leg would come out in stripes.
  const inHand = new Uint8Array(count)
  for (let i = 0; i < count; i += 1) {
    if (region[i] !== 'hand' && region[i] !== 'foot') continue
    inHand[i] = covered[i] || depth[i] > 0 ? 1 : 0
    covered[i] = 0
    depth[i] = 0
    hideable[i] = 0
  }

  if (hideLimbs) {
    for (let i = 0; i < count; i += 1) {
      if (region[i] === 'arm' || region[i] === 'hand') covered[i] = 1
    }
  }

  const neighbours = skinNeighbours(body)
  const sink = sinkDepths({ depth, hideable, neighbours })
  sinkCovered({ body, sink, positions, axes })

  // Skin still poking out once sunk (a figure's shoulder above a sleeve's
  // head, further out than it can sink) is left out: the cloth it pokes
  // through lies under it. An arm's only where that cloth goes all round it
  // (a sleeve): at an armhole's edge, leaving it out would open a hole.
  const sunk = new Float32Array(count * 3)
  const shoulderSkin = Uint8Array.from(hideable)
  for (let i = 0; i < count; i += 1) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)
    sunk.set([v.x, v.y, v.z], i * 3)
    if (sink[i] <= 0) hideable[i] = 0
  }
  // Along the normal on an arm and leg too, now: a deltoid above a sleeve's
  // head, or a thigh just over a hem, has the cloth just under it.
  const stillReach = Float32Array.from(region, (entry) => (entry === 'torso' || entry === 'arm' ? STILL_REACH : entry === 'leg' ? POKE_REACH : 0))
  const still = skinCover({ positions: sunk, normals, underReach: stillReach, pokeLimit, enclosureReach, axes, hideable, cloth })
  // Only on a side with a sleeve: over a bare shoulder (a vest, a slip) the
  // cloth under the skin is a strap's or an armhole's edge, and the skin stays.
  const sleeved = sleevedSides({ root: figure.root, cloth })
  const poking = new Uint8Array(count)
  // Skin just under a sleeved shoulder's cloth goes too: the cloth hides it,
  // but a hairline gap along the shoulder seam would show it.
  const hit = clothProbe(cloth)
  const { height, halfWidth } = shoulderJoints(figure.root)
  const top = height - SHOULDER_BAND
  const ankle = Math.max(...['foot_l', 'foot_r'].map((name) => boneByName(figure.root, name)?.getWorldPosition(new Vector3()).y ?? -Infinity))
  for (let i = 0; i < count; i += 1) {
    // A calf still poking out of a trouser leg (or a skirt) that goes all round it.
    if (region[i] === 'leg') {
      if (still.depth[i] > 0) {
        // Its whole triangles go, so no thin spike of it is left; by a trouser
        // hem at the ankle, by the usual rule only (one corner under the cloth,
        // one out, and that edge stays), not to notch the hem.
        if (sunk[i * 3 + 1] > ankle + HEM_CLEARANCE) poking[i] = 1
        else covered[i] = 1
      } else if (!covered[i] && shoulderSkin[i] && sunk[i * 3 + 1] > ankle + HEM_CLEARANCE) {
        // Under a hairline gap along a seam down the leg, the straight-out ray
        // sees out through it: one slanted round the leg each way finds the cloth.
        const o = i * 3
        const across = Math.hypot(normals[o], normals[o + 2])
        if (across > 1e-3) {
          const tx = -normals[o + 2] / across
          const tz = normals[o] / across
          const slant = SEAM_REACH * 0.6
          poking[i] = [1, -1].some(
            (side) => hit([sunk[o], sunk[o + 1], sunk[o + 2]], [normals[o] * SEAM_REACH + tx * slant * side, normals[o + 1] * SEAM_REACH, normals[o + 2] * SEAM_REACH + tz * slant * side]) >= 0,
          )
            ? 1
            : 0
        }
      }
      continue
    }
    if (!sleeved[positions[i * 3] >= 0 ? 'l' : 'r']) continue
    if (still.depth[i] > 0) {
      poking[i] = 1
      continue
    }
    // Out along the shoulder, away from the neckline (whose collar stands just off the neck).
    if (!shoulderSkin[i] || (region[i] !== 'torso' && region[i] !== 'arm') || sunk[i * 3 + 1] < top || Math.abs(sunk[i * 3]) < halfWidth * 0.38 || /^neck/.test(bone[i].name)) continue
    const o = i * 3
    if (hit([sunk[o], sunk[o + 1], sunk[o + 2]], [normals[o] * SEAM_REACH, normals[o + 1] * SEAM_REACH, normals[o + 2] * SEAM_REACH]) >= 0) poking[i] = 1
  }
  for (let i = 0; i < count; i += 1) if (poking[i]) covered[i] = 1
  // Close a crack one vertex wide in what the cloth covers (under a hairline
  // gap along a garment's seam, the wrap test sees out through the gap).
  const closed = Uint8Array.from(covered)
  for (let i = 0; i < count; i += 1) {
    if (covered[i] || !shoulderSkin[i] || neighbours[i].length === 0) continue
    const around = neighbours[i].filter((n) => covered[n]).length
    if (around >= neighbours[i].length * CRACK_SHARE) closed[i] = 1
  }
  covered.set(closed)
  const sides = bone.map((entry) => (/_l$/.test(entry.name) ? 'l' : 'r') as 'l' | 'r')
  wholeHands({ region, side: sides, inside: inHand, covered })
  wholeHands({ region, side: sides, inside: inHand, covered, part: 'foot' })
  // A triangle with any corner still poking goes too, so no sliver of it is left at the edge,
  // but for one across a sleeve's or a top's hem (`hemTriangle`): without it, a notch.
  const drawn = uncoveredIndex({ index: fullIndex, covered })
  const kept: number[] = []
  for (let t = 0; t + 2 < drawn.length; t += 3) {
    const corners = [drawn[t], drawn[t + 1], drawn[t + 2]]
    if (!corners.some((corner) => poking[corner]) || hemTriangle({ corners, poking, covered, region, height: (i) => sunk[i * 3 + 1], through: still.depth })) kept.push(...corners)
  }
  drawIndex(body, kept)
  // Under a bodice the base layer's top loses its sides, which only showed through the armhole.
  coverBaseTop({ material: mesh.material, rest: body.rest, covered })
  return (fullIndex.length - kept.length) / 3
}

/**
 * Which of the figure's upper arms (`_l` is at +x) a sleeve goes round: cloth
 * outside, in front of and behind the arm a third of the way down it.
 */
function sleevedSides({ root, cloth }: { root: Object3D; cloth: Float32Array }) {
  const hit = clothProbe(cloth)
  const result = { l: false, r: false }

  for (const side of ['l', 'r'] as const) {
    const shoulder = boneByName(root, `upperarm_${side}`)
    const elbow = boneByName(root, `lowerarm_${side}`)
    if (!shoulder || !elbow) continue

    const a = shoulder.getWorldPosition(new Vector3())
    const b = elbow.getWorldPosition(new Vector3())
    const along = b.clone().sub(a).normalize()
    const at = a.clone().lerp(b, 0.33)
    const out = new Vector3().crossVectors(along, new Vector3(0, 0, 1)).normalize()
    // Away from the body: +x for the left arm.
    if (Math.sign(out.x) !== (side === 'l' ? 1 : -1)) out.negate()
    const other = new Vector3().crossVectors(along, out).normalize()
    // Out from the body, in front and behind (in, toward the armpit, slips under the sleeve's seam).
    const sides = [out, other, other.clone().negate()]

    result[side] = sides.every(({ x, y, z }) => hit([at.x, at.y, at.z], [x * ARM_ENCLOSURE, y * ARM_ENCLOSURE, z * ARM_ENCLOSURE]) >= 0)
  }

  return result
}

/**
 * A hand with at least this share of its skin inside its sleeve goes whole.
 * Measured (beta, 7 Dec): the mixed outfit's long cuffs hold 49–60% of each
 * hand; any other sleeve at most 21% (the tailored suit's, the hoodie's).
 */
export const HAND_HIDDEN_SHARE = 0.4

/**
 * A foot with at least this share of its skin under the cloth goes whole: a
 * floor-length skirt's hem. Measured (14 Dec, both figures): the gown holds
 * 31–36% of each foot; the trousers' hems 5–7%; anything else none.
 */
export const FOOT_HIDDEN_SHARE = 0.2

/**
 * A hand is drawn whole or left out whole: a hand in a cuff cut long, over
 * the knuckles (the mixed outfit's shirt), pokes through the cuff in specks,
 * and leaving out just the skin that pokes leaves fingertips that read as
 * specks too. One mostly inside its sleeve (`inside`, `HAND_HIDDEN_SHARE`)
 * goes; any other stays, all of it, unless it was left out already (a jacket
 * worn over the shoulders, its sleeves empty). A hand's `side` is its bones'
 * (`_l`, `_r`). With `part: 'foot'`, the same for each foot
 * (`FOOT_HIDDEN_SHARE`): the toes of a foot standing flat under a column
 * gown's hem came through its front in specks (audit, 14 Dec).
 */
export function wholeHands({
  region,
  side,
  inside,
  covered,
  part = 'hand',
}: {
  region: readonly SkinRegion[]
  side: readonly ('l' | 'r')[]
  inside: Uint8Array
  covered: Uint8Array
  part?: 'hand' | 'foot'
}) {
  const share = part === 'hand' ? HAND_HIDDEN_SHARE : FOOT_HIDDEN_SHARE

  for (const hand of ['l', 'r'] as const) {
    let total = 0
    let within = 0

    for (let i = 0; i < region.length; i += 1) {
      if (region[i] !== part || side[i] !== hand) continue
      total += 1
      if (inside[i] || covered[i]) within += 1
    }

    if (total === 0) continue
    const hidden = within >= total * share ? 1 : 0

    for (let i = 0; i < region.length; i += 1) {
      if (region[i] === part && side[i] === hand) covered[i] = hidden
    }
  }
}

/**
 * Whether an arm's triangle with a corner poking through its sleeve is kept:
 * one that crosses the sleeve's hem, from a corner the cloth leaves bare
 * below every poking one. The low-poly arm's triangles are long; left out,
 * one opened a white notch onto the sleeve's inside, just below its hem, on
 * every figure (beta audit, 10 Dec). Kept, what crosses the hem is the arm
 * going on into its sleeve. Over a shoulder (bare skin above the poking
 * corner, not below) it still goes. The same below a top's hem, across the
 * hips and thighs (a leg's triangle, or one from the torso into the leg): the
 * thigh poking through a vest's or tee's hem opened notches onto the back's
 * inside below the front hem (audit, 15 Dec). On the hips, one crossing a
 * waistband from bare skin above it is kept too: left out, the skin over the
 * trousers' waistband ended in teeth onto their inside. Only where what
 * pokes lies under the cloth (found by the seam probe, `through` 0): a thigh
 * through a trouser leg or a skirt (2–3.5 cm out, under the suit's shorts)
 * would show on the cloth, so that triangle still goes.
 */
export function hemTriangle({
  corners,
  poking,
  covered,
  region,
  height,
  through,
}: {
  corners: readonly number[]
  poking: ArrayLike<number>
  covered: ArrayLike<number>
  region: readonly SkinRegion[]
  /** Each vertex's height, posed (metres). */
  height: (vertex: number) => number
  /** How far each vertex pokes out through the cloth (metres); 0 under it. */
  through?: ArrayLike<number>
}) {
  const arm = corners.every((corner) => region[corner] === 'arm')
  const hips = corners.every((corner) => region[corner] === 'leg' || region[corner] === 'torso') && corners.some((corner) => region[corner] === 'leg')
  if (!arm && !hips) return false
  const pokes = corners.filter((corner) => poking[corner])
  if (hips && through && pokes.some((corner) => through[corner] > 0)) return false
  const lowest = Math.min(...pokes.map(height))
  const highest = Math.max(...pokes.map(height))
  const bare = corners.filter((corner) => !poking[corner] && !covered[corner])
  // Below a hem; on the hips, above a waistband too (bare skin above the hips poking under it).
  return bare.some((corner) => height(corner) < lowest || (hips && height(corner) > highest))
}

/** The deepest a limb's skin pokes through its sleeve or trouser leg (metres). */
export const LIMB_POKE_LIMIT = 0.025
/** How far round an arm or leg, and round the torso, cloth is looked for to call it enclosed (metres). */
const ARM_ENCLOSURE = 0.15
/** Under a sleeved shoulder, cloth this far in along the skin's normal means the skin is over it (metres). */
const STILL_REACH = 0.12
/** Skin this close under a sleeved shoulder's cloth, along its normal, is left out (metres). */
const SEAM_REACH = 0.05
/** How far below the shoulder joints that reaches (metres). */
const SHOULDER_BAND = 0.1
/** Above the ankles by this much, a calf poking out of a trouser leg goes with its whole triangles (metres). */
const HEM_CLEARANCE = 0.04
/** Uncovered skin with this share of its neighbours covered is in a crack, and goes too. */
const CRACK_SHARE = 0.75

/** The height (world) of the figure's lower shoulder joint, and how far out (x) they are. */
function shoulderJoints(root: Object3D) {
  const joints = ['upperarm_l', 'upperarm_r'].map((name) => boneByName(root, name)?.getWorldPosition(new Vector3()) ?? new Vector3(0, Infinity, 0))
  return { height: Math.min(joints[0].y, joints[1].y), halfWidth: Math.abs(joints[0].x - joints[1].x) / 2 }
}
const TORSO_ENCLOSURE = 0.32
/** A leg pokes further through a trouser leg cut straight past its knee and calf (and has no armhole's edge under it). */
export const LEG_POKE_LIMIT = 0.08

/** No skin sinks further than this (metres): it would come out through the other side. */
const MAX_SINK = 0.11
/** Passes smoothing the sink between neighbours. */
const SINK_SMOOTHING = 3

/** Area-weighted vertex normals of the posed skin, welded by position (the mesh's seams). */
export function skinNormals({ positions, index }: { positions: Float32Array; index: ArrayLike<number> }) {
  const count = positions.length / 3
  const key = new Map<string, number>()
  const cluster = new Int32Array(count)

  for (let i = 0; i < count; i += 1) {
    const k = Array.from(positions.subarray(i * 3, i * 3 + 3), (x) => x.toFixed(4)).join()
    if (!key.has(k)) key.set(k, key.size)
    cluster[i] = key.get(k)!
  }

  const sum = new Float64Array(key.size * 3)

  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = index[t] * 3
    const b = index[t + 1] * 3
    const c = index[t + 2] * 3
    const ux = positions[b] - positions[a]
    const uy = positions[b + 1] - positions[a + 1]
    const uz = positions[b + 2] - positions[a + 2]
    const vx = positions[c] - positions[a]
    const vy = positions[c + 1] - positions[a + 1]
    const vz = positions[c + 2] - positions[a + 2]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]

    for (const v of [index[t], index[t + 1], index[t + 2]]) {
      sum[cluster[v] * 3] += n[0]
      sum[cluster[v] * 3 + 1] += n[1]
      sum[cluster[v] * 3 + 2] += n[2]
    }
  }

  const normals = new Float32Array(count * 3)

  for (let i = 0; i < count; i += 1) {
    const k = cluster[i] * 3
    const length = Math.hypot(sum[k], sum[k + 1], sum[k + 2]) || 1
    normals[i * 3] = sum[k] / length
    normals[i * 3 + 1] = sum[k + 1] / length
    normals[i * 3 + 2] = sum[k + 2] / length
  }

  return normals
}

/** How far the sink spreads round skin that poked through: each ring keeps this much of the last. */
export const SINK_TAPER = [0.9, 0.75, 0.55, 0.35, 0.15] as const

/** Each vertex's neighbours along the skin's edges. */
function skinNeighbours(body: BodySkin) {
  if (body.neighbours) return body.neighbours

  const lists: number[][] = Array.from({ length: body.bone.length }, () => [])
  const index = body.fullIndex

  for (let t = 0; t + 2 < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]]

    for (const a of corners) {
      for (const b of corners) {
        if (a !== b && !lists[a].includes(b)) lists[a].push(b)
      }
    }
  }

  body.neighbours = lists
  return lists
}

/**
 * How far each vertex sinks: skin that poked out through the cloth to just
 * behind it (`depth`), and a few rings of skin round it a tapering share of
 * that (`SINK_TAPER`), so the skin dips in under the cloth's edge rather
 * than crossing it in jagged teeth. Skin under loose cloth doesn't move.
 */
export function sinkDepths({ depth, hideable, neighbours }: { depth: Float32Array; hideable: Uint8Array; neighbours: readonly (readonly number[])[] }) {
  const sink = Float32Array.from(depth)

  for (const share of SINK_TAPER) {
    const next = Float32Array.from(sink)

    for (let i = 0; i < sink.length; i += 1) {
      if (!hideable[i] || depth[i] > 0) continue

      let most = 0

      for (const n of neighbours[i]) most = Math.max(most, sink[n])

      next[i] = Math.max(sink[i], most * share)
    }

    sink.set(next)
  }

  // Then smoothed, so neighbours sink alike: an uneven sink folds the skin.
  for (let pass = 0; pass < SINK_SMOOTHING; pass += 1) {
    const next = Float32Array.from(sink)

    for (let i = 0; i < sink.length; i += 1) {
      if (!hideable[i] || neighbours[i].length === 0) continue

      let total = sink[i]

      for (const n of neighbours[i]) total += sink[n]

      // Only ever deeper: skin that poked must still end up behind the cloth.
      next[i] = Math.max(sink[i], total / (neighbours[i].length + 1))
    }

    sink.set(next)
  }

  return sink
}

/**
 * Sinks the skin in toward its axis by `sinkDepths`, moved in the skin's rest
 * frame through each vertex's own bones.
 */
function sinkCovered({ body, sink, positions, axes }: { body: BodySkin; sink: Float32Array; positions: Float32Array; axes: Float32Array }) {
  const { mesh, rest } = body
  const attribute = mesh.geometry.getAttribute('position') as BufferAttribute
  const array = attribute.array as Float32Array
  array.set(rest)
  const skinIndex = mesh.geometry.getAttribute('skinIndex')
  const skinWeight = mesh.geometry.getAttribute('skinWeight')
  const { bones, boneInverses } = mesh.skeleton
  const blend = new Matrix4()
  const part = new Matrix4()
  const toWorld = new Matrix4()
  const linear = new Matrix3()
  const move = new Vector3()

  for (let i = 0; i < sink.length; i += 1) {
    if (sink[i] <= 0) continue

    // Straight in toward its axis, never past most of the way to it (it would
    // come out the other side). Along the skin's normal instead, a breast's
    // side slides across under the cloth, not in behind it.
    move.set(axes[i * 3] - positions[i * 3], axes[i * 3 + 1] - positions[i * 3 + 1], axes[i * 3 + 2] - positions[i * 3 + 2])
    const reach = move.length()
    if (reach < 1e-6) continue
    move.multiplyScalar(Math.min(sink[i], MAX_SINK, reach * 0.7) / reach)
    blend.elements.fill(0)

    for (let k = 0; k < 4; k += 1) {
      const weight = skinWeight.getComponent(i, k)
      if (weight === 0) continue
      const b = skinIndex.getComponent(i, k)
      part.multiplyMatrices(bones[b].matrixWorld, boneInverses[b])
      for (let e = 0; e < 16; e += 1) blend.elements[e] += part.elements[e] * weight
    }

    // world = matrixWorld · bindMatrixInverse · blend · bindMatrix · rest
    toWorld.copy(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(blend).multiply(mesh.bindMatrix)
    linear.setFromMatrix4(toWorld).invert()
    move.applyMatrix3(linear)
    array[i * 3] += move.x
    array[i * 3 + 1] += move.y
    array[i * 3 + 2] += move.z
  }

  attribute.needsUpdate = true
}

/** Draws the whole skin again (nothing worn, or the cover not yet measured). */
export function uncoverSkin({ figure }: { figure: StyledFigure }) {
  const body = figure.body

  if (!body) return

  const attribute = body.mesh.geometry.getAttribute('position') as BufferAttribute
  ;(attribute.array as Float32Array).set(body.rest)
  attribute.needsUpdate = true

  drawIndex(body, body.fullIndex)
  coverBaseTop({ material: body.mesh.material, rest: body.rest, covered: null })
}

function drawIndex(body: BodySkin, index: ArrayLike<number>) {
  body.mesh.geometry.setIndex(new BufferAttribute(body.bone.length > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1))
}
