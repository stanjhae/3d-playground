import { describe, expect, test } from 'vitest'

import { SKETCH_METHODS, availableMethods, methodAfter, methodInfo } from './methods'

describe('the ways to make an outline', () => {
  test('four methods, in the client’s order, each short enough for four buttons across a phone', () => {
    expect(SKETCH_METHODS.map((method) => method.label)).toEqual(['Draw', 'Paper', 'Points', 'Photo'])
    expect(SKETCH_METHODS.every((method) => method.label.length <= 8)).toBe(true)
  })

  test('each says what to do in one plain sentence', () => {
    for (const method of SKETCH_METHODS) {
      expect(method.sentence.length).toBeGreaterThan(40)
      expect(method.sentence.length).toBeLessThan(150)
      // One sentence: a single full stop, at the end.
      expect(method.sentence.match(/\./g)).toHaveLength(1)
      expect(method.sentence.endsWith('.')).toBe(true)
    }
  })

  test('each shows its own gesture: a stroke, a point dragged, a photo traced', () => {
    expect(methodInfo('digital').gesture).toBe('stroke')
    expect(methodInfo('points').gesture).toBe('drag')
    expect(methodInfo('paper').gesture).toBe('trace')
    expect(methodInfo('photo').gesture).toBe('trace')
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

describe('the highlighted method is what a touch does (client, 18 Dec)', () => {
  test('a blank drawing opens with nothing chosen: the method comes first', () => {
    expect(methodAfter({ method: null, event: { type: 'open', points: 0 } })).toBeNull()
  })

  test('an existing outline opens on Points: touches move its points', () => {
    expect(methodAfter({ method: null, event: { type: 'open', points: 10 } })).toBe('points')
    expect(methodInfo(methodAfter({ method: null, event: { type: 'open', points: 10 } })!).tool).toBe('points')
  })

  test('an example opens on Points, whichever method was chosen', () => {
    for (const method of ['digital', 'paper', 'points', 'photo', null] as const) {
      expect(methodAfter({ method, event: { type: 'example' } })).toBe('points')
    }
  })

  test('a finished stroke switches the highlight from Draw to Points', () => {
    expect(methodAfter({ method: 'digital', event: { type: 'stroke' } })).toBe('points')
  })

  test('a traced photo stays on its method, whose touches only edit the outline; clearing keeps the method', () => {
    expect(methodAfter({ method: 'photo', event: { type: 'trace' } })).toBe('photo')
    expect(methodInfo('photo').tool).toBe('edit')
    expect(methodAfter({ method: 'paper', event: { type: 'trace' } })).toBe('paper')
    expect(methodAfter({ method: 'digital', event: { type: 'clear' } })).toBe('digital')
  })
})
