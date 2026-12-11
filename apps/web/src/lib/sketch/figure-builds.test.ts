import { describe, expect, test } from 'vitest'

import { FIGURE_BUILDS, FIGURE_GUIDES, figureShapes } from './figure'

/** Half the body's width at the shapes named, mm. */
function halfWidth(build: 'female' | 'male', name: string) {
  const shape = figureShapes(build).find((entry) => entry.name === name)!
  return shape.kind === 'capsule' ? (shape.ax === shape.bx ? shape.r * shape.sx : Math.max(Math.abs(shape.ax), Math.abs(shape.bx)) + shape.r) : shape.rx
}

describe('the figure on the canvas', () => {
  test('offers a female and a male build', () => {
    expect(FIGURE_BUILDS.map((build) => build.id)).toEqual(['female', 'male'])
  })

  test('each is a whole body: head, neck, shoulders, torso, hips, both arms and legs', () => {
    for (const { id } of FIGURE_BUILDS) {
      const names = figureShapes(id).map((shape) => shape.name)
      expect(names).toEqual(expect.arrayContaining(['head', 'neck', 'shoulders', 'torso', 'hips', 'arm-left', 'arm-right', 'leg-left', 'leg-right']))
    }
  })

  test('the female build has wider hips and a narrower chest and shoulders than the male', () => {
    expect(halfWidth('female', 'hips')).toBeGreaterThan(halfWidth('male', 'hips'))
    expect(halfWidth('female', 'torso')).toBeLessThan(halfWidth('male', 'torso'))
    expect(halfWidth('female', 'shoulders')).toBeLessThan(halfWidth('male', 'shoulders'))
  })

  test('the level lines run top to bottom, each named', () => {
    const heights = FIGURE_GUIDES.map((guide) => guide.y)
    expect([...heights].sort((a, b) => b - a)).toEqual(heights)
    expect(FIGURE_GUIDES.map((guide) => guide.label)).toEqual(['Shoulder', 'Underarm', 'Waist', 'Hip', 'Knee'])
  })
})
