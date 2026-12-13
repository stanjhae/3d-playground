import { describe, expect, test } from 'vitest'

import { TRIM_TARGET_PX, distanceToQuad, isTap, pickTrimOnScreen } from './trim-tap-pick'

const box = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
]

describe('picking a trim by a tap on the 3D garment', () => {
  test('a tap is a press that lifts within 6 px and 700 ms', () => {
    expect(isTap({ from: { x: 0, y: 0 }, to: { x: 4, y: 4 }, ms: 100 })).toBe(true)
    expect(isTap({ from: { x: 0, y: 0 }, to: { x: 7, y: 0 }, ms: 100 })).toBe(false)
    expect(isTap({ from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, ms: 701 })).toBe(false)
  })

  test('measures from a box: 0 inside it, to its nearest side outside', () => {
    expect(distanceToQuad({ x: 5, y: 5 }, box(0, 0, 10, 10))).toBe(0)
    expect(distanceToQuad({ x: 15, y: 5 }, box(0, 0, 10, 10))).toBe(5)
  })

  test('a large pocket answers only on itself', () => {
    const trims = [{ id: 'pocket-1', quad: box(100, 100, 80, 90), depth: 2 }]
    expect(pickTrimOnScreen({ tap: { x: 140, y: 140 }, trims, touch: true })).toBe('pocket-1')
    expect(pickTrimOnScreen({ tap: { x: 185, y: 140 }, trims, touch: true })).toBeNull()
  })

  test('a small button is a finger’s width (44 px) by touch, and 24 px by mouse', () => {
    const trims = [{ id: 'button-1', quad: box(100, 100, 10, 10), depth: 2 }]
    // 17 px out from its 10 px disc makes 44 across.
    expect((TRIM_TARGET_PX.touch - 10) / 2).toBe(17)
    expect(pickTrimOnScreen({ tap: { x: 126, y: 105 }, trims, touch: true })).toBe('button-1')
    expect(pickTrimOnScreen({ tap: { x: 129, y: 105 }, trims, touch: true })).toBeNull()
    expect(pickTrimOnScreen({ tap: { x: 116, y: 105 }, trims, touch: false })).toBe('button-1')
    expect(pickTrimOnScreen({ tap: { x: 126, y: 105 }, trims, touch: false })).toBeNull()
  })

  test('a long thin zip is a finger wide along its length', () => {
    const trims = [{ id: 'zip-1', quad: box(100, 50, 6, 200), depth: 2 }]
    expect(pickTrimOnScreen({ tap: { x: 120, y: 150 }, trims, touch: true })).toBe('zip-1')
  })

  test('a button on a pocket: the tap on the button picks it, the rest of the pocket picks the pocket', () => {
    const trims = [
      { id: 'pocket-1', quad: box(100, 100, 80, 90), depth: 2.0 },
      { id: 'button-1', quad: box(135, 105, 10, 10), depth: 1.995 },
    ]
    expect(pickTrimOnScreen({ tap: { x: 140, y: 110 }, trims, touch: true })).toBe('button-1')
    expect(pickTrimOnScreen({ tap: { x: 140, y: 170 }, trims, touch: true })).toBe('pocket-1')
  })

  test('where two overlap on screen at different depths, the nearer the camera', () => {
    const trims = [
      { id: 'far', quad: box(100, 100, 50, 50), depth: 2.4 },
      { id: 'near', quad: box(110, 110, 60, 60), depth: 2.0 },
    ]
    expect(pickTrimOnScreen({ tap: { x: 130, y: 130 }, trims, touch: false })).toBe('near')
  })

  test('a tap right on one beats one it is only near', () => {
    const trims = [
      { id: 'button-1', quad: box(100, 100, 10, 10), depth: 1.9 },
      { id: 'pocket-1', quad: box(120, 90, 60, 60), depth: 2.0 },
    ]
    expect(pickTrimOnScreen({ tap: { x: 122, y: 105 }, trims, touch: true })).toBe('pocket-1')
  })

  test('nothing answers on bare cloth', () => {
    expect(pickTrimOnScreen({ tap: { x: 0, y: 0 }, trims: [{ id: 'pocket-1', quad: box(100, 100, 80, 90), depth: 2 }], touch: true })).toBeNull()
  })
})
