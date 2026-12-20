import { Vector3 } from 'three'

import { ARM_LENGTH, ARM_RADIUS, ARM_START, armFrame, type ArmPose, type AvatarMeasurements, BASE_CHEST_CM, BASE_HEIGHT_CM, DEFAULT_LEG_POSE, LEG_LENGTH, LEG_RADIUS, type LegPose } from './avatar-geometry'
import { SIZE_CHART, DEFAULT_FIT_SIZE, type FitSize } from './fit-estimate'
import type { FitPart } from './garment-fit'

/**
 * A ready model worn at its own size (client, 19 Dec: "the result remains
 * identical regardless of the selected body size").
 *
 * The mount scales a model with the figure, so every figure wore the same
 * fit. This takes that scale back where cloth hangs free, in the body's
 * frame: below the armpits, and down each sleeve and leg, the cloth keeps
 * the garment's own girth and length, whoever wears it, so it stands off a
 * slim figure and sits close on a broad one. What a garment hangs from
 * stays the figure's: the collar, shoulders and armholes, or a waistband.
 *
 * Each point moves away from (or towards) the limb it is round, the torso,
 * an arm or a leg, shared smoothly between them by how near each is, so no
 * seam opens and it needs no names for the model's pieces. Towards a limb
 * it never arrives: layers keep their order and stay outside the skin.
 */

/** Just under the armpits, in the body's frame (`fitGarment`'s band starts here too). */
const ARMPIT_Y = 1.34
/** From the top of the free cloth, its own size comes in over this far, metres. */
const EASE_IN = 0.12
/** Below a waistband, or down a `fitted` bodice, it comes in over this far instead: sooner, the cloth swelled out at the belly. */
const FITTED_EASE_IN = 0.45
/** A garment whose top is lower than this hangs from the waist: its band stays on the figure. */
const WAIST_HUNG = 1.2
/** Limbs share cloth whose distances from them differ by about this, metres. */
const SHARE = 0.04
/** How late cloth drawn in starts to hold off the skin: 1 halves every move that would just touch; higher presses layers together more. */
const HOLD_OFF = 1.1
/**
 * The most a garment is drawn in, of its girth on the figure. A size far
 * too small can't be shown: pressed onto the body, its layers would crumple.
 * It is drawn this close, and the room it lacks is kept (`roomLacking`), so
 * the fit still says tight.
 */
const LEAST_GIRTH = 0.87
/** The torso as an upright tube, half its width and depth, metres on the base body. */
const TORSO = { x: 0.165, z: 0.115 } as const

/** The seat hands over to the thighs slowly: below the crotch a drop counts this much of a distance out. Counted whole, close trousers folded across the thigh. */
const SEAT_FADE = 0.25

type Limb = { origin: Vector3; dir: Vector3; length: number; radius: number }

/** How much bigger round a size is than the one the models are drawn in (M). */
export function sizeGirth({ size }: { size: FitSize }) {
  return SIZE_CHART[size].chest / SIZE_CHART[DEFAULT_FIT_SIZE].chest
}

/** How far a point (the body's frame) is from the torso's tube, its lower end at `crotch`. */
function torsoDistance({ x, y, z, crotch }: { x: number; y: number; z: number; crotch: number }) {
  const r = Math.hypot(x / TORSO.x, z / TORSO.z)
  return Math.hypot(Math.max(0, (r - 1) * Math.min(TORSO.x, TORSO.z)), Math.max(0, crotch - y) * SEAT_FADE)
}

/** The arms as `armPose` hangs them. */
function armLimbs({ armPose }: { armPose?: ArmPose }): Limb[] {
  return (['left', 'right'] as const).map((side) => {
    const { origin, dir } = armFrame({ side, pose: armPose })
    return { origin, dir, length: ARM_START + ARM_LENGTH, radius: ARM_RADIUS * (armPose?.girth ?? 1) }
  })
}

/** Out from a limb's middle line to a point, and how far that is from its surface. */
function fromLimb({ x, y, z, limb }: { x: number; y: number; z: number; limb: Limb }) {
  const [ox, oy, oz] = [x - limb.origin.x, y - limb.origin.y, z - limb.origin.z]
  const along = Math.max(0, Math.min(limb.length, ox * limb.dir.x + oy * limb.dir.y + oz * limb.dir.z))
  const radial = [ox - limb.dir.x * along, oy - limb.dir.y * along, oz - limb.dir.z * along] as const
  return { radial, distance: Math.max(0, Math.hypot(...radial) - limb.radius) }
}

const armsOf = new WeakMap<ArmPose, Limb[]>()

/** Whether cloth at a point (the body's frame) is round an arm rather than the torso: a sleeve, below its shoulder seam. */
export function onArm({ x, y, z, armPose }: { x: number; y: number; z: number; armPose: ArmPose }) {
  let arms = armsOf.get(armPose)

  if (!arms) {
    arms = armLimbs({ armPose })
    armsOf.set(armPose, arms)
  }

  const torso = torsoDistance({ x, y, z, crotch: DEFAULT_LEG_POSE.crotch })
  return y < ARMPIT_Y + 0.08 && arms.some((limb) => fromLimb({ x, y, z, limb }).distance < torso)
}

const lacking = new WeakMap<ArrayLike<number>, Float32Array>()

/** How much further in each point of a worn garment would be at its real size, metres on the base body: drawn there it would be inside the figure. Keyed by the positions `fitGarment` gave. */
export function roomLacking(positions: ArrayLike<number>) {
  return lacking.get(positions) ?? null
}

/** Hands `roomLacking` on to a copy of the same points. */
export function keepRoomLacking({ from, to }: { from: ArrayLike<number>; to: ArrayLike<number> }) {
  const short = lacking.get(from)
  if (short) lacking.set(to, short)
}

export function wearTrueSize({
  measurements,
  parts,
  size = DEFAULT_FIT_SIZE,
  lift = 0,
  armPose,
  legPose = DEFAULT_LEG_POSE,
  fitted = false,
}: {
  measurements: AvatarMeasurements
  parts: readonly FitPart[]
  size?: FitSize
  /** How far the parts' frame stands above the body's (`modelShoulderLift`). */
  lift?: number
  armPose?: ArmPose
  legPose?: LegPose
  /** Cut close through the bodice (`isFittedModel`): its room comes in slowly, down to the skirt. */
  fitted?: boolean
}): Float32Array[] {
  // In the body's frame everything is later scaled by these: undone here, it comes out its own size.
  const girth = sizeGirth({ size }) / (measurements.chest / BASE_CHEST_CM)
  const length = 1 / (measurements.height / BASE_HEIGHT_CM)
  let top = -Infinity

  for (const { positions } of parts) {
    for (let at = 1; at < positions.length; at += 3) top = Math.max(top, positions[at]! - lift)
  }

  const waistHung = top < WAIST_HUNG
  const from = waistHung ? top : ARMPIT_Y
  const easeIn = waistHung || fitted ? FITTED_EASE_IN : EASE_IN
  const legs: Limb[] = [-1, 1].map((sign) => ({
    origin: new Vector3(sign * 0.078, legPose.crotch + 0.1, 0),
    dir: new Vector3(sign * Math.sin(legPose.spread), -Math.cos(legPose.spread), 0),
    length: LEG_LENGTH,
    radius: LEG_RADIUS * legPose.girth,
  }))
  const limbs = [...armLimbs({ armPose }), ...legs]
  const grow = girth - 1
  const drawn = Math.max(girth, LEAST_GIRTH) - 1

  return parts.map(({ positions: given }) => {
    const out = Float32Array.from(given as ArrayLike<number>)
    const short = new Float32Array(out.length / 3)
    lacking.set(out, short)

    for (let at = 0; at < out.length; at += 3) {
      const [x, y, z] = [out[at]!, out[at + 1]! - lift, out[at + 2]!]

      if (y >= from) {
        continue
      }

      const t = Math.min(1, (from - y) / easeIn)
      const free = t * t * (3 - 2 * t)
      // The torso: an ellipse about the body's middle, ending at the crotch.
      const torso = torsoDistance({ x, y, z, crotch: legPose.crotch })
      let nearest = torso
      const near = limbs.map((limb) => {
        const { radial, distance } = fromLimb({ x, y, z, limb })
        nearest = Math.min(nearest, distance)
        return { distance, radial }
      })
      // Softly the nearest: cloth between an arm and the side takes some of each.
      let weight = Math.exp((nearest - torso) / SHARE)
      let [dx, dz] = [x * weight, z * weight]

      for (const { distance, radial } of near) {
        const w = Math.exp((nearest - distance) / SHARE)
        weight += w
        dx += radial[0] * w
        dz += radial[2] * w
      }

      let move = (drawn * free) / weight

      // Towards the skin, never onto it: all of the way while there is room, then less and less.
      if (move < 0) {
        const wanted = -move * Math.hypot(dx, dz)
        move *= nearest / ((nearest ** HOLD_OFF + wanted ** HOLD_OFF) ** (1 / HOLD_OFF) || 1)
      }

      short[at / 3] = Math.max(0, (move - (grow * free) / weight) * Math.hypot(dx, dz))
      out[at] = x + dx * move
      out[at + 2] = z + dz * move
      out[at + 1] = from - (from - y) * (1 + (length - 1) * free) + lift
    }

    return out
  })
}
