import { describe, expect, test } from 'vitest'

import { GARMENT_IDS } from './design-schema'
import { DEFAULT_FIT_SIZE, FIT_SIZES, SIZE_CHART, sizeToTry, SLEEVED } from './fit-estimate'

describe('garment sizes', () => {
  test('defaults to M, and the chart grows every zone size by size', () => {
    expect(DEFAULT_FIT_SIZE).toBe('M')
    for (let at = 1; at < FIT_SIZES.length; at += 1) {
      for (const zone of ['chest', 'waist', 'hips', 'sleeves'] as const) {
        expect(SIZE_CHART[FIT_SIZES[at]!][zone]).toBeGreaterThan(SIZE_CHART[FIT_SIZES[at - 1]!][zone])
      }
    }
  })

  test('the sleeved garments are garments', () => {
    for (const id of SLEEVED) expect(GARMENT_IDS).toContain(id)
  })

  test('suggests a size up where it is tight, a size down where it is loose all over, and none past the ends', () => {
    expect(sizeToTry({ size: 'M', levels: ['tight', 'loose'] })).toEqual({ size: 'L', gives: 'more room' })
    expect(sizeToTry({ size: 'XXL', levels: ['tight'] })).toBeNull()
    expect(sizeToTry({ size: 'M', levels: ['loose', 'loose'] })).toEqual({ size: 'S', gives: 'a closer fit' })
    expect(sizeToTry({ size: 'XS', levels: ['loose'] })).toBeNull()
    expect(sizeToTry({ size: 'M', levels: ['comfortable', 'loose'] })).toBeNull()
    expect(sizeToTry({ size: 'M', levels: [] })).toBeNull()
  })
})
