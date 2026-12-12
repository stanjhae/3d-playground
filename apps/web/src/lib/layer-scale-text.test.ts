import { describe, expect, test } from 'vitest'

import { layerBox } from './layer-hit'
import { clampLayerScale, layerScaleRange } from './layer-scale'
import { TYPE_SIZES } from './paint-colors'
import { MIN_LETTER_HEIGHT_CM, legibilityNote, letterHeightCm, smallestLegibleTextScale } from './print-resolution'

const word = (scale: number, extra: Record<string, unknown> = {}) =>
  ({ id: 'w', kind: 'text', panel: 'front', content: 'HELLO', face: 'sans', x: 0.5, y: 0.5, scale, rotation: 0, visible: true, locked: false, opacity: 1, color: '#000', ...extra }) as never

const DRESS = { uv: { u0: 0.003906, u1: 0.498047, v0: 0.336156, v1: 0.996094 }, stretchY: 1, panelAspect: 0.748768 }
const TEE_SIZE = { widthCm: 56.4, heightCm: 69.4, measured: true }

describe('text goes smaller than graphics (client clip 12, photo 10, 11 Dec)', () => {
  test('text has its own floor, about 1.5% of its side; graphics keep 5%', () => {
    expect(layerScaleRange({ kind: 'text' }).min).toBe(0.015)
    expect(layerScaleRange({ kind: 'graphic' }).min).toBe(0.05)
    expect(clampLayerScale(0.01, { kind: 'text' })).toBe(0.015)
    expect(clampLayerScale(0.03, { kind: 'text' })).toBe(0.03)
    expect(clampLayerScale(0.03, { kind: 'graphic' })).toBe(0.05)
    expect(clampLayerScale(0.03)).toBe(0.05)
  })

  test('an Extra small preset comes before Small', () => {
    expect(TYPE_SIZES[0]).toMatchObject({ id: 'xsmall', label: 'Extra small' })
    expect(TYPE_SIZES[0].scale).toBeLessThan(TYPE_SIZES[1].scale)
    expect(TYPE_SIZES[0].scale).toBeGreaterThanOrEqual(layerScaleRange({ kind: 'text' }).min)
  })

  test('a small word measures small: its box follows its size below the old 7% floor', () => {
    const small = layerBox({ layer: word(0.02), measure: false })
    const smaller = layerBox({ layer: word(0.03), measure: false })
    expect(small.height).toBeLessThan(smaller.height)
    expect(small.width).toBeLessThan(smaller.width)
  })
})

describe('printed letter height', () => {
  test('Small on a tee front prints letters a few cm tall', () => {
    const height = letterHeightCm({ layer: word(0.07), panelSize: TEE_SIZE })
    expect(height).toBeGreaterThan(4)
    expect(height).toBeLessThan(5)
  })

  test('the smallest legible size keeps letters at least 5 mm tall, and never below the text floor', () => {
    const scale = smallestLegibleTextScale({ layer: word(0.05), panelSize: TEE_SIZE })
    expect(scale).toBe(0.015)
    const tiny = { widthCm: 5, heightCm: 6, measured: true }
    const onTiny = smallestLegibleTextScale({ layer: word(0.05), panelSize: tiny })
    expect(letterHeightCm({ layer: word(onTiny), panelSize: tiny })).toBeCloseTo(MIN_LETTER_HEIGHT_CM, 5)
  })

  test('on the dress, its print frame is the whole pattern (121.6 × 162.4 cm), so 5% is about 11 cm letters', () => {
    const dress = { widthCm: 121.6, heightCm: 162.4, measured: true }
    const height = letterHeightCm({ layer: word(0.05, { surface: DRESS }), panelSize: dress })
    expect(height).toBeGreaterThan(10)
    expect(height).toBeLessThan(12)
  })
})

describe('legibilityNote', () => {
  test('near the limit it says how tall the letters print, and where legibility ends', () => {
    expect(legibilityNote({ letterCm: 0.7, unit: 'cm' })).toBe('Letters print about 0.7 cm tall. Below 0.5 cm a print may not be legible.')
    expect(legibilityNote({ letterCm: 0.7, unit: 'in' })).toBe('Letters print about 0.3 in tall. Below 0.2 in a print may not be legible.')
  })

  test('well above it, nothing is said', () => {
    expect(legibilityNote({ letterCm: 3, unit: 'cm' })).toBeNull()
  })
})
