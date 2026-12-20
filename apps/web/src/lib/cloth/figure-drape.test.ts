import { beforeAll, describe, expect, test } from 'vitest'

import { bodyKeyOf } from '../avatar-body-key'
import { avatarBodyMesh } from '../avatar-body-mesh'
import { AVATAR_PRESETS, avatarMeasurementsFor } from '../avatars'
import { patternTemplateFor } from '../pattern/templates'
import { loadFigureScene } from '../styled-figure.fixtures'
import { type BodyMesh, buildBodyField, skinDistance } from './body-field'
import { type DrapedMesh, runDrapeJob } from './drape-job'

/** The Pattern tee on a slim figure and a broad one, each on its real body. */
const { pattern } = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
const worn: Record<string, { body: BodyMesh; mesh: DrapedMesh }> = {}

function drapeOn(body: BodyMesh, of = pattern) {
  let mesh: DrapedMesh | null = null
  runDrapeJob({ type: 'drape', job: 1, pattern: of, body }, (message) => {
    if (message.type === 'failed') throw new Error(message.message)
    if (message.type === 'done') mesh = message.mesh
  }, buildBodyField(body))
  return mesh! as DrapedMesh
}

/** How far the cloth stands off the skin on average, over the torso below the armpits, metres. */
function room({ body, mesh }: { body: BodyMesh; mesh: DrapedMesh }) {
  const at = skinDistance(body)
  const [, up] = body.scale
  const gaps: number[] = []

  for (let v = 0; v < mesh.pieceOf.length; v += 1) {
    const [x, y, z] = [mesh.positions[v * 3]!, mesh.positions[v * 3 + 1]!, mesh.positions[v * 3 + 2]!]
    if (!/sleeve/.test(mesh.pieceIds[mesh.pieceOf[v]!]!) && y > 0.95 * up && y < 1.25 * up) gaps.push(at(x, y, z))
  }

  return gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length
}

describe('a Pattern tee on the figures', () => {
  beforeAll(async () => {
    for (const [avatarId, build] of [['atelier-long', 'female'], ['atelier-broad', 'male']] as const) {
      const body = avatarBodyMesh({ scene: await loadFigureScene({ build }), measurements: avatarMeasurementsFor({ avatarId })! })!
      worn[avatarId] = { body, mesh: drapeOn(body) }
    }
  }, 60_000)

  test('settles on each, on the outside of the skin', () => {
    for (const { body, mesh } of Object.values(worn)) {
      const at = skinDistance(body)
      let inside = 0

      for (let o = 0; o < mesh.positions.length; o += 3) {
        if (at(mesh.positions[o]!, mesh.positions[o + 1]!, mesh.positions[o + 2]!) < -0.002) inside += 1
      }

      expect(mesh.settled).toBe(true)
      // A seam's welded stitches may meet a little inside, at an armpit.
      expect(inside / mesh.pieceOf.length).toBeLessThan(0.01)
    }
  })

  test('is one size of shirt: loose on the slim figure, close on the broad one', () => {
    const slim = room(worn['atelier-long']!)
    const broad = room(worn['atelier-broad']!)
    expect(slim).toBeGreaterThan(0.02)
    expect(broad).toBeLessThan(slim * 0.6)
  })

  test('hangs from each figure’s own shoulders', () => {
    for (const { body, mesh } of Object.values(worn)) {
      let top = -Infinity
      for (let o = 1; o < mesh.positions.length; o += 3) top = Math.max(top, mesh.positions[o]!)
      expect(top / body.scale[1]).toBeGreaterThan(1.46)
      expect(top / body.scale[1]).toBeLessThan(1.6)
    }
  })
})

describe('straps', () => {
  // They start on top of the figure's own shoulders: started inside, they were pushed off them and the dress fell to the hips.
  test.each(['overall', 'slip'])('the %s stays up on a figure with high, narrow shoulders', async (templateId) => {
    const body = avatarBodyMesh({ scene: await loadFigureScene({ build: 'female' }), measurements: avatarMeasurementsFor({ avatarId: 'atelier-long' })! })!
    const mesh = drapeOn(body, patternTemplateFor({ templateId, templateVersion: 2 })!.pattern)
    let top = -Infinity
    for (let o = 1; o < mesh.positions.length; o += 3) top = Math.max(top, mesh.positions[o]!)
    expect(top / body.scale[1]).toBeGreaterThan(1.46)
  }, 30_000)
})

describe('bodyKeyOf', () => {
  test('every preset has a body of its own', () => {
    const keys = AVATAR_PRESETS.map((avatar) => bodyKeyOf({ measurements: avatarMeasurementsFor({ avatarId: avatar.id })! }))
    expect(new Set(keys).size).toBe(AVATAR_PRESETS.length)
  })

  test('a waist or hip the drawn figure doesn’t follow makes no new body', () => {
    const measurements = { height: 180, chest: 100, waist: 80, hip: 98, build: 'male' } as const
    expect(bodyKeyOf({ measurements: { ...measurements, waist: 90, hip: 110 } })).toBe(bodyKeyOf({ measurements }))
    expect(bodyKeyOf({ measurements: { ...measurements, chest: 104 } })).not.toBe(bodyKeyOf({ measurements }))
  })
})
