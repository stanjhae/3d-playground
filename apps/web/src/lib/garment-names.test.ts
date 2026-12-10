import { describe, expect, test } from 'vitest'

import { GARMENT_FIT_LABELS } from './flv-copy'
import { getGarment, listRailGarments } from './garments'
import { garmentCategory } from './landing-demo'

describe('garment names and fits (expert audit P1-8)', () => {
  test('the coat model is a zip jacket, under Outerwear, and keeps its id', () => {
    const jacket = getGarment({ garmentId: 'coat' })
    expect(jacket.id).toBe('coat')
    expect(jacket.label).toBe('Zip jacket')
    expect(jacket.longLabel).toBe('Funnel-neck zip jacket')
    expect(garmentCategory({ garmentId: 'coat' })).toBe('outerwear')
  })

  test('every garment on the rail names its own fit, none a blanket one', () => {
    const fits = GARMENT_FIT_LABELS as Partial<Record<string, string>>

    for (const garment of listRailGarments()) {
      expect(fits[garment.id], garment.id).toBeTruthy()
      expect(fits[garment.id], garment.id).not.toMatch(/^(Classic|Relaxed) Fit$/)
    }

    expect(fits.tee).toBe('Regular fit')
    expect(fits.coat).toBe('Boxy, drop shoulder')
    expect(fits.dress).toBe('Fit-and-flare')
    expect(fits.trousers).toBe('Straight wide leg')
  })
})
