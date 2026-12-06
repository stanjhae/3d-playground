import { afterEach, describe, expect, test, vi } from 'vitest'

import { SKETCH_EXAMPLES } from './examples'
import { loadSketch, saveSketch } from './store'

describe('keeping a design’s sketch in this browser', () => {
  const items = new Map<string, string>()

  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    },
  })

  afterEach(() => items.clear())

  test('saved, then loaded as it was', () => {
    const sketch = SKETCH_EXAMPLES[0]!.sketch
    saveSketch({ designId: 'd1', sketch })
    expect(loadSketch({ designId: 'd1' })).toEqual(sketch)
    expect(loadSketch({ designId: 'd2' })).toBeNull()
  })

  test('anything stored that isn’t a sketch reads as none', () => {
    items.set('flv.sketch.v1.bad', '{"v":1,"mirror":true,"points":[{"x":"a"}]}')
    items.set('flv.sketch.v1.worse', 'not json')
    expect(loadSketch({ designId: 'bad' })).toBeNull()
    expect(loadSketch({ designId: 'worse' })).toBeNull()
  })
})
