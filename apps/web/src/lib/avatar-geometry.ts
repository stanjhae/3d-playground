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

export const BASE_HEIGHT_CM = 180
export const BASE_CHEST_CM = 102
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
  /**
   * The garment hangs over the arm, its sleeves empty (a jacket worn over
   * the shoulders): the arm and hand aren't drawn, as a shop mannequin
   * shows such a jacket, rather than poking through it.
   */
  covered?: boolean
  /**
   * The sleeve runs to the wrist, and the arm is measured into it straight:
   * the styled figure's forearm keeps that line rather than bending a little
   * at the elbow (`poseStyledFigure`), which drew the hand half out of a cuff
   * cut long.
   */
  longSleeve?: boolean
  /**
   * One arm hung otherwise than the other, for a model whose sleeves aren't
   * mirror images (the real tee's right sleeve hangs back: `MODEL_ARM_POSE`).
   * `left` is the arm at −x (`avatar-arm-left`, the wearer's right).
   */
  sides?: Readonly<Partial<Record<'left' | 'right', Readonly<Partial<Pick<ArmPose, 'drop' | 'swing' | 'out' | 'forward'>>>>>>
}

export const DEFAULT_ARM_POSE: ArmPose = Object.freeze({ drop: ARM_DROP, swing: 0, out: 0, forward: 0, girth: 1 })

/** One arm's own pose: the pose, with that side's own hang if it has one. */
export function sideArmPose({ side, pose }: { side: 'left' | 'right'; pose: ArmPose }): ArmPose {
  const own = pose.sides?.[side]
  return own ? { ...pose, ...own } : pose
}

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
export function armFrame({ side, pose: given = DEFAULT_ARM_POSE }: { side: 'left' | 'right'; pose?: ArmPose }) {
  const pose = sideArmPose({ side, pose: given })
  const sign = side === 'left' ? -1 : 1
  const origin = new Vector3(sign * (SLEEVE_PIVOT.x + pose.out), SHOULDER_Y, pose.forward)
  const dir = new Vector3(sign * Math.sin(pose.drop) * Math.cos(pose.swing), -Math.cos(pose.drop) * Math.cos(pose.swing), Math.sin(pose.swing))
  const out = new Vector3(sign, 0, 0).addScaledVector(dir, -dir.x * sign).normalize()
  const forward = new Vector3().crossVectors(out, dir)
  if (forward.z < 0) forward.negate()
  return { origin, dir, out, forward }
}

const CAPSULE_UP = new Vector3(0, 1, 0)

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
  arm.quaternion.setFromUnitVectors(CAPSULE_UP, dir.clone().negate())
  arm.position.copy(origin).addScaledVector(dir, ARM_START + ARM_LENGTH / 2)
  // A covered arm is still there for whatever measures the body (the fit map), just not drawn.
  arm.visible = !pose.covered

  const hand = part({
    name: `avatar-hand-${side}`,
    geometry: new SphereGeometry(0.05, 12, 10),
    material,
  })
  hand.scale.set(0.8, 1.2, 0.6)
  hand.position.copy(origin).addScaledVector(dir, ARM_START + ARM_LENGTH + 0.08)
  hand.visible = !pose.covered

  return [arm, hand]
}

/** The hips: a capsule this round, standing this tall in its middle, ... */
const HIPS_RADIUS = 0.15
const HIPS_HALF = 0.06
/** ... its middle at this height. */
const HIPS_Y = 0.92
/** The house figure's crotch: the hips' round bottom, between the legs. */
export const HOUSE_CROTCH = HIPS_Y - HIPS_HALF - HIPS_RADIUS

/**
 * How the legs stand from the hips, and the seat between them. The house
 * legs stand straight down, a hip's width apart, under a low round seat; a
 * real model's trouser legs may fall a little apart and its seat be cut
 * higher, so the legs follow each model's (`MODEL_LEG_POSE`).
 */
export type LegPose = {
  /** Out from straight down, in the body's front plane, turning at the house hip joint (radians). */
  spread: number
  /** The leg's thickness against the house leg's (a slim trouser leg takes a slimmer leg). */
  girth: number
  /** The hips' lowest point, between the legs (metres): the hips are squashed up to it, their top kept. */
  crotch: number
}

export const DEFAULT_LEG_POSE: LegPose = Object.freeze({ spread: 0, girth: 1, crotch: HOUSE_CROTCH })

/** The house leg's radius, in the body's frame at base measurements. */
export const LEG_RADIUS = 0.056
/** The hip joint: this far out from the body's middle ... */
export const LEG_X = 0.078
/** ... at this height, inside the hips, where the leg's straight part starts ... */
export const LEG_TOP = 0.84
/** ... for this long (to the ankle; the capsule's round end is the foot). */
export const LEG_LENGTH = 0.74

/**
 * One leg's frame, in the body's own frame at base measurements: the hip
 * joint, the way down the leg, and two directions square to it (`out`,
 * away from the body; `forward`, towards the wearer's front), as
 * `armFrame` gives an arm's.
 */
export function legFrame({ side, pose = DEFAULT_LEG_POSE }: { side: 'left' | 'right'; pose?: LegPose }) {
  const sign = side === 'left' ? -1 : 1
  const origin = new Vector3(sign * LEG_X, LEG_TOP, 0)
  const dir = new Vector3(sign * Math.sin(pose.spread), -Math.cos(pose.spread), 0)
  const out = new Vector3(Math.cos(pose.spread) * sign, Math.sin(pose.spread), 0)
  const forward = new Vector3(0, 0, 1)
  return { origin, dir, out, forward }
}

function buildLeg({ side, material, pose }: { side: 'left' | 'right'; material: MeshStandardMaterial; pose: LegPose }) {
  const { origin, dir } = legFrame({ side, pose })
  const leg = part({
    name: `avatar-leg-${side}`,
    geometry: new CapsuleGeometry(LEG_RADIUS * pose.girth, LEG_LENGTH, 4, 10),
    material,
  })
  // The capsule runs along its y: turn it to point up the leg.
  leg.quaternion.setFromUnitVectors(CAPSULE_UP, dir.clone().negate())
  leg.position.copy(origin).addScaledVector(dir, LEG_LENGTH / 2)
  return leg
}

/**
 * Procedural mannequin used when avatar GLBs are missing: a neutral
 * standing pose, arms down through the worn tee's sleeves.
 * Scaled from height / chest / waist centimeters.
 */
export function createProceduralAvatar({
  measurements,
  armPose = DEFAULT_ARM_POSE,
  legPose = DEFAULT_LEG_POSE,
}: {
  measurements: AvatarMeasurements
  /** How the arms hang (`modelArmPose`): the house pose unless a real model's sleeves say otherwise. */
  armPose?: ArmPose
  /** How the legs stand (`modelLegPose`): the house pose unless a real model's trouser legs say otherwise. */
  legPose?: LegPose
}) {
  const heightScale = measurements.height / BASE_HEIGHT_CM
  const chestScale = measurements.chest / BASE_CHEST_CM
  const waistScale = measurements.waist / BASE_WAIST_CM
  const material = skinMaterial()
  const root = new Group()
  root.name = 'avatar-root'

  const legLeft = buildLeg({ side: 'left', material, pose: legPose })
  const legRight = buildLeg({ side: 'right', material, pose: legPose })

  const hips = part({
    name: 'avatar-hips',
    geometry: new CapsuleGeometry(HIPS_RADIUS, HIPS_HALF * 2, 6, 16),
    material,
  })
  // A seat cut higher than the house one draws the hips up from below: squashed
  // to reach down only to the pose's crotch, the top where it was (inside the torso).
  const hipsTop = HIPS_Y + HIPS_HALF + HIPS_RADIUS
  const hipsHeight = (hipsTop - legPose.crotch) / (hipsTop - HOUSE_CROTCH)
  hips.position.set(0, hipsTop - (HIPS_HALF + HIPS_RADIUS) * hipsHeight, 0)
  // Hips follow the waist; the shared root scale already carries the chest.
  const build = measurements.build ?? 'neutral'
  const hipScale = measurements.hip ? measurements.hip / (BASE_WAIST_CM * 1.22) : waistScale
  const hipRatio = hipScale / chestScale
  hips.scale.set(hipRatio, hipsHeight, TORSO_DEPTH * hipRatio)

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
  '/models/slip-v2.glb': 0.194,
  '/models/overall.glb': 0.179,
  '/models/overall-v2.glb': 0.179,
  '/models/garment-print.glb': 0.184,
  '/models/garment-print-v2.glb': 0.184,
  '/models/mixed.glb': 0.136,
  '/models/mixed-v2.glb': 0.136,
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

/** The real tee's arms (`MODEL_ARM_POSE`): every version is the one drape. */
const REAL_TEE_ARM_POSE: ArmPose = Object.freeze({
  drop: 0.2,
  swing: 0,
  out: -0.015,
  forward: 0,
  girth: 1,
  sides: Object.freeze({ left: Object.freeze({ swing: -0.22, forward: -0.05 }) }),
})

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
 * is cut narrower than the house arm. A model that isn't listed (the
 * procedural tee; the pattern-drawn models, draped on this very arm; the
 * sleeveless ones) keeps the house pose. avatars.test.ts measures every
 * model again and checks no arm shows through a sleeve.
 *
 * The real tee (every version: one drape) was left to the try-on fit, which
 * eases a sleeve round the arm in it, but its sleeves aren't mirror images:
 * the right one (−x, `left` here) hangs back, its middle 5–8 cm behind the
 * house arm, so that arm came out through the front of the sleeve and the
 * side of the body panel on every figure (beta audit, 10 Dec, P0-3), and
 * the fit, pushing the sleeve off an arm outside it, collapsed it. Both
 * sleeves hang closer in than the house arm; the right one's arm also
 * swings back from a shoulder joint 5 cm back (`sides`). The sleeve is short:
 * on the styled figure only the upper arm follows it, the forearm hanging as
 * the other's (`poseStyledFigure`).
 *
 * The shorts suit's jacket is worn over the shoulders, its sleeves hanging
 * empty (one tucked into a pocket), and it was draped tight to the body:
 * no pose puts an arm in a sleeve, and none keeps one under the jacket
 * (the best measured still showed through it along a sixth of the arm,
 * the right arm out of its back the whole way down). So the arms are
 * `covered`: they hang straight down under the jacket, and neither they
 * nor the hands are drawn, as a shop mannequin wears a jacket over its
 * shoulders.
 *
 * The long sleeves (the coat, the tailored suit, the mixed outfit's shirt, the
 * hoodie) are marked `longSleeve`: the styled figure's forearm stays on the
 * line it was measured to, unbent.
 */
export const MODEL_ARM_POSE: Readonly<Record<string, ArmPose>> = Object.freeze({
  '/models/tee-real.glb': REAL_TEE_ARM_POSE,
  '/models/tee-real-v5.glb': REAL_TEE_ARM_POSE,
  '/models/tee-real-v6.glb': REAL_TEE_ARM_POSE,
  '/models/tee-real-v7.glb': REAL_TEE_ARM_POSE,
  // The same model, its sleeves' print phased from the body (tee @8).
  '/models/tee-real-v8.glb': REAL_TEE_ARM_POSE,
  '/models/coat.glb': Object.freeze({ drop: 0.103, swing: 0.13, out: -0.03, forward: -0.034, girth: 0.9, longSleeve: true }),
  // The same model, its print wrapped (coat @2).
  '/models/coat-v2.glb': Object.freeze({ drop: 0.103, swing: 0.13, out: -0.03, forward: -0.034, girth: 0.9, longSleeve: true }),
  '/models/tailored.glb': Object.freeze({ drop: 0.052, swing: 0.118, out: -0.005, forward: -0.041, girth: 0.95, longSleeve: true }),
  // The same model, its print wrapped (tailored @2).
  '/models/tailored-v2.glb': Object.freeze({ drop: 0.052, swing: 0.118, out: -0.005, forward: -0.041, girth: 0.95, longSleeve: true }),
  '/models/mixed.glb': Object.freeze({ drop: 0.027, swing: 0.044, out: -0.02, forward: -0.031, girth: 0.8, longSleeve: true }),
  // The same model, its print wrapped (mixed @2).
  '/models/mixed-v2.glb': Object.freeze({ drop: 0.027, swing: 0.044, out: -0.02, forward: -0.031, girth: 0.8, longSleeve: true }),
  '/models/hoodie.glb': Object.freeze({ drop: 0.128, swing: 0.136, out: 0, forward: 0.01, girth: 1, longSleeve: true }),
  // The same model, its print wrapped (hoodie @2).
  '/models/hoodie-v2.glb': Object.freeze({ drop: 0.128, swing: 0.136, out: 0, forward: 0.01, girth: 1, longSleeve: true }),
  // The bomber, from a download: its sleeves bent down at import (scripts/prepare-sourced-garment.mjs), cut slim.
  '/models/bomber.glb': Object.freeze({ drop: 0.28, swing: -0.14, out: -0.007, forward: -0.013, girth: 0.8, longSleeve: true }),
  '/models/suit.glb': Object.freeze({ drop: 0, swing: 0, out: -0.03, forward: 0, girth: 1, covered: true }),
  // The same model, its print wrapped (suit @2).
  '/models/suit-v2.glb': Object.freeze({ drop: 0, swing: 0, out: -0.03, forward: 0, girth: 1, covered: true }),
})

/** How the arms hang for a model (the house pose for the procedural tee, or a model not listed). */
export function modelArmPose({ modelSrc }: { modelSrc?: string | null }): ArmPose {
  return (modelSrc ? MODEL_ARM_POSE[modelSrc] : undefined) ?? DEFAULT_ARM_POSE
}

/**
 * How the mannequin's legs stand in each real model's trousers.
 *
 * The house legs stand straight down, 7.8 cm either side of the middle,
 * under hips whose round bottom hangs to 71 cm between them. The trouser
 * suit's trouser legs fall a little apart (their hems' middles are 10 cm
 * out) and are cut close, so the inner side of each leg, from the knee
 * down to the hem and round to the back of the calf, showed through the
 * cloth (founder, Dec 2026); and its back seam is cut up between the legs
 * to 82 cm, close to the body, so the bottom of the hips showed through
 * the seat. Each pose here is measured, as the arms' are
 * (`sleeve-measure.ts`): the leg is turned out from the house hip joint
 * until it sits inside the trouser leg from the crotch to above the hem,
 * slimmed only as far as the cut needs, and the hips' bottom drawn up
 * only until the seat sits inside the cloth. A model that isn't listed
 * (the other trousers, the shorts, the skirts) keeps the house pose.
 * avatars.test.ts measures them again and checks no leg or seat shows
 * through the trousers.
 */
export const MODEL_LEG_POSE: Readonly<Record<string, LegPose>> = Object.freeze({
  '/models/tailored.glb': Object.freeze({ spread: 0.035, girth: 0.95, crotch: 0.825 }),
  '/models/tailored-v2.glb': Object.freeze({ spread: 0.035, girth: 0.95, crotch: 0.825 }),
})

/** Models cut close through the bodice with their fullness in the skirt: worn loose, they widen slowly down to it (`wearTrueSize`). */
const FITTED_MODELS: ReadonlySet<string> = new Set(['/models/dress.glb'])

export function isFittedModel({ modelSrc }: { modelSrc?: string | null }) {
  return Boolean(modelSrc && FITTED_MODELS.has(modelSrc))
}

/** How the legs stand for a model (the house pose for a model not listed). */
export function modelLegPose({ modelSrc }: { modelSrc?: string | null }): LegPose {
  return (modelSrc ? MODEL_LEG_POSE[modelSrc] : undefined) ?? DEFAULT_LEG_POSE
}
