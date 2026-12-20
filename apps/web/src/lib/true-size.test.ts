import { Matrix4, Vector3 } from 'three'
import { beforeAll, describe, expect, test } from 'vitest'

import { avatarBodyMesh } from './avatar-body-mesh'
import { type AvatarMeasurements, modelArmPose, modelLegPose, modelShoulderLift } from './avatar-geometry'
import { avatarMeasurementsFor } from './avatars'
import { skinDistance } from './cloth/body-field'
import type { FitPart } from './garment-fit'
import { loadFigureScene } from './styled-figure.fixtures'
import { roomLacking, sizeGirth, wearTrueSize } from './true-size'

/** The ready models the studio offers, as each newest version's file. */
const MODELS = ['tee-real-v7', 'hoodie', 'coat-v2', 'suit', 'tailored', 'mixed', 'jacket', 'slip-v2', 'overall-v2', 'garment-print-v2', 'vest', 'crop', 'dress', 'bomber', 'trucker', 'trousers-v2']
const SLIM = avatarMeasurementsFor({ avatarId: 'atelier-long' })!
const BROAD = avatarMeasurementsFor({ avatarId: 'atelier-broad' })!
type Part = FitPart & { indices: ArrayLike<number> }

async function modelParts({ file }: { file: string }): Promise<Part[]> {
  const { NodeIO } = await import('@gltf-transform/core')
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions')
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (path: string) => Uint8Array }
  // @ts-expect-error no types for the Draco decoder
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(readFileSync(`public/models/${file}.glb`))
  const point = new Vector3()

  return document.getRoot().listNodes().flatMap((node) => {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix() as number[])
    return (node.getMesh()?.listPrimitives() ?? []).map((primitive) => {
      const source = primitive.getAttribute('POSITION')!.getArray()!
      const positions = new Float32Array(source.length)
      for (let at = 0; at < source.length; at += 3) point.set(source[at]!, source[at + 1]!, source[at + 2]!).applyMatrix4(matrix).toArray(positions, at)
      return { name: node.getName(), positions, indices: primitive.getIndices()!.getArray()! }
    })
  })
}

/** Width over the front at the waist, less any sleeve, in the room's metres. */
function widthAt({ parts, y, across, lift }: { parts: readonly { positions: ArrayLike<number> }[]; y: number; across: number; lift: number }) {
  let deep = 0
  for (const { positions } of parts) {
    for (let at = 0; at < positions.length; at += 3) {
      if (Math.abs(positions[at + 1]! - lift - y) < 0.02 && Math.abs(positions[at]!) < 0.1) deep = Math.max(deep, positions[at + 2]!)
    }
  }
  return deep * across
}

describe('every ready model, worn at its own size', () => {
  const models: Record<string, Part[]> = {}

  beforeAll(async () => {
    await Promise.all(MODELS.map(async (file) => (models[file] = await modelParts({ file }))))
  }, 60_000)

  const wear = (file: string, measurements: AvatarMeasurements) => {
    const modelSrc = `/models/${file}.glb`
    const lift = modelShoulderLift({ modelSrc })
    const options = { lift, armPose: modelArmPose({ modelSrc }), legPose: modelLegPose({ modelSrc }) }
    return { lift, worn: wearTrueSize({ measurements, parts: models[file]!, ...options }) }
  }

  test.each(MODELS)('%s: no part tears or folds, and the cloth stays in one piece', (file) => {
    for (const measurements of [SLIM, BROAD]) {
      const { worn } = wear(file, measurements)
      let worst = 1
      models[file]!.forEach((part, index) => {
        const length = (p: ArrayLike<number>, a: number, b: number) => Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!)
        for (let t = 0; t < part.indices.length; t += 9) {
          const [a, b] = [part.indices[t]!, part.indices[t + 1]!]
          const before = length(part.positions, a, b)
          if (before < 0.004) continue
          const ratio = length(worn[index]!, a, b) / before
          if (!(ratio > 1 / worst && ratio < worst)) worst = ratio > 0 ? Math.max(worst, ratio, 1 / ratio) : Infinity
        }
      })
      // Drawn in towards the skin, layers press together: that is the most an edge changes.
      expect(worst).toBeLessThan(measurements === SLIM ? 1.6 : 2.5)
    }
  })

  // Deep enough in front on both that nothing holds it off the skin.
  test.each(['tee-real-v7', 'hoodie', 'coat-v2', 'suit', 'tailored', 'mixed', 'jacket', 'overall-v2', 'garment-print-v2'])(
    '%s: one garment, one size: as deep on the slim figure as on the broad one, where it used to grow with them',
    (file) => {
      const deep = (parts: readonly { positions: ArrayLike<number> }[], lift: number, { chest }: AvatarMeasurements) =>
        widthAt({ parts, y: 1.25, across: chest / 102, lift })
      const [slim, broad] = [wear(file, SLIM), wear(file, BROAD)]
      const asModelled = deep(models[file]!, slim.lift, BROAD) / deep(models[file]!, slim.lift, SLIM)
      const worn = deep(broad.worn.map((positions) => ({ positions })), broad.lift, BROAD) / deep(slim.worn.map((positions) => ({ positions })), slim.lift, SLIM)
      expect(asModelled).toBeCloseTo(112 / 88, 2)
      expect(worn).toBeLessThan(1.07)
    },
  )

  test('on the slim figure the looser cloth clears the body: less of it is inside the skin, on every model', async () => {
    const body = avatarBodyMesh({ scene: await loadFigureScene({ build: 'female' }), measurements: SLIM })!
    const at = skinDistance(body)
    const [across, up] = body.scale

    for (const file of MODELS) {
      const { worn, lift } = wear(file, SLIM)
      const inside = (all: readonly ArrayLike<number>[]) =>
        all.reduce((sum, positions) => {
          let count = 0
          for (let v = 0; v < positions.length; v += 3 * 25) {
            if (at(positions[v]! * across, (positions[v + 1]! - lift) * up, positions[v + 2]! * across) < -0.003) count += 1
          }
          return sum + count
        }, 0)
      expect(inside(worn), file).toBeLessThanOrEqual(inside(models[file]!.map((part) => part.positions)))
    }
  }, 60_000)

  test('what it hangs from stays on the figure: nothing above the armpits moves, nor a waistband', () => {
    for (const file of ['hoodie', 'trousers-v2']) {
      const { worn, lift } = wear(file, SLIM)
      const heights = models[file]!.flatMap((part) => Array.from(part.positions).filter((_, i) => i % 3 === 1))
      const from = file === 'hoodie' ? 1.34 + lift : Math.max(...heights) - 0.005
      models[file]!.forEach((part, index) => {
        for (let v = 0; v < part.positions.length; v += 3) {
          if (part.positions[v + 1]! < from) continue
          for (const axis of [0, 1, 2]) expect(Math.abs(worn[index]![v + axis]! - part.positions[v + axis]!)).toBeLessThan(0.001)
        }
      })
    }
  })
})

test('a size far too small is drawn close, and the room it lacks is kept for the fit', () => {
  // Points round the waist, 4 cm clear of the torso's tube.
  const ring = Float32Array.from({ length: 36 * 3 }, (_, at) => {
    const a = (Math.floor(at / 3) * Math.PI) / 18
    return [Math.cos(a) * 0.205, 1.08, Math.sin(a) * 0.155][at % 3]!
  })
  // A collar, so it hangs from the shoulders.
  const parts = [{ name: 'body', positions: Float32Array.from([...ring, 0, 1.5, 0]) }]
  const most = (size: 'XS' | 'M') => Math.max(...roomLacking(wearTrueSize({ measurements: BROAD, parts, size })[0]!)!)
  expect(most('XS')).toBeGreaterThan(most('M'))
  expect(roomLacking(new Float32Array(3))).toBeNull()
  // Room to spare on a slim figure: nothing lacking.
  expect(Math.max(...roomLacking(wearTrueSize({ measurements: SLIM, parts })[0]!)!)).toBe(0)
})

test('a fitted dress eases in down to its skirt, not all at once at the belly', () => {
  const ring = (radius: number, y: number) => Array.from({ length: 36 }, (_, at) => [Math.cos((at * Math.PI) / 18) * radius, y, Math.sin((at * Math.PI) / 18) * radius * 0.75]).flat()
  const front = (fitted: boolean) => {
    const parts = [{ name: 'body', positions: Float32Array.from([...ring(0.2, 1.15), ...ring(0.24, 0.5), 0, 1.5, 0]) }]
    const worn = wearTrueSize({ measurements: SLIM, parts, fitted })[0]!
    return Math.max(...Array.from({ length: 36 }, (_, at) => worn[at * 3 + 2]!))
  }
  const [dress, loose] = [front(true), front(false)]
  expect(dress).toBeGreaterThan(0.15)
  expect(dress).toBeLessThan(loose)
})

test('a size up is bigger round, M is the model as drawn', () => {
  expect(sizeGirth({ size: 'M' })).toBe(1)
  expect(sizeGirth({ size: 'XL' })).toBeGreaterThan(sizeGirth({ size: 'L' }))
  expect(sizeGirth({ size: 'XS' })).toBeLessThan(1)
})
