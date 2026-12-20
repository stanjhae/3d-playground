import { beforeEach, describe, expect, test } from 'vitest'

import { gridMove, numberedNames, recentSwatches } from '../components/editor/ColourChoice'
import { useRecentColours } from './colour-input'
import { PALETTE_BASE, PALETTE_COLUMNS, PALETTE_STANDARD, PALETTE_TINTS, colourName, hexToHsv, hsvToHex, tickColour } from './colour-palette'
import { type RampRecipe, oklabDistance, oklchOf, rampColours } from './colour-ramp'
import { INK_COLORS } from './paint-colors'

/** How each column's five steps were made; change one here and copy the colours the test prints. */
const RECIPES: Record<string, RampRecipe> = {
  stone: { hue: 85, chroma: 0.022, from: 0.94, to: 0.5 },
  slate: { hue: 262, chroma: 0.04, from: 0.87, to: 0.39 },
  grey: { hue: 0, chroma: 0, from: 0.91, to: 0.35 },
  sand: { hue: 78, chroma: 0.075, from: 0.89, to: 0.33 },
  gold: { hue: 88, chroma: 0.14, from: 0.93, to: 0.45 },
  clay: { hue: 40, chroma: 0.14, from: 0.92, to: 0.36 },
  rose: { hue: 10, chroma: 0.16, from: 0.92, to: 0.26 },
  olive: { hue: 125, chroma: 0.1, from: 0.93, to: 0.33 },
  teal: { hue: 195, chroma: 0.09, from: 0.93, to: 0.31 },
  blue: { hue: 258, chroma: 0.15, from: 0.92, to: 0.36 },
}
const ALL = [...PALETTE_BASE, ...PALETTE_TINTS.flat(), ...PALETTE_STANDARD]

describe('the palette (K1)', () => {
  test('ten columns of five, and every house colour is in the base row', () => {
    expect(PALETTE_COLUMNS).toHaveLength(10)
    expect(PALETTE_TINTS).toHaveLength(5)
    expect(PALETTE_STANDARD).toHaveLength(10)
    expect(INK_COLORS.filter((ink) => !PALETTE_BASE.includes(ink))).toEqual([])
  })

  test.each(PALETTE_COLUMNS.map((column) => [column.family, column] as const))('%s: the shipped steps are the ones the ramp makes', (family, column) => {
    const ramp = rampColours(RECIPES[family]!)
    expect(column.steps).toEqual(ramp.map((step) => step.hex))
    expect(ramp.every((step) => step.inGamut)).toBe(true)
  })

  test.each(PALETTE_COLUMNS.map((column) => [column.family, column.steps] as const))('%s: each step is darker than the last, by the same amount', (_, steps) => {
    const lightness = steps.map((hex) => oklchOf({ hex }).l)
    const drops = lightness.slice(1).map((l, index) => lightness[index]! - l)
    expect(Math.min(...drops)).toBeGreaterThan(0.08)
    expect(Math.max(...drops) - Math.min(...drops)).toBeLessThan(0.01)
  })

  test('no two swatches look the same, and no two share a name', () => {
    expect(ALL.every(({ value }) => /^#[0-9a-f]{6}$/.test(value))).toBe(true)
    expect(new Set(ALL.map(({ value }) => value)).size).toBe(ALL.length)
    expect(new Set(ALL.map(({ name }) => name)).size).toBe(ALL.length)
    const close = ALL.flatMap((a, index) => ALL.slice(index + 1).filter((b) => oklabDistance({ a: a.value, b: b.value }) < 0.02).map((b) => `${a.name} / ${b.name}`))
    expect(close).toEqual([])
  })

  test('the tick shows on every swatch, 4.5:1 or better', () => {
    expect(tickColour({ hex: '#ffffff' })).toBe('#000000')
    expect(tickColour({ hex: '#1f2a44' })).toBe('#ffffff')
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    const light = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => sum + weight * linear(Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255), 0)
    for (const { value } of ALL) {
      const [high, low] = [light(value), light(tickColour({ hex: value }))].sort((a, b) => b - a) as [number, number]
      expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('colour names', () => {
  test('a palette colour has its own name; any other gets the nearest everyday words, never a hex code', () => {
    expect(colourName({ color: PALETTE_COLUMNS[8]!.steps[1]! })).toBe('Light teal')
    expect(colourName({ color: '#1F2A44' })).toBe('Navy')
    expect(colourName({ color: '#e3242b' })).toBe('Red')
    expect(colourName({ color: '#2a7f62' })).toBe('Green')
    expect(colourName({ color: 'nope' })).toBe('Custom colour')
  })

  test('two of the same name are told apart by number', () => {
    expect(numberedNames({ names: ['Green, recent', 'Red, recent', 'Green, recent'] })).toEqual(['Green, recent', 'Red, recent', 'Green, recent 2'])
  })
})

describe('recent colours', () => {
  beforeEach(() => useRecentColours.setState({ recents: [] }))

  test('not repeated when on the palette already; the colour in use leads when nothing else shows it', () => {
    expect(recentSwatches({ current: '#123456', shown: ['#ffffff'], recents: ['#ABCDEF', '#ffffff', '#000001'] })).toEqual([
      { color: '#123456', kind: 'current' },
      { color: '#abcdef', kind: 'recent' },
      { color: '#000001', kind: 'recent' },
    ])
    expect(recentSwatches({ current: '#000001', shown: [], recents: ['#abcdef', '#000001'] }).map((entry) => entry.color)).toEqual(['#abcdef', '#000001'])
  })

  test('ten at most', () => {
    const recents = Array.from({ length: 12 }, (_, index) => `#0000${10 + index}`)
    expect(recentSwatches({ current: '#ffffff', shown: ['#ffffff'], recents })).toHaveLength(10)
    expect(recentSwatches({ current: '#123456', shown: [], recents })).toHaveLength(10)
  })

  test('a visit to the custom picker leaves its last colour, not every one tried', () => {
    const { use } = useRecentColours.getState()
    use({ color: '#111111' })
    use({ color: '#222222' })
    use({ color: '#333333', instead: '#222222' })
    expect(useRecentColours.getState().recents).toEqual(['#333333', '#111111'])
  })
})

describe('arrow keys', () => {
  const move = (key: string, row: number, column: number, ctrlKey = false) => gridMove({ key, ctrlKey, row, column, lengths: [10, 10, 3] })

  test('one swatch at a time, stopping at the edges and at a short row’s end', () => {
    expect(move('ArrowRight', 0, 0)).toEqual({ row: 0, column: 1 })
    expect(move('ArrowRight', 0, 9)).toEqual({ row: 0, column: 9 })
    expect(move('ArrowUp', 0, 4)).toEqual({ row: 0, column: 4 })
    expect(move('ArrowDown', 1, 7)).toEqual({ row: 2, column: 2 })
  })

  test('Home and End along the row, with Ctrl the whole grid; other keys are left alone', () => {
    expect(move('End', 0, 2)).toEqual({ row: 0, column: 9 })
    expect(move('End', 0, 2, true)).toEqual({ row: 2, column: 2 })
    expect(move('Home', 2, 2, true)).toEqual({ row: 0, column: 0 })
    expect(move('Enter', 0, 0)).toBeNull()
  })
})

describe('the custom picker', () => {
  test('hex to hue, saturation and brightness, and back unchanged', () => {
    for (let value = 0; value < 0x1000000; value += 4099) {
      const hex = `#${value.toString(16).padStart(6, '0')}`
      expect(hsvToHex(hexToHsv({ hex }))).toBe(hex)
    }
  })
})
