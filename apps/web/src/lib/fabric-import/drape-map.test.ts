import { describe, expect, test } from 'vitest'

import { BASE_FABRIC_IDS } from '../fabrics'
import { drapeFabricFor } from '../pattern/fabric-drape'
import { PATTERN_FABRICS } from '../pattern/pattern-document'
import { BEND_BANDS, DRAPE_CALIBRATION, FALLBACK_PRESET, bendBand, closestPatternFabric, fallbackPresetFor } from './drape-map'

describe('closestPatternFabric', () => {
  test('the calibration covers every pattern cloth, once', () => {
    expect(Object.keys(DRAPE_CALIBRATION).sort()).toEqual([...PATTERN_FABRICS].sort())
  })

  test('each cloth’s own typical numbers map back to it', () => {
    for (const [drape, profile] of Object.entries(DRAPE_CALIBRATION)) {
      const bend = profile.bendBand === 0 ? 1 : BEND_BANDS[profile.bendBand - 1]
      expect(closestPatternFabric({ hints: { source: 'browzwear', weightGsm: profile.weightGsm, thicknessMm: profile.thicknessMm, bend, knit: profile.knit } }).drape).toBe(drape)
    }
  })

  test.each([
    // Declared weight and thickness only (U3M 1.1 physics).
    [{ weightGsm: 55, thicknessMm: 0.12 }, 'chiffon'],
    [{ weightGsm: 410, thicknessMm: 0.8 }, 'denim'],
    [{ weightGsm: 190, thicknessMm: 0.65, knit: true }, 'jersey'],
    [{ weightGsm: 900 }, 'firm'],
    [{ weightGsm: 120 }, 'satin'],
    // Measured stiffness (Browzwear) separates cloths of one weight: a limp
    // 50 g/m² is chiffon, a crisp one organza.
    [{ weightGsm: 48, bend: 2 }, 'chiffon'],
    [{ weightGsm: 48, bend: 60 }, 'organza'],
    // A low stretch stiffness reads as a knit.
    [{ weightGsm: 180, stretch: 40 }, 'jersey'],
    [{ weightGsm: 180, stretch: 400 }, 'linen'],
  ] as const)('%o drapes as %s', (hints, drape) => {
    expect(closestPatternFabric({ hints: { source: 'u3m', ...hints } }).drape).toBe(drape)
  })

  test('says what it rests on', () => {
    expect(closestPatternFabric({ hints: { source: 'none' } })).toEqual({ drape: 'jersey', basis: 'default' })
    expect(closestPatternFabric({ hints: { source: 'u3m', weightGsm: 400 } }).basis).toBe('weight')
    expect(closestPatternFabric({ hints: { source: 'browzwear', weightGsm: 400, bend: 300 } }).basis).toBe('measured')
  })

  test('bend bands are ordered and open-ended', () => {
    expect([0, 4.9, 5, 29, 30, 149, 150, 599, 600, 10_000].map((bend) => bendBand({ bend }))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
  })
})

describe('fallbackPresetFor', () => {
  test('every drape has a base preset, and that preset drapes as the same cloth or one close to it', () => {
    for (const drape of PATTERN_FABRICS) {
      const preset = fallbackPresetFor({ drape })
      expect(BASE_FABRIC_IDS).toContain(preset)
      // Round trip through the studio's own render-to-drape map.
      const back = drapeFabricFor({ fabricId: preset })
      expect(back === drape || ['woven', 'fleece'].includes(drape), `${drape} → ${preset} → ${back}`).toBe(true)
    }

    expect(Object.keys(FALLBACK_PRESET).sort()).toEqual([...PATTERN_FABRICS].sort())
  })
})
