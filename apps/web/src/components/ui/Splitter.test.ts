import { describe, expect, test } from 'vitest'

import { nearestStop, stepToStop } from './Splitter'

describe('a splitter with stops', () => {
  const stops = [120, 315, 530]

  test('the arrow keys step a stop at a time, and stay put past the last', () => {
    expect(stepToStop({ value: 315, stops, direction: 1 })).toBe(530)
    expect(stepToStop({ value: 315, stops, direction: -1 })).toBe(120)
    expect(stepToStop({ value: 530, stops, direction: 1 })).toBe(530)
    expect(stepToStop({ value: 120, stops, direction: -1 })).toBe(120)
    // From between stops, the next one each way.
    expect(stepToStop({ value: 200, stops, direction: 1 })).toBe(315)
    expect(stepToStop({ value: 200, stops, direction: -1 })).toBe(120)
  })

  test('a drag lets go onto the nearest stop', () => {
    expect(nearestStop({ value: 140, stops })).toBe(120)
    expect(nearestStop({ value: 300, stops })).toBe(315)
    expect(nearestStop({ value: 450, stops })).toBe(530)
  })
})
