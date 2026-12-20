import { beforeAll, describe, expect, test } from 'vitest'

import { avatarBodyMesh } from './avatar-body-mesh'
import { avatarMeasurementsFor } from './avatars'
import { buildBodyField, skinDistance } from './cloth/body-field'
import { runDrapeJob } from './cloth/drape-job'
import { patternTemplateFor } from './pattern/templates'
import { loadFigureScene } from './styled-figure.fixtures'
import { COMFORTABLE_FROM, FIT_KEY, fitLevel, LOOSE_FROM, measureWornFit, type WornFit, wornFitColor, wornFitSummary, type WornPart } from './worn-fit'

/** A straight tube of cloth round a straight body 12 cm in radius, `gap` metres off it. */
function tube({ gap, from = 0.8, to = 1.4 }: { gap: number; from?: number; to?: number }): WornPart {
  const positions: number[] = []

  for (let y = from; y <= to; y += 0.01) {
    for (let a = 0; a < 36; a += 1) {
      positions.push(Math.cos((a * Math.PI) / 18) * (0.12 + gap), y, Math.sin((a * Math.PI) / 18) * (0.12 + gap))
    }
  }

  return { positions, sleeve: false }
}

const pole = (x: number, _y: number, z: number) => Math.hypot(x, z) - 0.12

describe('measureWornFit', () => {
  test('reads the room round the body as extra girth, zone by zone', () => {
    const { zones } = measureWornFit({ parts: [tube({ gap: 0.02 })], distance: pole, up: 1 })
    expect(zones.map((entry) => entry.zone)).toEqual(['chest', 'waist', 'hips'])
    for (const { ease, level } of zones) {
      expect(ease).toBeCloseTo(2 * Math.PI * 2, 0)
      expect(level).toBe('comfortable')
    }
  })

  test('a garment resting on the back but standing off in front is read all round, the same at both', () => {
    const part = tube({ gap: 0.04 })
    // Slid forward until its back touches: 0 behind, 8 cm in front.
    const slid = Float64Array.from(part.positions, (value, at) => (at % 3 === 2 ? value + 0.04 : value))
    const { zones, ease } = measureWornFit({ parts: [{ positions: slid, sleeve: false }], distance: pole, up: 1 })
    expect(zones.every((entry) => entry.level === 'loose')).toBe(true)
    expect(Math.max(...ease[0]!) - Math.min(...ease[0]!)).toBeLessThan(1)
  })

  test('leaves out zones the garment doesn’t cover', () => {
    const { zones } = measureWornFit({ parts: [tube({ gap: 0.01, from: 1.08 })], distance: pole, up: 1 })
    expect(zones.map((entry) => entry.zone)).toEqual(['chest'])
    expect(measureWornFit({ parts: [], distance: pole, up: 1 }).zones).toEqual([])
  })
})

describe('the words and the key', () => {
  test('three levels, their limits where the key says', () => {
    expect([0, COMFORTABLE_FROM - 0.1, COMFORTABLE_FROM, LOOSE_FROM - 0.1, LOOSE_FROM, 40].map((ease) => fitLevel({ ease }))).toEqual([
      'tight', 'tight', 'comfortable', 'comfortable', 'loose', 'loose',
    ])
  })

  test('the map shows the key’s own colours, blended only at a limit', () => {
    [1, 9, 20].forEach((ease, at) => {
      wornFitColor({ ease }).forEach((channel, k) => expect(channel).toBeCloseTo(FIT_KEY[at]!.color[k]!, 6))
    })
  })

  test('says it as a sentence', () => {
    const at = (zone: 'chest' | 'waist' | 'sleeves', level: 'tight' | 'loose') => ({ zone, level, ease: 0 })
    expect(wornFitSummary({ zones: [at('chest', 'tight'), at('waist', 'loose'), at('sleeves', 'tight')] })).toBe('Tight at the chest and the sleeves, loose at the waist.')
    expect(wornFitSummary({ zones: [at('chest', 'loose'), at('waist', 'loose')] })).toBe('Loose all over.')
    expect(wornFitSummary({ zones: [{ ...at('chest', 'loose'), ease: 30 }, at('sleeves', 'loose')] })).toBe('Very loose at the chest, loose at the sleeves.')
    expect(wornFitSummary({ zones: [] })).toBe('')
  })
})

describe('a Pattern tee on real figures', () => {
  const fits: Record<string, WornFit> = {}

  beforeAll(async () => {
    const { pattern } = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!

    for (const [avatarId, build] of [['atelier-long', 'female'], ['atelier-house', 'neutral'], ['atelier-broad', 'male']] as const) {
      const body = avatarBodyMesh({ scene: await loadFigureScene({ build }), measurements: avatarMeasurementsFor({ avatarId })! })!
      runDrapeJob({ type: 'drape', job: 1, pattern, body }, (message) => {
        if (message.type !== 'done') return
        const { mesh } = message
        fits[avatarId] = measureWornFit({
          parts: [{ positions: mesh.positions, sleeve: Array.from(mesh.pieceOf, (piece) => /sleeve/.test(mesh.pieceIds[piece]!)) }],
          distance: skinDistance(body),
          up: body.scale[1],
        })
      }, buildBodyField(body))
    }
  }, 60_000)

  test('the same tee is loose on the slim figure and closer on the broad one', () => {
    const chest = (id: string) => fits[id]!.zones.find((entry) => entry.zone === 'chest')!
    expect(chest('atelier-long').level).toBe('loose')
    expect(chest('atelier-broad').level).not.toBe('loose')
    expect(chest('atelier-broad').ease).toBeLessThan(chest('atelier-house').ease)
  })
})
