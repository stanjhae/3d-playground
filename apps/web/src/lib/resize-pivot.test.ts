import { describe, expect, test } from 'vitest'

import { resizePivot } from './resize-pivot'

const square = [
  { x: 100, y: 100 },
  { x: 200, y: 100 },
  { x: 200, y: 200 },
  { x: 100, y: 200 },
] as const

describe('resizePivot', () => {
  test('a pocket measures from the corner across from the one held', () => {
    expect(resizePivot({ pivot: 'opposite', corner: 0, anchors: { corners: square, centre: { x: 150, y: 150 } } })).toEqual({ x: 200, y: 200 })
    expect(resizePivot({ pivot: 'opposite', corner: 3, anchors: { corners: square, centre: { x: 150, y: 150 } } })).toEqual({ x: 200, y: 100 })
  })

  test('a print measures from its centre', () => {
    expect(resizePivot({ pivot: 'centre', corner: 1, anchors: { corners: square, centre: { x: 150, y: 150 } } })).toEqual({ x: 150, y: 150 })
  })

  test('a far corner off the cloth: the centre stands in, so the near handle still resizes', () => {
    const corners = [square[0], square[1], null, square[3]]
    expect(resizePivot({ pivot: 'opposite', corner: 0, anchors: { corners, centre: { x: 150, y: 150 } } })).toEqual({ x: 150, y: 150 })
  })

  test('a centre off the cloth: the corners’ middle stands in', () => {
    expect(resizePivot({ pivot: 'centre', corner: 0, anchors: { corners: square, centre: null } })).toEqual({ x: 150, y: 150 })
    expect(resizePivot({ pivot: 'opposite', corner: 0, anchors: { corners: [square[0], null, null, square[3]], centre: null } })).toEqual({ x: 100, y: 150 })
  })

  test('nothing to measure from: null, and the handle is not drawn', () => {
    expect(resizePivot({ pivot: 'centre', corner: 0, anchors: { corners: [square[0], null, null, null], centre: null } })).toBeNull()
  })
})
