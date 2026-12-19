import { describe, expect, test } from 'vitest'

import { repeatMessage, repeatSpots } from './text-repeat'

const word = { box: { width: 0.3, height: 0.1 }, aspect: 0.9, anchor: { x: 0.5, y: 0.6 }, spacing: 1, angle: 0 }

describe('repeatSpots', () => {
  test('the word itself comes first, and every other word is on the side', () => {
    const spots = repeatSpots(word)
    expect(spots[0]).toEqual({ x: 0.5, y: 0.6 })
    expect(spots.length).toBeGreaterThan(6)
    for (const spot of spots) {
      expect(Math.min(spot.x, spot.y)).toBeGreaterThanOrEqual(0)
      expect(Math.max(spot.x, spot.y)).toBeLessThanOrEqual(1)
    }
  })

  test('words never overlap, and more spacing means fewer of them', () => {
    const spots = repeatSpots(word)
    for (const [index, a] of spots.entries()) {
      for (const b of spots.slice(index + 1)) {
        expect(Math.abs(a.x - b.x) >= 0.3 || Math.abs(a.y - b.y) >= 0.1).toBe(true)
      }
    }
    expect(repeatSpots({ ...word, spacing: 3 }).length).toBeLessThan(spots.length)
  })

  test('an angle turns the whole grid on the cloth, not skewed by the side’s shape', () => {
    const nearest = repeatSpots({ ...word, angle: Math.PI / 2 })[1]!
    // The row above is now beside the word: one height and one gap across, in panel heights.
    expect(Math.abs(nearest.x - 0.5) * 0.9).toBeCloseTo(0.2)
    expect(nearest.y).toBeCloseTo(0.6)
  })

  test('rows lean the way the words are drawn: clockwise, so the next word along a row sits lower', () => {
    // A gap of 2.5 cm on a 1 m side: the next word along is 11.5 cm on, turned by the angle.
    const step = 0.1 * 0.9 + 0.025
    const spots = repeatSpots({ ...word, box: { width: 0.1, height: 0.1 }, spacing: 0.25, angle: 0.3 })
    const next = { x: 0.5 + (step * Math.cos(0.3)) / 0.9, y: 0.6 - step * Math.sin(0.3) }
    expect(spots.some((spot) => Math.hypot(spot.x - next.x, spot.y - next.y) < 1e-9)).toBe(true)
  })
})

describe('repeatMessage', () => {
  test('says so when the side’s limit cut it short', () => {
    expect(repeatMessage({ result: { placed: 40, wanted: 61, sides: 'this' }, side: 'front', limit: 40 })).toBe(
      '40 of 61 words fit: a side holds 40 layers. Undo, then add more space or make the word bigger to cover the front.',
    )
    expect(repeatMessage({ result: { placed: 12, wanted: 12, sides: 'all' }, side: 'front', limit: 40 })).toBe('Repeated over every side, 12 words. Undo takes it back.')
  })
})
