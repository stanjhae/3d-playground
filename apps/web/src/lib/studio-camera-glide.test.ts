import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { endClothGlide, GLIDE_REACH, glideToCloth, glideView, mayGlide, useClothGlide } from './studio-camera-glide'

const still = { reducedMotion: false, turning: false, preset: 'threeQuarter' } as const

describe('when the camera may glide to the chest', () => {
  test('on a tap, from any whole-garment view', () => {
    for (const preset of ['front', 'threeQuarter', 'back', 'orbit'] as const) {
      expect(mayGlide({ ...still, preset })).toBe(true)
    }
  })

  test('never with reduced motion, under a hand, or from a sleeve close-up', () => {
    expect(mayGlide({ ...still, reducedMotion: true })).toBe(false)
    expect(mayGlide({ ...still, turning: true })).toBe(false)
    expect(mayGlide({ ...still, preset: 'left' })).toBe(false)
    expect(mayGlide({ ...still, preset: 'right' })).toBe(false)
  })
})

test('it comes closer along the same direction, aimed at the chest', () => {
  const view = { position: [1, 1.5, 2] as [number, number, number], target: [0, 1, 0] as [number, number, number], distance: Math.hypot(1, 0.5, 2) }
  const near = glideView({ view, box: { min: [-0.3, 0.7, -0.1], max: [0.3, 1.5, 0.1] } })
  const offset = near.position.map((value, axis) => value - near.target[axis]!)

  expect(near.target[1]).toBeGreaterThan(1.1)
  expect(near.target[1]).toBeLessThan(1.4)
  expect(Math.hypot(...offset)).toBeCloseTo(view.distance * GLIDE_REACH, 9)
  offset.forEach((value, axis) => expect(value).toBeCloseTo((view.position[axis]! - view.target[axis]!) * GLIDE_REACH, 9))
})

describe('the glide itself', () => {
  beforeEach(() => useClothGlide.setState({ near: false, turning: false }))
  afterEach(() => vi.unstubAllGlobals())

  test('a tap brings it in, leaving the choice takes it back', () => {
    glideToCloth({ preset: 'front' })
    expect(useClothGlide.getState().near).toBe(true)
    endClothGlide()
    expect(useClothGlide.getState().near).toBe(false)
  })

  test('a tap while a hand turns the model changes nothing', () => {
    useClothGlide.setState({ turning: true })
    glideToCloth({ preset: 'orbit' })
    expect(useClothGlide.getState().near).toBe(false)
  })

  test('reduced motion: the camera stays', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    glideToCloth({ preset: 'front' })
    expect(useClothGlide.getState().near).toBe(false)
  })
})
