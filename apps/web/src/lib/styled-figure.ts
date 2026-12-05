import {
  type Bone,
  BufferAttribute,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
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
import { POKE_REACH, skinCover, uncoveredIndex } from './avatar-cover'

/**
 * The styled figures (`public/models/avatars`, `scripts/build-avatars.mjs`)
 * stand in their own frame: real metres, floor at 0, facing +z, T-pose rest.
 * This is the size each was drawn at, measured from the built model (girth
 * round the chest under the arms, and standing height), so each is scaled to
 * the body's base frame (`BASE_*_CM`) and then, with the procedural figure
 * and the garment, to each preset.
 */
export const STYLED_FIGURE_SIZE: Readonly<Record<'male' | 'female', { chestCm: number; heightCm: number; standsBackCm: number }>> = Object.freeze({
  // `standsBackCm`: the pack's figures stand with their spine and legs a few
  // centimetres behind z = 0 (the pelvis at z −4.3 cm), where the procedural
  // body, and every garment cut for it, is centred.
  male: Object.freeze({ chestCm: 104, heightCm: 181, standsBackCm: 3 }),
  female: Object.freeze({ chestCm: 97, heightCm: 177, standsBackCm: 3 }),
})

/**
 * Front to back, the figures are drawn this much slimmer than their width
 * would have them: the garments drawn from patterns were draped on the
 * procedural body, which is far shallower than a person, and a shop
 * mannequin is slim through the body anyway.
 */
export const STYLED_FIGURE_DEPTH = 0.86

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
export type SkinRegion = 'torso' | 'arm' | 'leg' | 'hand' | 'kept'

/** Which region a bone's skin is in (bone names as the Quaternius rig has them). */
export function skinRegionForBone(name: string): SkinRegion {
  if (/^(upperarm|lowerarm)_/.test(name)) return 'arm'
  if (/^(hand|index|middle|ring|pinky|thumb)_/.test(name)) return 'hand'
  if (/^(thigh|calf)_/.test(name)) return 'leg'
  if (/^(root|pelvis|spine_\d+|clavicle_|neck_)/.test(name)) return 'torso'
  // The head and feet always show.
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

function boneByName(root: Object3D, name: string) {
  let found: Bone | undefined

  root.traverse((node) => {
    if (!found && (node as Bone).isBone && node.name === name) {
      found = node as Bone
    }
  })

  return found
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
  const turn = new Quaternion().setFromUnitVectors(current, dir.clone().normalize())
  const world = bone.getWorldQuaternion(tmpQ)
  const parent = bone.parent.getWorldQuaternion(tmpQ2)
  bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)))
  figure.updateMatrixWorld(true)
}

/**
 * How far each arm's joint is moved to the shoulder pivot the garments are
 * cut for (0 keeps the figure's own shoulder, 1 meets the pivot). The male
 * figure's shoulder is within a few millimetres of it; the female figure's is
 * narrower than the garments' pivot, and meeting it fully would square her
 * shoulders, so it goes most of the way.
 */
export const ARM_JOINT_ALIGN: Readonly<Record<'male' | 'female', number>> = Object.freeze({ male: 1, female: 0.75 })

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
    const turn = new Quaternion().setFromAxisAngle(z, -side * FINGER_CURL)
    const world = bone.getWorldQuaternion(tmpQ)
    const parent = bone.parent.getWorldQuaternion(tmpQ2)
    bone.quaternion.copy(parent.invert().multiply(turn.multiply(world)))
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

  for (const name of ['upperarm_l', 'upperarm_r']) {
    const bone = boneByName(figure, name)

    if (!bone) continue

    const side = bone.getWorldPosition(new Vector3()).x < 0 ? 'left' : 'right'
    const frame = armFrame({ side, pose: armPose })
    const own = bone.getWorldPosition(new Vector3())
    const origin = own.lerp(pointToFigure(frame.origin), ARM_JOINT_ALIGN[build])
    aimBone({ figure, bone, dir: toFigure(frame.dir).normalize(), origin })
  }

  for (const name of ['thigh_l', 'thigh_r']) {
    const bone = boneByName(figure, name)

    if (!bone) continue

    // From the figure's own hip joint to where the procedural leg's ankle is, so the
    // feet stand where every trouser leg was cut to fall (the figure's hips are
    // wider than the procedural body's, so its legs lean in a little, as a person's do).
    const hip = bone.getWorldPosition(new Vector3())
    const side = hip.x < 0 ? 'left' : 'right'
    const frame = legFrame({ side, pose: legPose })
    const ankle = pointToFigure(frame.origin.clone().addScaledVector(frame.dir, LEG_LENGTH))
    aimBone({ figure, bone, dir: ankle.sub(hip).normalize() })
  }
}

/** The skinned body mesh: the figure's skin (not its hair, brows or eyes). */
function findBody(figure: Object3D) {
  let body: SkinnedMesh | undefined

  figure.traverse((node) => {
    if (!body && node instanceof SkinnedMesh && node.name === 'Body') {
      body = node
    }
  })

  return body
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
    body.geometry = body.geometry.clone()
  }

  return { root, body: body ? tagBody(body) : null }
}

/** The pelvis to the head: the axis the torso's skin is measured from. */
function spineAxis(figure: Object3D) {
  const pelvis = boneByName(figure, 'pelvis')
  const head = boneByName(figure, 'Head')
  return pelvis && head ? [pelvis.getWorldPosition(new Vector3()), head.getWorldPosition(new Vector3())] : null
}

function closestOnSegment(p: Vector3, a: Vector3, b: Vector3, target: Vector3) {
  const ab = tmpB.copy(b).sub(a)
  const t = Math.min(1, Math.max(0, tmpA.copy(p).sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-12)))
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
 * empty: `ArmPose.covered`). Returns how many triangles were left out.
 */
export function coverSkin({ figure, cloth, hideLimbs = false }: { figure: StyledFigure; cloth: Float32Array; hideLimbs?: boolean }) {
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
    } else if (region[i] === 'arm' || region[i] === 'leg') {
      if (!segments.has(bone[i])) {
        const child = firstChildBone(bone[i])
        segments.set(bone[i], child ? [bone[i].getWorldPosition(new Vector3()), child.getWorldPosition(new Vector3())] : null)
      }

      segment = segments.get(bone[i]) ?? null
    }

    if (segment) {
      closestOnSegment(v, segment[0], segment[1], axis)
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
  const { covered, depth } = skinCover({ positions, normals, underReach, pokeLimit, axes, hideable, cloth })

  if (hideLimbs) {
    for (let i = 0; i < count; i += 1) {
      if (region[i] === 'arm' || region[i] === 'hand') covered[i] = 1
    }
  }

  const neighbours = skinNeighbours(body)
  const sink = sinkDepths({ depth, hideable, neighbours })
  sinkCovered({ body, sink, positions, axes })
  const kept = uncoveredIndex({ index: fullIndex, covered })
  mesh.geometry.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(kept) : new Uint16Array(kept), 1))
  return (fullIndex.length - kept.length) / 3
}

/** The deepest a limb's skin pokes through its sleeve or trouser leg (metres). */
export const LIMB_POKE_LIMIT = 0.025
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
    const k = `${positions[i * 3].toFixed(4)},${positions[i * 3 + 1].toFixed(4)},${positions[i * 3 + 2].toFixed(4)}`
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

  const count = body.bone.length
  body.mesh.geometry.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(body.fullIndex) : new Uint16Array(body.fullIndex), 1))
}
