import { describe, expect, test } from 'vitest'

import { Matrix4, type Mesh, Quaternion, Vector3 } from 'three'

import {
  AVATAR_PRESETS,
  DEFAULT_AVATAR_MEASUREMENTS,
  getAvatarById,
  listAvatars,
  nextAvatarSelection,
} from './avatars'
import {
  ARM_LENGTH,
  ARM_RADIUS,
  ARM_START,
  armFrame,
  createProceduralAvatar,
  DEFAULT_ARM_POSE,
  DEFAULT_LEG_POSE,
  HOUSE_CROTCH,
  LEG_LENGTH,
  LEG_RADIUS,
  LEG_TOP,
  legFrame,
  MODEL_ARM_POSE,
  MODEL_LEG_POSE,
  modelArmPose,
  modelLegPose,
  modelShoulderLift,
  realGarmentSeat,
  SHOULDER_CLEARANCE,
  sideArmPose,
  type ArmPose,
  type AvatarMeasurements,
  type LegPose,
} from './avatar-geometry'
import { armInSleeve, garmentCloth, insideBody, legInTrousers, type MeasuredMesh, seatInTrousers, sleeveCloth, sleeveReach, trouserCloth, trouserCrotch, trouserReach, wholeCloth } from './sleeve-measure'
import { armAxis, BODY_LANDMARKS, bodyColliders } from './cloth/colliders'
import { avatarFitShapes, deepestClip, fitGarment, type FitPart } from './garment-fit'
import { resolveTemplate, TEMPLATE_IDS } from './template-manifest'
import { SLEEVE_PIVOT, createTeeMesh } from './tee-geometry'
import { TEE_CREW_SHORT_V6 } from './templates/tee-v6'

describe('avatars', () => {
  test('lists house avatar presets', () => {
    const avatars = listAvatars()

    expect(avatars.length).toBeGreaterThanOrEqual(4)
    expect(listAvatars({ filter: 'athletic' }).length).toBeGreaterThan(0)
    expect(getAvatarById({ avatarId: avatars[0]?.id })?.label).toBe(
      avatars[0]?.label,
    )
    expect(DEFAULT_AVATAR_MEASUREMENTS.height).toBe(180)
  })

  test('builds a procedural mannequin from measurements', () => {
    const tall = createProceduralAvatar({
      measurements: { height: 190, chest: 110, waist: 88 },
    })
    const compact = createProceduralAvatar({
      measurements: { height: 160, chest: 90, waist: 70 },
    })

    expect(tall.root.children.length).toBeGreaterThan(3)
    expect(tall.heightScale).toBeGreaterThan(compact.heightScale)
    expect(tall.garment.scale[1]).toBeGreaterThan(compact.garment.scale[1])
  })

  test('every preset seats the tee shoulder on the mannequin shoulder', () => {
    for (const preset of AVATAR_PRESETS) {
      const avatar = createProceduralAvatar({
        measurements: {
          height: preset.heightCm,
          chest: preset.chestCm,
          waist: preset.waistCm,
        },
      })
      const teeShoulderY =
        avatar.garment.position[1] + SLEEVE_PIVOT.y * avatar.garment.scale[1]

      expect(teeShoulderY).toBeCloseTo(avatar.shoulderY, 5)
      expect(avatar.garment.scale).toEqual(avatar.root.scale.toArray())
    }
  })

  test('worn sleeves hang from the shoulder pivot over the arms', () => {
    const tee = createTeeMesh({ sleeve: 'short', pose: 'worn' })
    const sleeve = tee.getObjectByName('body-sleeve-right') as Mesh
    sleeve.geometry.computeBoundingBox()
    const box = sleeve.geometry.boundingBox!

    expect(box.max.y).toBeLessThan(SLEEVE_PIVOT.y + 0.04)
    expect(box.min.y).toBeLessThan(SLEEVE_PIVOT.y - 0.1)
    expect(box.min.x).toBeGreaterThan(SLEEVE_PIVOT.x - 0.1)
  })

  test('re-tapping the chosen avatar goes back to the tee alone', () => {
    expect(
      nextAvatarSelection({ currentId: 'atelier-tall', clickedId: 'atelier-tall' }),
    ).toBeNull()
    expect(
      nextAvatarSelection({ currentId: 'atelier-tall', clickedId: 'atelier-soft' }),
    ).toBe('atelier-soft')
  })
})

describe('male and female mannequins differ (tester feedback)', () => {
  test('Tall · Male and Tall · Female build visibly different bodies', () => {
    const male = AVATAR_PRESETS.find((avatar) => avatar.label === 'Tall · Male')!
    const female = AVATAR_PRESETS.find((avatar) => avatar.label === 'Tall · Female')!
    const build = (avatar: typeof male) =>
      createProceduralAvatar({
        measurements: { height: avatar.heightCm, chest: avatar.chestCm, waist: avatar.waistCm, hip: avatar.hipCm, build: avatar.build },
      }).root
    const part = (root: ReturnType<typeof build>, name: string) => root.getObjectByName(name)

    const maleRoot = build(male)
    const femaleRoot = build(female)

    expect(part(femaleRoot, 'avatar-bust-left')).toBeDefined()
    expect(part(maleRoot, 'avatar-bust-left')).toBeUndefined()
    // Broader shoulders on the male, wider hips (relative to the chest) on the female.
    expect(part(maleRoot, 'avatar-shoulders')!.scale.y).toBeGreaterThan(part(femaleRoot, 'avatar-shoulders')!.scale.y)
    expect(part(femaleRoot, 'avatar-hips')!.scale.x).toBeGreaterThan(part(maleRoot, 'avatar-hips')!.scale.x)
  })
})

/** A model's meshes, flat xyz in its own frame. */
async function modelParts({ file }: { file: string }): Promise<FitPart[]> {
  const { NodeIO } = await import('@gltf-transform/core')
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions')
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (path: string) => Uint8Array }
  // @ts-expect-error no types for the Draco decoder
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(readFileSync(`public${file}`))
  const parts: FitPart[] = []
  const point = new Vector3()

  for (const node of document.getRoot().listNodes()) {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix() as number[])
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const source = primitive.getAttribute('POSITION')!.getArray()!
      const positions = new Float32Array(source.length)
      for (let at = 0; at < source.length; at += 3) {
        point.set(source[at]!, source[at + 1]!, source[at + 2]!).applyMatrix4(matrix).toArray(positions, at)
      }
      parts.push({ name: node.getName(), positions, indices: primitive.getIndices()?.getArray() ?? null } as FitPart)
    }
  }

  return parts
}

/** A model's meshes with their triangles, for measuring its sleeves. */
async function modelMeshes({ file }: { file: string }): Promise<MeasuredMesh[]> {
  return (await modelParts({ file })) as MeasuredMesh[]
}

describe('realGarmentSeat: every model rests on the body (beta audit: straps floated ~15 cm over the shoulders)', () => {
  type Vec3 = readonly [number, number, number]

  /** Where a point of a real model lands on the avatar: the mount, then the seat. */
  function worn({ point, modelSrc, measurements = DEFAULT_AVATAR_MEASUREMENTS }: { point: Vec3; modelSrc?: string; measurements?: AvatarMeasurements }) {
    const { garment } = createProceduralAvatar({ measurements })
    const seat = realGarmentSeat({ modelSrc })
    return [0, 1, 2].map(
      (axis) => garment.position[axis]! + garment.scale[axis]! * (seat.position[axis]! + point[axis]! * seat.scale),
    ) as [number, number, number]
  }

  /** Every glb template version, with its model file. */
  const MODELS = TEMPLATE_IDS.flatMap((id) =>
    [1, 2, 3, 4, 5, 6, 7, 8].flatMap((version) => {
      const resolved = resolveTemplate({ id, version })
      return resolved.ok && resolved.manifest.geometry.kind === 'glb' ? [{ label: `${id}@${version}`, id, file: resolved.manifest.geometry.file }] : []
    }),
  )
  /** Garments that hang from the shoulders (trousers hang from the waist). */
  const UPPER = MODELS.filter((model) => model.id !== 'trousers')
  /** Brought in from a download, stood with their top at 1.65 m (the rest were draped on this body, the trucker among them, or seated on it as they were prepared: the bomber). */
  const DOWNLOADED = MODELS.filter((model) => !['vest', 'crop', 'dress', 'trousers', 'bomber', 'trucker'].includes(model.id))

  const shoulders = avatarFitShapes({ measurements: DEFAULT_AVATAR_MEASUREMENTS }).find((shape) => shape.name === 'avatar-shoulders')!
  const local = new Vector3()
  const insideShoulders = (x: number, y: number, z: number) => {
    local.set(x, y, z).applyMatrix4(shoulders.inverse)
    return Math.hypot(local.x, local.y - Math.max(-shoulders.half, Math.min(shoulders.half, local.y)), local.z) < shoulders.radius
  }
  /** The top of the body's shoulder at `x`, on its ridge (z = 0). */
  const bodyTop = (x: number) => {
    for (let y = 1.6; y > 1.2; y -= 0.0005) if (insideShoulders(x, y, 0)) return y
    return -Infinity
  }
  const flat = (parts: readonly FitPart[]) => parts.flatMap((part) => Array.from(part.positions))
  /** The cloth's top over the shoulder's ridge between |x| `x0` and `x1`, on the lower side. */
  const clothTop = (points: readonly number[], x0: number, x1: number) =>
    Math.min(
      ...[-1, 1].map((sign) => {
        let top = -Infinity
        for (let at = 0; at < points.length; at += 3) {
          const x = sign * points[at]!
          if (x >= x0 && x <= x1 && Math.abs(points[at + 2]!) < 0.04) top = Math.max(top, points[at + 1]!)
        }
        return top
      }),
    )
  /** How far the cloth stands over the middle of the shoulder. */
  const shoulderGap = (points: readonly number[]) => clothTop(points, 0.125, 0.155) - bodyTop(0.14)
  /**
   * How far the cloth over the top of an arm stands off it, down its first
   * 12 cm (the least, either arm; Infinity with no cloth there: no sleeves).
   */
  const armGap = (points: readonly number[]) => {
    let least = Infinity
    for (const side of ['left', 'right'] as const) {
      const arm = armAxis(side)
      const origin = new Vector3(...arm.origin)
      const dir = new Vector3(...arm.dir)
      const up = new Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize()
      const point = new Vector3()
      for (let t = 0.03; t <= 0.121; t += 0.015) {
        let reach = -1
        for (let at = 0; at < points.length; at += 3) {
          if (Math.sign(points[at]!) !== Math.sign(origin.x)) continue
          point.set(points[at]!, points[at + 1]!, points[at + 2]!).sub(origin)
          const along = point.dot(dir)
          if (Math.abs(along - t) > 0.006) continue
          point.addScaledVector(dir, -along)
          const length = point.length()
          // Within 35° of straight up from the arm's axis: the cloth over its top.
          if (length > 0 && point.dot(up) / length > Math.cos((35 * Math.PI) / 180)) reach = Math.max(reach, length)
        }
        if (reach >= 0) least = Math.min(least, reach - 0.042)
      }
    }
    return least
  }

  test('as modelled, the downloaded models’ shoulders stand 10–20 cm over the body’s, ~15 cm on average', async () => {
    const gaps: number[] = []
    for (const model of DOWNLOADED) gaps.push(shoulderGap(flat(await modelParts(model))))
    for (const gap of gaps) expect(gap).toBeGreaterThan(0.1)
    const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length
    expect(mean).toBeGreaterThan(0.13)
    expect(mean).toBeLessThan(0.17)
  }, 60_000)

  test('each model’s lift is how far it drops before its cloth meets a shoulder or an arm, less the clearance', async () => {
    for (const model of UPPER) {
      const points = flat(await modelParts(model))
      const measured = Math.max(0, Math.min(shoulderGap(points), armGap(points)) - SHOULDER_CLEARANCE)
      expect(modelShoulderLift({ modelSrc: model.file }), model.label).toBeCloseTo(measured, 2)
    }
    expect(modelShoulderLift({ modelSrc: '/models/trousers.glb' })).toBe(0)
    expect(modelShoulderLift({ modelSrc: '/models/unknown.glb' })).toBe(0)
    expect(modelShoulderLift({ modelSrc: null })).toBe(0)
  }, 60_000)

  test('seated, every upper-body model rests on the shoulders or the arms, none sunk into a shoulder, its neckline below the neck’s top', async () => {
    const neckTop = BODY_LANDMARKS.neckY + 0.18
    for (const model of UPPER) {
      const points = flat(await modelParts(model))
      const [, base] = worn({ point: [0, 0, 0], modelSrc: model.file })
      const [, unit] = worn({ point: [0, 1, 0], modelSrc: model.file })
      const seated = points.map((value, at) => (at % 3 === 1 ? base + (unit - base) * value : value))

      // It rests: on the arms (sleeves), or else on the shoulders, under a centimetre
      // and a half off them (the strapped ones were 13–20 cm off).
      const arms = armGap(seated)
      const gap = shoulderGap(seated)
      expect(Math.min(arms, gap), model.label).toBeLessThan(0.015)
      if (arms === Infinity) {
        expect(gap, model.label).toBeGreaterThan(0.004)
      }

      // Along the shoulder, from the neckline out, where the cloth crosses it, it doesn't sink into it.
      for (let x = 0.095; x <= 0.165; x += 0.0175) {
        const top = clothTop(seated, x - 0.0075, x + 0.0075)
        if (top > bodyTop(x) - 0.05) expect(top - bodyTop(x), `${model.label} at x ${x.toFixed(3)}`).toBeGreaterThan(-0.015)
      }

      // Neckline: the top of the cloth at the centre front sits on the chest or round the neck, never over the neck's top.
      let neckline = -Infinity
      let hem = Infinity
      for (let at = 0; at < seated.length; at += 3) {
        if (Math.abs(seated[at]!) < 0.03 && seated[at + 2]! > 0.03) neckline = Math.max(neckline, seated[at + 1]!)
        hem = Math.min(hem, seated[at + 1]!)
      }
      expect(neckline, model.label).toBeGreaterThan(1.24)
      expect(neckline, model.label).toBeLessThan(neckTop)
      // Waist: everything that hangs from the shoulders comes down past the bust.
      expect(hem, model.label).toBeLessThan(1.1)
    }
  }, 60_000)

  test('seated, the trousers’ waistband is at the body’s waist', async () => {
    const points = flat(await modelParts({ file: '/models/trousers.glb' }))
    let waistband = -Infinity
    for (let at = 1; at < points.length; at += 3) waistband = Math.max(waistband, points[at]!)
    waistband = worn({ point: [0, waistband, 0], modelSrc: '/models/trousers.glb' })[1]
    // Between the hips' top and the bottom of the chest.
    expect(waistband).toBeGreaterThan(BODY_LANDMARKS.hipY)
    expect(waistband).toBeLessThan(1.05)
  }, 60_000)

  test('the tee (@6) sits on the body’s landmarks: collar on the neck, hem at the hips, sleeves at the shoulders', () => {
    const modelSrc = TEE_CREW_SHORT_V6.geometry.file
    const bounds = TEE_CREW_SHORT_V6.geometry.bounds!
    const neckTop = BODY_LANDMARKS.neckY + 0.18
    const [, collar] = worn({ point: [0, bounds.max[1], 0], modelSrc })
    const [, hem] = worn({ point: [0, bounds.min[1], 0], modelSrc })

    // The collar rides the neck, below its top (not above it, as the old 1.39× seat put it).
    expect(collar).toBeGreaterThan(BODY_LANDMARKS.neckY)
    expect(collar).toBeLessThan(neckTop)
    // The hem falls at the hips, not mid-thigh.
    expect(Math.abs(hem - BODY_LANDMARKS.hipY)).toBeLessThan(0.05)

    for (const region of Object.values(TEE_CREW_SHORT_V6.regions)) {
      if (region.renderPanel !== 'left' && region.renderPanel !== 'right') {
        continue
      }
      const [x, y] = worn({ point: region.center!, modelSrc })
      // Each sleeve hangs from the shoulder seam, at the shoulder's width.
      expect(Math.abs(Math.abs(x) - BODY_LANDMARKS.shoulderX), region.label).toBeLessThan(0.03)
      expect(y, region.label).toBeLessThan(BODY_LANDMARKS.shoulderY)
      expect(y, region.label).toBeGreaterThan(BODY_LANDMARKS.shoulderY - 0.15)
    }
  })

  test('a bigger preset carries the garment with the body: the collar follows the height, the sleeves the chest', () => {
    for (const modelSrc of [TEE_CREW_SHORT_V6.geometry.file, '/models/slip.glb']) {
      const tall = { height: 198, chest: 112, waist: 90 }
      const [, baseTop] = worn({ point: [0, 1.6, 0], modelSrc })
      const [, tallTop] = worn({ point: [0, 1.6, 0], modelSrc, measurements: tall })
      const [baseEdge] = worn({ point: [0.28, 1.3, 0], modelSrc })
      const [tallEdge] = worn({ point: [0.28, 1.3, 0], modelSrc, measurements: tall })
      const { shoulderY: baseShoulder } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS })
      const { shoulderY: tallShoulder } = createProceduralAvatar({ measurements: tall })

      expect(tallTop / baseTop, modelSrc).toBeCloseTo(198 / 180, 6)
      expect(tallEdge / baseEdge, modelSrc).toBeCloseTo(112 / 102, 6)
      // So it rests on every preset's shoulders as it does on the base body's.
      expect(tallTop - tallShoulder, modelSrc).toBeCloseTo((baseTop - baseShoulder) * (198 / 180), 6)
    }
  })

  test('a model with no lift keeps its own frame on the body', () => {
    for (const modelSrc of [TEE_CREW_SHORT_V6.geometry.file, '/models/vest.glb', undefined]) {
      const corner: Vec3 = [0.1, 1.2, 0.05]
      const at = worn({ point: corner, modelSrc })
      expect(at[0]).toBeCloseTo(corner[0], 6)
      expect(at[1]).toBeCloseTo(corner[1], 6)
      expect(at[2]).toBeCloseTo(corner[2], 6)
    }
  })
})

describe('arms inside the sleeves (founder: the arms poked through the coat’s, the suits’ and the shirt’s sleeves)', () => {
  /** Every glb template's model, once (the real tee's every version too: its sleeves aren't mirror images, P0-3). */
  const FILES = [
    ...new Set(
      TEMPLATE_IDS.flatMap((id) =>
        [1, 2, 3, 4, 5, 6, 7, 8].flatMap((version) => {
          const resolved = resolveTemplate({ id, version })
          return resolved.ok && resolved.manifest.geometry.kind === 'glb' ? [resolved.manifest.geometry.file] : []
        }),
      ),
    ),
  ]
  /** A point of an arm may stand this far out of the cloth (the cloth's own thickness). */
  const TOLERANCE = 0.0025

  const measured = new Map<string, Awaited<ReturnType<typeof measure>>>()
  async function measure(file: string) {
    const meshes = await modelMeshes({ file })
    const lift = modelShoulderLift({ modelSrc: file })
    return { sleeves: sleeveCloth({ meshes, lift }), whole: garmentCloth({ meshes, lift }) }
  }
  async function cloth(file: string) {
    if (!measured.has(file)) measured.set(file, await measure(file))
    return measured.get(file)!
  }
  /** Where the arm meets the shoulder, the body itself hides it. */
  const hidden = insideBody()
  const sleeved = (sleeves: Awaited<ReturnType<typeof measure>>['sleeves']) => sleeves.left.triangles.length > 0 && sleeves.right.triangles.length > 0

  /**
   * The arm's surface from the shoulder (just under the arm's cap) to just
   * above the cuff, each point checked against all the garment's cloth:
   * under the armpit the sleeve opens into the garment's body, and the
   * arm's inner side is inside that. A point shows when it stands outside
   * the cloth and isn't inside the body itself.
   */
  async function showing({ file, pose }: { file: string; pose: ArmPose }) {
    // A covered arm isn't drawn: none of it can show.
    if (pose.covered) return []
    const { sleeves, whole } = await cloth(file)
    return (['left', 'right'] as const).flatMap((side) => {
      const reach = sleeveReach({ cloth: sleeves[side], pose })
      const samples = armInSleeve({ cloth: whole[side], pose, radius: ARM_RADIUS * pose.girth, from: 0.08, to: reach - 0.03, hidden })
      return samples.filter((sample) => sample.clearance < -TOLERANCE).map((sample) => ({ side, ...sample, of: samples.length }))
    })
  }

  test('the house arms show through every listed model’s sleeves, and each listed model has sleeves', async () => {
    expect(Object.keys(MODEL_ARM_POSE).length).toBeGreaterThanOrEqual(4)
    for (const file of Object.keys(MODEL_ARM_POSE)) {
      expect(FILES, file).toContain(file)
      expect(sleeved((await cloth(file)).sleeves), file).toBe(true)
      const shown = await showing({ file, pose: DEFAULT_ARM_POSE })
      // Most of the arm, down the sleeve.
      expect(shown.length / shown[0]!.of, file).toBeGreaterThan(0.25)
    }
  }, 120_000)

  /**
   * The share of the sampled arm that still shows, posed, per model: what
   * the measured poses achieve, not a goal. The tailored suit's arms are
   * all inside; the shorts suit's are covered, not drawn. What shows of
   * the others is near the top of the arm, where the house shoulder is
   * broader than the cut (the shirt's is narrow), and the odd point where
   * two panels of a sleeve don't quite meet.
   */
  const SHOWING_AT_MOST: Readonly<Record<string, number>> = {
    '/models/tailored.glb': 0,
    '/models/tailored-v2.glb': 0,
    '/models/coat.glb': 0.01,
    '/models/coat-v2.glb': 0.01,
    '/models/hoodie.glb': 0.03,
    '/models/hoodie-v2.glb': 0.03,
    // Cut slim in the sleeve: what shows is the top of the arm, under the shoulder's head.
    '/models/bomber.glb': 0.09,
    '/models/mixed.glb': 0.08,
    '/models/mixed-v2.glb': 0.08,
    '/models/suit.glb': 0,
    '/models/suit-v2.glb': 0,
    // Its arm in the right sleeve (which hangs back) swings back with it (beta audit, 10 Dec: P0-3).
    '/models/tee-real.glb': 0,
    '/models/tee-real-v5.glb': 0,
    '/models/tee-real-v6.glb': 0,
    '/models/tee-real-v7.glb': 0,
    '/models/tee-real-v8.glb': 0,
  }

  test('posed, the arms sit inside the sleeves: what still shows is within each model’s measured share', async () => {
    for (const [file, most] of Object.entries(SHOWING_AT_MOST)) {
      const shown = await showing({ file, pose: modelArmPose({ modelSrc: file }) })
      const share = shown.length / (shown[0]?.of ?? 1) / 2
      const where = shown.slice(0, 5).map((at) => `${at.side} ${(at.t * 100).toFixed(0)} cm down, ${Math.round((at.angle * 180) / Math.PI)}°`)
      expect(share, `${file}: ${where.join('; ')}`).toBeLessThanOrEqual(most)
      // Below the shoulder (15 cm on) nothing shows by 1.5 cm or more, but at a seam's gap (the hoodie's cuffs show up to 1.3 cm).
      expect(shown.filter((at) => at.t > 0.15 && at.clearance > -Infinity && at.clearance <= -0.015), file).toEqual([])
    }
    // Every listed model is measured here.
    expect(Object.keys(SHOWING_AT_MOST).sort()).toEqual(Object.keys(MODEL_ARM_POSE).sort())
  }, 120_000)

  // The shorts suit's jacket is worn over the shoulders, its sleeves hanging
  // empty: an arm can't go into them, and no pose keeps the arms under it.
  test('the shorts suit: no arm shows through its jacket (the arms are under it, not drawn, as on a shop mannequin)', async () => {
    const file = '/models/suit.glb'
    const pose = modelArmPose({ modelSrc: file })
    expect(pose.covered).toBe(true)
    expect(await showing({ file, pose })).toEqual([])
    // Drawn, they'd show through the jacket (no pose keeps them in): that's why they're covered.
    const { sleeves, whole } = await cloth(file)
    const drawn = (['left', 'right'] as const).flatMap((side) =>
      armInSleeve({ cloth: whole[side], pose, radius: ARM_RADIUS, from: 0.08, to: sleeveReach({ cloth: sleeves[side], pose }) - 0.03, hidden }),
    )
    expect(drawn.filter((at) => at.clearance < -TOLERANCE).length / drawn.length).toBeGreaterThan(0.1)

    const { root } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS, armPose: pose })
    for (const side of ['left', 'right'] as const) {
      // Not drawn, arms nor hands; still there, for the fit map.
      expect(root.getObjectByName(`avatar-arm-${side}`)?.visible).toBe(false)
      expect(root.getObjectByName(`avatar-hand-${side}`)?.visible).toBe(false)
    }
    // As on the suit printed all round, the same jacket. Every other model's arms are drawn.
    expect(modelArmPose({ modelSrc: '/models/suit-v2.glb' })).toEqual(pose)
    for (const other of [DEFAULT_ARM_POSE, ...Object.entries(MODEL_ARM_POSE).flatMap(([src, each]) => (src === '/models/suit.glb' || src === '/models/suit-v2.glb' ? [] : [each]))]) {
      expect(other.covered).toBeFalsy()
      const { root: drawnRoot } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS, armPose: other })
      expect(drawnRoot.getObjectByName('avatar-arm-left')?.visible).toBe(true)
      expect(drawnRoot.getObjectByName('avatar-hand-right')?.visible).toBe(true)
    }
  }, 120_000)

  test('a pose slims the arm only as far as its sleeves need', async () => {
    const below = async (file: string, pose: ArmPose) => {
      const { sleeves, whole } = await cloth(file)
      return (['left', 'right'] as const).reduce((sum, side) => {
        const reach = sleeveReach({ cloth: sleeves[side], pose })
        return sum + armInSleeve({ cloth: whole[side], pose, radius: ARM_RADIUS * pose.girth, from: 0.08, to: reach - 0.03, hidden }).filter((at) => at.clearance < 0).length
      }, 0)
    }
    for (const [file, pose] of Object.entries(MODEL_ARM_POSE)) {
      expect(pose.girth, file).toBeGreaterThanOrEqual(0.75)
      expect(pose.girth, file).toBeLessThanOrEqual(1)
      if (pose.girth < 1) {
        // A step thicker, more of the arm meets the cloth.
        expect(await below(file, { ...pose, girth: pose.girth + 0.05 }), file).toBeGreaterThan(await below(file, pose))
      }
    }
  }, 120_000)

  test('a pose keeps the shoulder where the body’s is and the arm hanging down, beside the body', () => {
    for (const [file, pose] of Object.entries(MODEL_ARM_POSE).flatMap(([file, pose]) =>
      [pose, ...(['left', 'right'] as const).map((side) => sideArmPose({ side, pose }))].map((each) => [file, each] as const),
    )) {
      // The shoulder joint moves under 3 cm in or out, 6 cm forward or back.
      expect(Math.abs(pose.out), file).toBeLessThanOrEqual(0.03)
      expect(Math.abs(pose.forward), file).toBeLessThanOrEqual(0.06)
      // Hanging down: out from the body (not across it), and no more than the house arm.
      expect(pose.drop, file).toBeGreaterThanOrEqual(0)
      expect(pose.drop, file).toBeLessThanOrEqual(DEFAULT_ARM_POSE.drop)
      expect(Math.abs(pose.swing), file).toBeLessThan(0.3)
    }
  })

  test('the procedural tee, the pattern-drawn models and anything unknown keep the house arms', () => {
    for (const modelSrc of ['/models/tee.glb', '/models/vest.glb', '/models/crop.glb', '/models/dress.glb', '/models/unknown.glb', null, undefined]) {
      expect(modelArmPose({ modelSrc })).toBe(DEFAULT_ARM_POSE)
    }
  })

  test('the real tee’s right arm (−x, `left`) hangs back with its sleeve; the other as the pose has it', () => {
    const pose = modelArmPose({ modelSrc: TEE_CREW_SHORT_V6.geometry.file })
    expect(pose.sides?.left).toBeDefined()
    expect(pose.sides?.right).toBeUndefined()
    const back = armFrame({ side: 'left', pose })
    const other = armFrame({ side: 'right', pose })
    expect(back.origin.z).toBeLessThan(other.origin.z)
    expect(back.dir.z).toBeLessThan(0)
    expect(other.dir.z).toBeCloseTo(0, 9)
    // Mirror images but for the side's own hang.
    expect(other.origin.x).toBeCloseTo(-armFrame({ side: 'left', pose: { ...pose, sides: undefined } }).origin.x, 9)
  })

  test('the mannequin’s arms follow the pose: down the arm’s axis, at its girth, hands at its end', () => {
    for (const pose of [DEFAULT_ARM_POSE, ...Object.values(MODEL_ARM_POSE)]) {
      const { root } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS, armPose: pose })
      // Base measurements: the root's scale is 1.
      for (const side of ['left', 'right'] as const) {
        const arm = root.getObjectByName(`avatar-arm-${side}`) as Mesh
        const hand = root.getObjectByName(`avatar-hand-${side}`)!
        arm.updateMatrix()
        const { origin, dir } = armFrame({ side, pose })
        const top = new Vector3(0, ARM_LENGTH / 2, 0).applyMatrix4(arm.matrix)
        const bottom = new Vector3(0, -ARM_LENGTH / 2, 0).applyMatrix4(arm.matrix)
        const ends = [top, bottom].map((end) => end.sub(origin).dot(dir)).sort((a, b) => a - b)
        expect(ends[0]).toBeCloseTo(ARM_START, 6)
        expect(ends[1]).toBeCloseTo(ARM_START + ARM_LENGTH, 6)
        expect((arm.geometry as unknown as { parameters: { radius: number } }).parameters.radius).toBeCloseTo(ARM_RADIUS * pose.girth, 9)
        expect(hand.position.clone().sub(origin).dot(dir)).toBeCloseTo(ARM_START + ARM_LENGTH + 0.08, 6)
      }
    }
  })

  test('the house arm is where it always was (the drape body’s arm, and the tee’s fit)', () => {
    const { root } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS })
    for (const side of ['left', 'right'] as const) {
      const arm = root.getObjectByName(`avatar-arm-${side}`)!
      // The drape body's arm is the mirror of this one (its "left" is +x).
      const drape = armAxis(side === 'left' ? 'right' : 'left')
      const along = new Vector3(...drape.origin).addScaledVector(new Vector3(...drape.dir), ARM_START + ARM_LENGTH / 2)
      expect(arm.position.distanceTo(along)).toBeLessThan(1e-6)
    }
  })
})

describe('legs and seat inside the trousers (founder: a leg showed through the back of the trouser suit’s trousers)', () => {
  /** A point of a leg or the seat may stand this far out of the cloth (the cloth's own thickness), as an arm's may. */
  const TOLERANCE = 0.0025
  /** The real models with trouser legs. */
  const TROUSERED = ['/models/tailored.glb', '/models/tailored-v2.glb', '/models/trousers.glb', '/models/trousers-v2.glb']

  const measured = new Map<string, { sides: ReturnType<typeof trouserCloth>; whole: ReturnType<typeof wholeCloth>; crotch: number }>()
  async function cloth(file: string) {
    if (!measured.has(file)) {
      const meshes = await modelMeshes({ file })
      const lift = modelShoulderLift({ modelSrc: file })
      measured.set(file, { sides: trouserCloth({ meshes, lift }), whole: wholeCloth({ meshes, lift }), crotch: trouserCrotch({ meshes, lift }) })
    }
    return measured.get(file)!
  }

  /**
   * The leg's surface from the crotch (above it the seat closes the cloth
   * across the middle) to just above the hem, each point checked against
   * the cloth on its own side of the body: a point shows when it stands
   * outside its trouser leg and isn't inside the body itself (the hips,
   * where the leg meets them, as the pose shapes them).
   */
  async function showing({ file, pose }: { file: string; pose: LegPose }) {
    const { sides, crotch } = await cloth(file)
    const hidden = insideBody({ legPose: pose })
    return (['left', 'right'] as const).flatMap((side) => {
      const { origin, dir } = legFrame({ side, pose })
      const reach = trouserReach({ cloth: sides[side], pose })
      const from = (crotch - origin.y) / dir.y
      const samples = legInTrousers({ cloth: sides[side], pose, radius: LEG_RADIUS * pose.girth, from, to: reach - 0.03, hidden })
      return samples.filter((sample) => sample.clearance < -TOLERANCE).map((sample) => ({ side, ...sample, of: samples.length }))
    })
  }
  const where = (shown: Awaited<ReturnType<typeof showing>>) =>
    shown.slice(0, 5).map((at) => `${at.side} ${(at.t * 100).toFixed(0)} cm down, ${Math.round((at.angle * 180) / Math.PI)}°`).join('; ')

  /** The seat's points that stand out of the cloth (`seatInTrousers`). */
  async function seatShowing({ file, pose }: { file: string; pose: LegPose }) {
    const samples = seatInTrousers({ cloth: (await cloth(file)).whole, pose })
    return samples.filter((sample) => sample.clearance < -TOLERANCE).map((sample) => ({ ...sample, of: samples.length }))
  }
  const seatWhere = (shown: Awaited<ReturnType<typeof seatShowing>>) =>
    shown.slice(0, 5).map((at) => `${(at.y * 100).toFixed(0)} cm up, ${Math.round((at.angle * 180) / Math.PI)}°`).join('; ')

  test('the house legs show through the trouser suit’s trousers: inside the calf, round to the back', async () => {
    const shown = await showing({ file: '/models/tailored.glb', pose: DEFAULT_LEG_POSE })
    expect(shown.length / shown[0]!.of / 2).toBeGreaterThan(0.1)
    // Below the knee (35 cm down from the hip joint), on the inner side (90° forward, 180° in, 270° back).
    const elsewhere = shown.filter((at) => !(at.t > 0.33 && at.angle >= Math.PI / 2 && at.angle <= (3 * Math.PI) / 2))
    expect(elsewhere, where(elsewhere)).toEqual([])
  }, 60_000)

  test('the house seat shows through the trouser suit’s: its back seam is cut up between the legs, close to the body', async () => {
    const shown = await seatShowing({ file: '/models/tailored.glb', pose: DEFAULT_LEG_POSE })
    expect(shown.length).toBeGreaterThan(5)
    // Below the house hips' widest (86 cm), where their round bottom hangs.
    expect(shown.every((at) => at.y < 0.86), seatWhere(shown)).toBe(true)
  }, 60_000)

  test('posed, no leg shows through any trousers, from the crotch to the hem, and no seat through theirs', async () => {
    expect(Object.keys(MODEL_LEG_POSE).every((file) => TROUSERED.includes(file))).toBe(true)
    for (const file of TROUSERED) {
      const pose = modelLegPose({ modelSrc: file })
      const shown = await showing({ file, pose })
      expect(shown, `${file}: ${where(shown)}`).toEqual([])
      const seat = await seatShowing({ file, pose })
      expect(seat, `${file}: ${seatWhere(seat)}`).toEqual([])
    }
  }, 60_000)

  /**
   * The ready-made trousers came out flat (15 Dec): `@1` was draped on a
   * form 13 cm deep at the seat and 12 cm at the thighs, so from the side
   * it was a sheet, and its waist a flat ring (a third as deep as wide)
   * that stood off the figure at the back. `@2` is the same pattern draped
   * on a form with a seat and tapered thighs. Half-depths, front to back,
   * in metres, measured on the cloth at the middle (the seat) and on each
   * leg's line (the thighs); the waist ring's depth for its width against
   * the styled figures' waists, which measure about 0.63.
   */
  test('the trousers have depth at the seat and thighs, and a waist as round as the figure’s (@2; @1 kept as it was)', async () => {
    const shape = async (file: string) => {
      const points: [number, number, number][] = []
      for (const { positions } of await modelMeshes({ file })) {
        for (let at = 0; at < positions.length; at += 3) points.push([positions[at]!, positions[at + 1]!, positions[at + 2]!])
      }
      const depth = (y: number, near: (x: number) => boolean) => {
        const zs = points.filter(([x, py]) => Math.abs(py - y) < 0.01 && near(x)).map(([, , z]) => Math.abs(z))
        return Math.max(...zs)
      }
      const top = Math.max(...points.map(([, y]) => y))
      const ring = points.filter(([, y]) => y > top - 0.006)
      return {
        seat: Math.min(...[0.83, 0.86, 0.89, 0.92].map((y) => depth(y, (x) => Math.abs(x) < 0.04))),
        thighs: Math.min(...[0.8, 0.83, 0.86].flatMap((y) => [depth(y, (x) => Math.abs(x - 0.09) < 0.02), depth(y, (x) => Math.abs(x + 0.09) < 0.02)])),
        waist: Math.max(...ring.map(([, , z]) => Math.abs(z))) / Math.max(...ring.map(([x]) => Math.abs(x))),
      }
    }
    const current = resolveTemplate({ id: 'trousers', version: 2 })
    expect(current.ok && current.manifest.geometry.file).toBe('/models/trousers-v2.glb')
    const now = await shape('/models/trousers-v2.glb')
    expect(now.seat, JSON.stringify(now)).toBeGreaterThan(0.105)
    expect(now.thighs, JSON.stringify(now)).toBeGreaterThan(0.09)
    expect(now.waist, JSON.stringify(now)).toBeGreaterThan(0.6)
    // Saved designs keep @1 until moved: its model is the flat one, unchanged.
    const before = await shape('/models/trousers.glb')
    expect(before.seat).toBeLessThan(0.07)
    expect(before.thighs).toBeLessThan(0.065)
    expect(before.waist).toBeLessThan(0.4)
  }, 60_000)

  test('a pose turns the legs out only a little, and slims them and raises the seat only as far as its trousers need', async () => {
    for (const [file, pose] of Object.entries(MODEL_LEG_POSE)) {
      // Under 4° out: the feet a few centimetres further apart, not astride.
      expect(pose.spread, file).toBeGreaterThanOrEqual(0)
      expect(pose.spread, file).toBeLessThan(0.07)
      expect(pose.girth, file).toBeGreaterThanOrEqual(0.85)
      expect(pose.girth, file).toBeLessThanOrEqual(1)
      if (pose.girth < 1) {
        // A step thicker, some of the leg shows.
        expect((await showing({ file, pose: { ...pose, girth: pose.girth + 0.05 } })).length, file).toBeGreaterThan(0)
      }
      // The crotch no lower than the house one, and below where the legs start (a person's is about this high).
      expect(pose.crotch, file).toBeGreaterThanOrEqual(HOUSE_CROTCH)
      expect(pose.crotch, file).toBeLessThan(LEG_TOP)
      if (pose.crotch > HOUSE_CROTCH) {
        // Half a centimetre lower, some of the seat shows.
        expect((await seatShowing({ file, pose: { ...pose, crotch: pose.crotch - 0.005 } })).length, file).toBeGreaterThan(0)
      }
    }
  }, 60_000)

  test('the trousers, the tees and anything unknown keep the house legs', () => {
    for (const modelSrc of ['/models/trousers.glb', '/models/suit.glb', TEE_CREW_SHORT_V6.geometry.file, '/models/unknown.glb', null, undefined]) {
      expect(modelLegPose({ modelSrc })).toBe(DEFAULT_LEG_POSE)
    }
  })

  test('the mannequin’s legs follow the pose: down the leg’s axis, at its girth, the hips down to its crotch', () => {
    for (const pose of [DEFAULT_LEG_POSE, ...Object.values(MODEL_LEG_POSE)]) {
      const { root } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS, legPose: pose })
      for (const side of ['left', 'right'] as const) {
        const leg = root.getObjectByName(`avatar-leg-${side}`) as Mesh
        leg.updateMatrix()
        const { origin, dir } = legFrame({ side, pose })
        const ends = [LEG_LENGTH / 2, -LEG_LENGTH / 2].map((y) => new Vector3(0, y, 0).applyMatrix4(leg.matrix).sub(origin))
        expect(ends[0]!.length()).toBeLessThan(1e-6)
        expect(ends[1]!.dot(dir)).toBeCloseTo(LEG_LENGTH, 6)
        expect(ends[1]!.clone().addScaledVector(dir, -LEG_LENGTH).length()).toBeLessThan(1e-6)
        expect((leg.geometry as unknown as { parameters: { radius: number } }).parameters.radius).toBeCloseTo(LEG_RADIUS * pose.girth, 9)
      }
      const hips = root.getObjectByName('avatar-hips') as Mesh
      hips.updateMatrix()
      hips.geometry.computeBoundingBox()
      const box = hips.geometry.boundingBox!.clone().applyMatrix4(hips.matrix)
      expect(box.min.y).toBeCloseTo(pose.crotch, 6)
      // Its top stays where the house hips' is, inside the torso.
      expect(box.max.y).toBeCloseTo(0.92 + 0.06 + 0.15, 6)
    }
  })

  test('the house leg is where it always was (the drape body’s leg), and the house hips too', () => {
    const { root } = createProceduralAvatar({ measurements: DEFAULT_AVATAR_MEASUREMENTS })
    for (const side of ['left', 'right'] as const) {
      const leg = root.getObjectByName(`avatar-leg-${side}`) as Mesh
      // The drape body's legs are the mirror of these (its "left" is +x).
      const drape = bodyColliders().find((capsule) => capsule.name === `leg-${side === 'left' ? 'right' : 'left'}`)!
      const middle = new Vector3(...drape.a).add(new Vector3(...drape.b)).multiplyScalar(0.5)
      expect(leg.position.distanceTo(middle)).toBeLessThan(1e-6)
      expect(leg.quaternion.angleTo(new Quaternion())).toBeLessThan(1e-6)
      expect((leg.geometry as unknown as { parameters: { radius: number; height: number } }).parameters).toMatchObject({ radius: drape.r, height: LEG_LENGTH })
    }
    const hips = root.getObjectByName('avatar-hips')!
    expect(hips.position.distanceTo(new Vector3(0, 0.92, 0))).toBeLessThan(1e-9)
    expect(hips.scale.y).toBeCloseTo(1, 9)
    expect(HOUSE_CROTCH).toBeCloseTo(0.71, 9)
  })
})

describe('try-on fit: the tee (@6) on every figure (founder: it didn’t sit naturally)', () => {
  /** The tee's meshes, in the body's frame (it rests on the arms as modelled: no lift). */
  async function teeParts(): Promise<FitPart[]> {
    return modelParts({ file: TEE_CREW_SHORT_V6.geometry.file })
  }
  /** How the arms hang in it (`MODEL_ARM_POSE`). */
  const teePose = modelArmPose({ modelSrc: TEE_CREW_SHORT_V6.geometry.file })

  test('fitted in a frame that stands above the body’s (a lifted model), it is the same fit, given back in that frame', async () => {
    const parts = await teeParts()
    const lift = 0.1
    const raised = parts.map((part) => {
      const positions = Float32Array.from(part.positions)
      for (let at = 1; at < positions.length; at += 3) positions[at] = positions[at]! + lift
      return { name: part.name, positions }
    })
    const { measurements } = figures[0]!
    const inBody = fitGarment({ measurements, parts }).positions
    const inOwn = fitGarment({ measurements, parts: raised, lift }).positions
    inOwn.forEach((positions, part) => {
      for (let at = 0; at < positions.length; at += 3) {
        expect(positions[at]).toBeCloseTo(inBody[part]![at]!, 4)
        expect(positions[at + 1]! - lift).toBeCloseTo(inBody[part]![at + 1]!, 4)
      }
    })
    // Where nothing moved, the model's own heights come back exactly.
    const collar = raised.findIndex((part) => part.name === 'body-collar')
    expect(inOwn[collar]).toEqual(raised[collar]!.positions)
  })

  const figures = AVATAR_PRESETS.map((preset) => ({
    label: preset.label,
    measurements: { height: preset.heightCm, chest: preset.chestCm, waist: preset.waistCm, hip: preset.hipCm, build: preset.build } as AvatarMeasurements,
  }))

  test('rigid, the tee sinks into every figure: the torso shows through its sides', async () => {
    const parts = await teeParts()
    for (const { label, measurements } of figures) {
      const { outer } = fitGarment({ measurements, parts })
      expect(deepestClip({ measurements, parts, outer }).depth, label).toBeGreaterThan(0.02)
    }
  })

  test('fitted, no outer cloth is inside the body, on any figure', async () => {
    const parts = await teeParts()
    for (const { label, measurements } of figures) {
      const fitted = fitGarment({ measurements, parts })
      const worn = parts.map((part, index) => ({ name: part.name, positions: fitted.positions[index]! }))
      const clip = deepestClip({ measurements, parts: worn, outer: fitted.outer })
      expect(clip.depth, `${label}: ${clip.part} at ${clip.at.map((value) => value.toFixed(3))}`).toBe(0)
      // The outer surface is most of the cloth (a seam allowance folds in; the cloth doesn't).
      const outerShare = fitted.outer.reduce((sum, flags) => sum + flags.reduce((count, flag) => count + flag, 0), 0) / fitted.outer.reduce((sum, flags) => sum + flags.length, 0)
      expect(outerShare, label).toBeGreaterThan(0.45)
    }
  })

  test('fitted, the landmarks hold: collar on the neck, hem at the hips, shoulder seam at the shoulder, sleeves round the arms', async () => {
    const parts = await teeParts()
    const named = (list: FitPart[], name: string) => list.find((part) => part.name === name)!.positions
    const extent = (positions: ArrayLike<number>, axis: number, pick: (a: number, b: number) => number, start: number) => {
      let value = start
      for (let at = axis; at < positions.length; at += 3) value = pick(value, positions[at]!)
      return value
    }

    // Each armhole seam's top: the highest sleeve vertex sewn to the body.
    const rigidSleeves = named(parts, 'body-sleeves')
    const rigidBody = [named(parts, 'body-front'), named(parts, 'body-back')]
    const sewn = (at: number) =>
      rigidBody.some((positions) => {
        for (let other = 0; other < positions.length; other += 3) {
          const gap = Math.hypot(positions[other]! - rigidSleeves[at]!, positions[other + 1]! - rigidSleeves[at + 1]!, positions[other + 2]! - rigidSleeves[at + 2]!)
          if (gap < 0.006) return true
        }
        return false
      })
    const byHeight = Array.from({ length: rigidSleeves.length / 3 }, (_, vertex) => vertex * 3).sort((a, b) => rigidSleeves[b + 1]! - rigidSleeves[a + 1]!)
    const seamTops = [-1, 1].map((sign) => byHeight.find((at) => Math.sign(rigidSleeves[at]!) === sign && sewn(at))!)

    for (const { label, measurements } of figures) {
      const fitted = fitGarment({ measurements, parts, armPose: teePose })
      const worn = parts.map((part, index) => ({ name: part.name, positions: fitted.positions[index]! }))
      const collar = named(worn, 'body-collar')
      const body = [named(worn, 'body-front'), named(worn, 'body-back')]
      const sleeves = named(worn, 'body-sleeves')

      // The collar is untouched: it rides the neck, below its top.
      expect(collar, label).toEqual(named(parts, 'body-collar'))
      expect(extent(collar, 1, Math.max, -Infinity), label).toBeGreaterThan(BODY_LANDMARKS.neckY)
      expect(extent(collar, 1, Math.max, -Infinity), label).toBeLessThan(BODY_LANDMARKS.neckY + 0.18)
      // The hem falls at the hips.
      const hem = Math.min(...body.map((positions) => extent(positions, 1, Math.min, Infinity)))
      expect(Math.abs(hem - BODY_LANDMARKS.hipY), label).toBeLessThan(0.05)

      // The shoulder seam (the armhole seam's top, where sleeve and body meet) is at the
      // shoulder's width, where the rigid tee had it.
      for (const at of seamTops) {
        expect(Math.abs(Math.abs(sleeves[at]!) - BODY_LANDMARKS.shoulderX), label).toBeLessThan(0.03)
        expect(sleeves[at + 1]!, label).toBeGreaterThan(BODY_LANDMARKS.shoulderY)
        expect(sleeves[at]!, label).toBe(rigidSleeves[at]!)
      }

      // Down each arm, hung as the tee's sleeves hang, the sleeve's cross-section is centred on it and wraps all round it.
      for (const side of ['left', 'right'] as const) expectSleeveRoundArm({ sleeves, frame: armFrame({ side, pose: teePose }), label: `${label} ${side}` })
    }
  })

  // The bake's right sleeve (−x) hangs behind the house arm, all of it behind
  // the arm's centre line (the @7 re-bake only laid its print out again). A
  // fit eases cloth out; it doesn't move a sleeve onto an arm: the arm moves
  // into the sleeve instead (`MODEL_ARM_POSE`; beta audit, 10 Dec, P0-3).
  test.fails('on the house arms, the right sleeve (−x) doesn’t wrap round its arm', async () => {
    const parts = await teeParts()
    const { measurements } = figures[0]!
    const fitted = fitGarment({ measurements, parts })
    const sleeves = fitted.positions[parts.findIndex((part) => part.name === 'body-sleeves')]!
    expectSleeveRoundArm({ sleeves, frame: armFrame({ side: 'left' }), label: figures[0]!.label })
  })

  test('fitted round the tee’s own arms, no outer cloth is inside the body, on any figure', async () => {
    const parts = await teeParts()
    for (const { label, measurements } of figures) {
      const fitted = fitGarment({ measurements, parts, armPose: teePose })
      const worn = parts.map((part, index) => ({ name: part.name, positions: fitted.positions[index]! }))
      const clip = deepestClip({ measurements, parts: worn, outer: fitted.outer, armPose: teePose })
      // Up to 4 mm, at one point of a male figure's armpit, pinched between the arm (hung closer in) and the chest: the arm hides it.
      expect(clip.depth, `${label}: ${clip.part} at ${clip.at.map((value) => value.toFixed(3))}`).toBeLessThan(0.004)
    }
  })
})

/** Slices a sleeve square to the arm (`armFrame`), a few places down it, and checks the arm is inside each slice. */
function expectSleeveRoundArm({ sleeves, frame, label }: { sleeves: ArrayLike<number>; frame: ReturnType<typeof armFrame>; label: string }) {
  const { origin, dir, out, forward } = frame
  const point = new Vector3()

  // From below the armhole to above the hem (a short sleeve ends ~13 cm down the arm).
  for (const t of [0.06, 0.09, 0.12]) {
    const slice: Vector3[] = []
    for (let at = 0; at < sleeves.length; at += 3) {
      point.fromArray(sleeves as number[], at).sub(origin)
      const along = point.dot(dir)
      if (Math.abs(along - t) < 0.006 && Math.sign(sleeves[at]!) === Math.sign(out.x)) {
        slice.push(point.clone().addScaledVector(dir, -along))
      }
    }

    const where = `${label} sleeve, ${t * 100} cm down the arm`
    expect(slice.length, where).toBeGreaterThan(8)
    const centre = slice.reduce((sum, entry) => sum.add(entry), new Vector3()).divideScalar(slice.length)
    expect(centre.length(), where).toBeLessThan(0.035)
    // Cloth outside and inside the arm, in front of it and behind it.
    expect(slice.some((entry) => entry.dot(out) > 0.03) && slice.some((entry) => entry.dot(out) < -0.03), where).toBe(true)
    expect(slice.some((entry) => entry.dot(forward) > 0.03) && slice.some((entry) => entry.dot(forward) < -0.03), where).toBe(true)
  }
}
