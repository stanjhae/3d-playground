import {
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three'

import { SLEEVE_PIVOT, WORN_SLEEVE_DROP } from './tee-geometry'

export type AvatarMeasurements = {
  height: number
  chest: number
  waist: number
  /** Hip girth; absent, the hips follow the waist as before. */
  hip?: number
  /** Male and female mannequins differ in shoulders, bust and hips. */
  build?: 'male' | 'female' | 'neutral'
}

const BASE_HEIGHT_CM = 180
const BASE_CHEST_CM = 102
const BASE_WAIST_CM = 80

/**
 * The mannequin is modelled at BASE measurements in the tee's own frame
 * (tee-geometry.ts), lifted so the tee's shoulder pivot meets the
 * mannequin's shoulder. Measurements then scale the mannequin and the
 * garment by the same factors, so they cannot drift apart per preset.
 */
const GARMENT_LIFT = 0.28
const SHOULDER_Y = SLEEVE_PIVOT.y + GARMENT_LIFT
/** Arms hang a little inside the worn sleeves' drop. */
const ARM_DROP = WORN_SLEEVE_DROP - 0.08
/** Torso depth stays inside the tee's shallowest ring (the back of the waist). */
const TORSO_DEPTH = 0.34

function skinMaterial() {
  return new MeshStandardMaterial({
    color: '#c4a07a',
    roughness: 0.72,
    metalness: 0.02,
  })
}

function part({
  name,
  geometry,
  material,
}: {
  name: string
  geometry: BufferGeometry
  material: MeshStandardMaterial
}) {
  const mesh = new Mesh(geometry, material)
  mesh.name = name
  mesh.castShadow = true
  return mesh
}

/**
 * How an arm hangs from its shoulder. The house pose hangs it down through
 * the procedural tee's sleeve; a real model's sleeves hang at their own
 * angle, so the arm follows each model's (`MODEL_ARM_POSE`).
 */
export type ArmPose = {
  /** Out from straight down, in the body's front plane (radians). */
  drop: number
  /** Forward (+) or back (−) out of that plane (radians). */
  swing: number
  /** The shoulder joint, out (+) or in (−) from the tee's sleeve pivot (metres). */
  out: number
  /** The shoulder joint, forward (+) or back (−) of the body's middle (metres). */
  forward: number
  /** The arm's thickness against the house arm's (a slim sleeve takes a slimmer arm). */
  girth: number
}

export const DEFAULT_ARM_POSE: ArmPose = Object.freeze({ drop: ARM_DROP, swing: 0, out: 0, forward: 0, girth: 1 })

/** The house arm's radius, in the body's frame at base measurements. */
export const ARM_RADIUS = 0.042
/** The arm runs from this far down from its pivot (so its cap stays inside the sleeve) ... */
export const ARM_START = 0.05
/** ... for this long. */
export const ARM_LENGTH = 0.5

/**
 * One arm's frame, in the body's own frame at base measurements: the
 * shoulder pivot, the way down the arm, and two directions square to it
 * (`out`, away from the body; `forward`, towards the wearer's front).
 */
export function armFrame({ side, pose = DEFAULT_ARM_POSE }: { side: 'left' | 'right'; pose?: ArmPose }) {
  const sign = side === 'left' ? -1 : 1
  const origin = new Vector3(sign * (SLEEVE_PIVOT.x + pose.out), SHOULDER_Y, pose.forward)
  const dir = new Vector3(sign * Math.sin(pose.drop) * Math.cos(pose.swing), -Math.cos(pose.drop) * Math.cos(pose.swing), Math.sin(pose.swing))
  const out = new Vector3(sign, 0, 0).addScaledVector(dir, -dir.x * sign).normalize()
  const forward = new Vector3().crossVectors(out, dir)
  if (forward.z < 0) forward.negate()
  return { origin, dir, out, forward }
}

const ARM_UP = new Vector3(0, 1, 0)

function buildArm({
  side,
  material,
  pose,
}: {
  side: 'left' | 'right'
  material: MeshStandardMaterial
  pose: ArmPose
}) {
  const { origin, dir } = armFrame({ side, pose })

  const arm = part({
    name: `avatar-arm-${side}`,
    geometry: new CapsuleGeometry(ARM_RADIUS * pose.girth, ARM_LENGTH, 4, 10),
    material,
  })
  // The capsule runs along its y: turn it to point up the arm.
  arm.quaternion.setFromUnitVectors(ARM_UP, dir.clone().negate())
  arm.position.copy(origin).addScaledVector(dir, ARM_START + ARM_LENGTH / 2)

  const hand = part({
    name: `avatar-hand-${side}`,
    geometry: new SphereGeometry(0.05, 12, 10),
    material,
  })
  hand.scale.set(0.8, 1.2, 0.6)
  hand.position.copy(origin).addScaledVector(dir, ARM_START + ARM_LENGTH + 0.08)

  return [arm, hand]
}

/**
 * Procedural mannequin used when avatar GLBs are missing: a neutral
 * standing pose, arms down through the worn tee's sleeves.
 * Scaled from height / chest / waist centimeters.
 */
export function createProceduralAvatar({
  measurements,
  armPose = DEFAULT_ARM_POSE,
}: {
  measurements: AvatarMeasurements
  /** How the arms hang (`modelArmPose`): the house pose unless a real model's sleeves say otherwise. */
  armPose?: ArmPose
}) {
  const heightScale = measurements.height / BASE_HEIGHT_CM
  const chestScale = measurements.chest / BASE_CHEST_CM
  const waistScale = measurements.waist / BASE_WAIST_CM
  const material = skinMaterial()
  const root = new Group()
  root.name = 'avatar-root'

  const legLeft = part({
    name: 'avatar-leg-left',
    geometry: new CapsuleGeometry(0.056, 0.74, 4, 10),
    material,
  })
  legLeft.position.set(-0.078, 0.47, 0)
  const legRight = legLeft.clone()
  legRight.name = 'avatar-leg-right'
  legRight.position.x = 0.078

  const hips = part({
    name: 'avatar-hips',
    geometry: new CapsuleGeometry(0.15, 0.12, 6, 16),
    material,
  })
  hips.position.set(0, 0.92, 0)
  // Hips follow the waist; the shared root scale already carries the chest.
  const build = measurements.build ?? 'neutral'
  const hipScale = measurements.hip ? measurements.hip / (BASE_WAIST_CM * 1.22) : waistScale
  const hipRatio = hipScale / chestScale
  hips.scale.set(hipRatio, 1, TORSO_DEPTH * hipRatio)

  const torso = part({
    name: 'avatar-torso',
    geometry: new CapsuleGeometry(0.17, 0.3, 6, 16),
    material,
  })
  torso.position.set(0, 1.17, 0)
  torso.scale.z = TORSO_DEPTH
  // A female torso narrows to the waist; a male one stays broad through it.
  torso.scale.x = build === 'female' ? 0.9 : build === 'male' ? 1.04 : 1

  const shoulders = part({
    name: 'avatar-shoulders',
    geometry: new CapsuleGeometry(0.045, 0.26, 4, 10),
    material,
  })
  shoulders.rotation.z = Math.PI / 2
  shoulders.position.set(0, SHOULDER_Y - 0.035, 0)
  shoulders.scale.z = 0.9
  // Rotated a quarter turn, so the capsule's length (its y) is the shoulder width.
  shoulders.scale.y = build === 'female' ? 0.86 : build === 'male' ? 1.08 : 1
  // Kept inside the tee's chest rings so the cloth still covers it.
  const bust =
    build === 'female'
      ? ([-1, 1] as const).map((side) => {
          const mesh = part({ name: `avatar-bust-${side < 0 ? 'left' : 'right'}`, geometry: new SphereGeometry(0.06, 14, 10), material })
          mesh.scale.set(1, 0.85, 0.55)
          mesh.position.set(side * 0.068, 1.27, 0.03)
          return mesh
        })
      : []

  const neck = part({
    name: 'avatar-neck',
    geometry: new CylinderGeometry(0.046, 0.05, 0.18, 14),
    material,
  })
  neck.position.set(0, 1.53, 0)

  const head = part({
    name: 'avatar-head',
    geometry: new SphereGeometry(0.105, 18, 14),
    material,
  })
  head.scale.set(0.95, 1.15, 1)
  head.position.set(0, 1.72, 0.01)

  root.add(
    legLeft,
    legRight,
    hips,
    torso,
    shoulders,
    ...bust,
    neck,
    head,
    ...buildArm({ side: 'left', material, pose: armPose }),
    ...buildArm({ side: 'right', material, pose: armPose }),
  )
  root.scale.set(chestScale, heightScale, chestScale)

  return {
    root,
    heightScale,
    garment: {
      position: [0, GARMENT_LIFT * heightScale, GARMENT_MOUNT.forward * chestScale] as [
        number,
        number,
        number,
      ],
      scale: [chestScale, heightScale, chestScale] as [number, number, number],
    },
    shoulderY: SHOULDER_Y * heightScale,
  }
}

export function disposeAvatarGroup({
  group,
}: {
  group: Group
}) {
  group.traverse((object) => {
    if (!(object instanceof Mesh)) {
      return
    }

    object.geometry.dispose()

    const material = object.material

    if (Array.isArray(material)) {
      for (const entry of material) {
        entry.dispose()
      }
      return
    }

    material.dispose()
  })
}

export function scaleAvatarGroup({
  group,
  measurements,
}: {
  group: Group
  measurements: AvatarMeasurements
}) {
  const heightScale = measurements.height / BASE_HEIGHT_CM
  const chestScale = measurements.chest / BASE_CHEST_CM
  group.scale.set(
    (chestScale + measurements.waist / BASE_WAIST_CM) / 2,
    heightScale,
    chestScale,
  )
}

/** Where the avatar's garment mount sits in the body's own frame: lifted, a hair forward. */
export const GARMENT_MOUNT = { lift: GARMENT_LIFT, forward: 0.004 } as const

/**
 * How far each real model's own frame stands above the body's, in metres
 * (the body at base measurements; the mount scales it with each preset).
 *
 * Models drawn from a pattern (`scripts/bake-pattern-glb.mjs`) were draped
 * on this very body. Models brought in from a download
 * (`scripts/build-template.mjs`) were stood with their top at 1.65 m
 * (`scripts/ingest-garment.py`), whatever that top is (a collar, a strap,
 * a hood), so their shoulders came out 10–20 cm above the body's (about
 * 15 cm on average, beta audit Dec 2026). With sleeves that hardly shows:
 * the sleeves already sit on the arms and hold the garment up, as they
 * would on a person. Without them (the slip's straps, the overall's bib,
 * the gown's halter) the straps floated over the mannequin's shoulders.
 *
 * Each number is measured, not tuned: lower the model until its cloth
 * first meets the body, on the shoulder's ridge (over the middle of each
 * shoulder, |x| 12.5–15.5 cm) or on the top of an arm (down its first
 * 12 cm), whichever comes first, and stop `SHOULDER_CLEARANCE` short of
 * it. A model that already rests on the body (every one with sleeves)
 * isn't listed. avatars.test.ts measures every model again and checks
 * these, and that the neckline and the waist land where they should.
 */
export const MODEL_SHOULDER_LIFT: Readonly<Record<string, number>> = Object.freeze({
  '/models/slip.glb': 0.194,
  '/models/overall.glb': 0.179,
  '/models/garment-print.glb': 0.184,
  '/models/mixed.glb': 0.136,
  '/models/dress.glb': 0.022,
})

/** The cloth's top stands this far off the body's shoulder (its thickness and a little ease). */
export const SHOULDER_CLEARANCE = 0.008

/** How far a model's frame stands above the body's (0 for a model draped on it, or unknown). */
export function modelShoulderLift({ modelSrc }: { modelSrc?: string | null }) {
  return (modelSrc ? MODEL_SHOULDER_LIFT[modelSrc] : undefined) ?? 0
}

/**
 * Seats a real garment model on the avatar. Every template model is in the
 * mannequin's own scale (floor at y = 0, metres), so the seat cancels the
 * mount's lift (which is there for the procedural tee, drawn in its own
 * frame) and drops the model by its measured `MODEL_SHOULDER_LIFT`, so it
 * rests on the body's shoulders or arms. The mount's scale is the body's (chest
 * across, height up), so the garment grows and shrinks with each preset
 * exactly as the body does.
 *
 * It used to scale the model to the procedural tee's height, which made
 * the tee 39% too big (hem mid-thigh, collar above the neck); then it
 * seated every model as it was, which left the strapped ones floating.
 */
export function realGarmentSeat({ modelSrc }: { modelSrc?: string | null } = {}): {
  position: [number, number, number]
  scale: number
} {
  return { position: [0, -GARMENT_MOUNT.lift - modelShoulderLift({ modelSrc }), -GARMENT_MOUNT.forward], scale: 1 }
}

/**
 * How the mannequin's arms hang in each real model's sleeves.
 *
 * The house arm hangs out 19° from straight down, through the procedural
 * tee's sleeve. The downloaded models' long sleeves hang nearly straight
 * down, a little forward, so the house arm poked out of the coat's, the
 * suits' and the shirt's sleeves (founder, Dec 2026). Each pose here is
 * measured, not tuned (`sleeve-measure.ts`): the arm is turned and its
 * shoulder joint moved until it sits as deep inside the sleeve as it can,
 * from below the armpit to above the cuff, and slimmed only where a sleeve
 * is cut narrower than the house arm. A model that isn't listed (the tee,
 * which the try-on fit eases round the arm; the pattern-drawn models,
 * draped on this very arm; the sleeveless ones) keeps the house pose.
 * avatars.test.ts measures every model again and checks no arm shows
 * through a sleeve.
 */
export const MODEL_ARM_POSE: Readonly<Record<string, ArmPose>> = Object.freeze({
  '/models/coat.glb': Object.freeze({ drop: 0.103, swing: 0.13, out: -0.03, forward: -0.034, girth: 0.9 }),
  '/models/tailored.glb': Object.freeze({ drop: 0.052, swing: 0.118, out: -0.005, forward: -0.041, girth: 0.95 }),
  '/models/mixed.glb': Object.freeze({ drop: 0.027, swing: 0.044, out: -0.02, forward: -0.031, girth: 0.8 }),
  '/models/hoodie.glb': Object.freeze({ drop: 0.128, swing: 0.136, out: 0, forward: 0.01, girth: 1 }),
})

/** How the arms hang for a model (the house pose for the procedural tee, or a model not listed). */
export function modelArmPose({ modelSrc }: { modelSrc?: string | null }): ArmPose {
  return (modelSrc ? MODEL_ARM_POSE[modelSrc] : undefined) ?? DEFAULT_ARM_POSE
}
