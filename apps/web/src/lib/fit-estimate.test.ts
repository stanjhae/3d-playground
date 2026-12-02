import { describe, expect, test } from 'vitest'

import { avatarMeasurementsFor, AVATAR_PRESETS } from './avatars'
import {
  DEFAULT_FIT_SIZE,
  easeAtHeight,
  easeColor,
  estimateFit,
  feelOf,
  FIT_SIZES,
  fitSummary,
  SIZE_CHART,
  STYLE_EASE,
  ZONE_HEIGHTS,
} from './fit-estimate'
import { GARMENT_IDS } from './design-schema'

const tallMale = avatarMeasurementsFor({ avatarId: 'atelier-tall' })!

describe('fit estimate', () => {
  test('defaults to M, and the chart grows every zone size by size', () => {
    expect(DEFAULT_FIT_SIZE).toBe('M')
    for (let at = 1; at < FIT_SIZES.length; at += 1) {
      for (const zone of ['chest', 'waist', 'hips', 'sleeves'] as const) {
        expect(SIZE_CHART[FIT_SIZES[at]!][zone]).toBeGreaterThan(SIZE_CHART[FIT_SIZES[at - 1]!][zone])
      }
    }
  })

  test('every garment has a style ease', () => {
    for (const id of GARMENT_IDS) expect(STYLE_EASE[id], id).toBeDefined()
  })

  test('ease is the garment’s circumference less the figure’s, zone by zone', () => {
    const fits = estimateFit({ garmentId: 'tee', size: 'M', measurements: tallMale })
    const chest = fits.find((fit) => fit.zone === 'chest')!
    expect(chest.garment).toBe(SIZE_CHART.M.chest + STYLE_EASE.tee!.chest!)
    expect(chest.body).toBe(104)
    expect(chest.ease).toBe(chest.garment - 104)
    // The upper arm is estimated from the chest.
    expect(fits.find((fit) => fit.zone === 'sleeves')!.body).toBeCloseTo(104 * (30 / 98), 1)
  })

  test('a size up is looser everywhere; a garment without sleeves says nothing of them', () => {
    const m = estimateFit({ garmentId: 'coat', size: 'M', measurements: tallMale })
    const l = estimateFit({ garmentId: 'coat', size: 'L', measurements: tallMale })
    m.forEach((fit, index) => expect(l[index]!.ease).toBeGreaterThan(fit.ease))
    expect(estimateFit({ garmentId: 'slip', size: 'M', measurements: tallMale }).map((fit) => fit.zone)).not.toContain('sleeves')
    expect(estimateFit({ garmentId: 'trousers', size: 'M', measurements: tallMale }).map((fit) => fit.zone)).toEqual(['waist', 'hips'])
  })

  test('feels, tight to loose', () => {
    expect(feelOf({ ease: -2 })).toBe('tight')
    expect(feelOf({ ease: 2 })).toBe('snug')
    expect(feelOf({ ease: 7 })).toBe('easy')
    expect(feelOf({ ease: 14 })).toBe('relaxed')
    expect(feelOf({ ease: 25 })).toBe('loose')
  })

  test('the summary reads plainly and suggests a size when it should', () => {
    const tee = estimateFit({ garmentId: 'tee', size: 'M', measurements: tallMale })
    expect(fitSummary({ fits: tee, size: 'M' })).toBe('Snug at the chest, relaxed at the waist and the hips, easy at the sleeves.')

    const tight = estimateFit({ garmentId: 'slip', size: 'XS', measurements: tallMale })
    expect(fitSummary({ fits: tight, size: 'XS' })).toMatch(/^Tight at the chest.*Try S for more room\.$/)

    const huge = estimateFit({ garmentId: 'hoodie', size: 'XXL', measurements: avatarMeasurementsFor({ avatarId: 'atelier-long' })! })
    expect(fitSummary({ fits: huge, size: 'XXL' })).toMatch(/^Loose at .*Try XL for a closer fit\.$/)
  })

  test('every figure and size gives a summary', () => {
    for (const preset of AVATAR_PRESETS) {
      for (const size of FIT_SIZES) {
        const measurements = avatarMeasurementsFor({ avatarId: preset.id })!
        expect(fitSummary({ fits: estimateFit({ garmentId: 'coat', size, measurements }), size }).length).toBeGreaterThan(10)
      }
    }
  })

  test('the map blends the zones by height and colours tight warm, loose cool', () => {
    const fits = estimateFit({ garmentId: 'tee', size: 'M', measurements: tallMale })
    const chest = fits.find((fit) => fit.zone === 'chest')!.ease
    const waist = fits.find((fit) => fit.zone === 'waist')!.ease
    expect(easeAtHeight({ fits, y: 1.4 })).toBe(chest)
    expect(easeAtHeight({ fits, y: ZONE_HEIGHTS.waist })).toBe(waist)
    const between = easeAtHeight({ fits, y: (ZONE_HEIGHTS.chest + ZONE_HEIGHTS.waist) / 2 })
    expect(between).toBeCloseTo((chest + waist) / 2, 6)

    const [tr, , tb] = easeColor({ ease: -6 })
    const [lr, , lb] = easeColor({ ease: 30 })
    expect(tr).toBeGreaterThan(tb)
    expect(lb).toBeGreaterThan(lr)
  })
})
