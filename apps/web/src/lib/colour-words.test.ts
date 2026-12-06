import { describe, expect, test } from 'vitest'

import { colourWords } from './colour-words'

describe('colourWords', () => {
  test('uses the house palette’s own names', () => {
    expect(colourWords({ color: '#1f2a44' })).toBe('navy')
    expect(colourWords({ color: '#6B1D2A' })).toBe('oxblood')
    expect(colourWords({ color: '#ffffff' })).toBe('white')
  })

  test('names the bare cloth and the neutrals', () => {
    expect(colourWords({ color: '#f3efe6' })).toBe('off-white')
    expect(colourWords({ color: '#000' })).toBe('black')
    expect(colourWords({ color: '#808080' })).toBe('grey')
    expect(colourWords({ color: '#cfcfcf' })).toBe('light grey')
  })

  test('names other colours by their hue and lightness', () => {
    expect(colourWords({ color: '#e0141f' })).toBe('red')
    expect(colourWords({ color: '#2e9e4f' })).toBe('green')
    expect(colourWords({ color: '#1e5a2a' })).toBe('dark green')
    expect(colourWords({ color: '#2a5fd6' })).toBe('blue')
    expect(colourWords({ color: '#0d1a40' })).toBe('navy')
    expect(colourWords({ color: '#6b3a12' })).toBe('brown')
    expect(colourWords({ color: '#f7b7d2' })).toBe('light pink')
  })

  test('gives nothing for what is not a colour', () => {
    expect(colourWords({ color: null })).toBeNull()
    expect(colourWords({ color: 'tomato' })).toBeNull()
  })
})
