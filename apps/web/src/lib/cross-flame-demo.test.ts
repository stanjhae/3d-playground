import { describe, expect, test } from 'vitest'

import { createCrossFlameDemoDocument } from './cross-flame-demo'
import { isSafeLayerSrc } from './look-thumbnail'

describe('createCrossFlameDemoDocument', () => {
  test('seeds a calm tee with safe graphic srcs', () => {
    const document = createCrossFlameDemoDocument()

    expect(document.garmentId).toBe('tee')
    const graphics = document.layers.filter((layer) => layer.kind === 'graphic')
    // One small mark, leaving room for the visitor's own (client feedback, 11 Dec).
    expect(graphics).toHaveLength(1)
    expect(graphics.every((layer) => layer.kind === 'graphic' && layer.scale <= 0.2)).toBe(true)

    for (const layer of graphics) {
      if (layer.kind === 'graphic') {
        expect(isSafeLayerSrc({ src: layer.src })).toBe(true)
      }
    }
  })
})
