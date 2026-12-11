import { describe, expect, test } from 'vitest'

import { SKETCH_METHODS, availableMethods, methodInfo } from './methods'

describe('the ways to make an outline', () => {
  test('four methods, in the client’s order', () => {
    expect(SKETCH_METHODS.map((method) => method.label)).toEqual(['Draw digitally', 'Draw on paper', 'Garment modelling points', 'Upload a photo'])
  })

  test('each says what to do in exactly two lines', () => {
    for (const method of SKETCH_METHODS) {
      expect(method.guidance).toHaveLength(2)
      expect(method.guidance.every((line) => line.length > 20 && line.length < 140)).toBe(true)
    }
  })

  test('drawing strokes, placing points, or only editing a traced outline', () => {
    expect(methodInfo('digital').tool).toBe('draw')
    expect(methodInfo('points').tool).toBe('points')
    // A tap on the empty canvas mustn't replace a traced photo with a stroke.
    expect(methodInfo('paper').tool).toBe('edit')
    expect(methodInfo('photo').tool).toBe('edit')
  })

  test('without paper capture, only the two drawn on screen, still in order', () => {
    expect(availableMethods({ capture: false }).map((method) => method.id)).toEqual(['digital', 'points'])
    expect(availableMethods({ capture: true }).map((method) => method.id)).toEqual(['digital', 'paper', 'points', 'photo'])
  })
})
