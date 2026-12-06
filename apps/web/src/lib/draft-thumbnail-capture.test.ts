import { Scene } from 'three'
import { describe, expect, it, test } from 'vitest'

import { thumbnailFrontView, unpremultipliedRows } from './draft-thumbnail-capture'
import { STUDIO_CAMERA, modelSeat, stillSeat } from './studio-camera'

describe('the My Studio card still’s camera', () => {
  it('fits a real model by its own size, as a publish still does', () => {
    const modelFrame = { min: [-0.4, 0.2, -0.2], max: [0.4, 1.6, 0.2], sleeves: {} } as const
    expect(thumbnailFrontView({ scene: new Scene(), modelFrame, framing: 'figure' })).toEqual(
      modelSeat({ preset: 'front', frame: modelFrame, live: false }),
    )
  })

  it('takes the tee from its front still seat', () => {
    expect(thumbnailFrontView({ scene: new Scene(), framing: 'garment' })).toEqual({
      seat: [...stillSeat({ preset: 'front' })],
      target: [...STUDIO_CAMERA.target],
    })
  })

  it('falls back to the figure’s front seat before the figure is in the scene', () => {
    expect(thumbnailFrontView({ scene: new Scene(), framing: 'figure' }).seat).toEqual([...stillSeat({ preset: 'front', framing: 'figure' })])
  })
})

describe('the still’s pixels, as WebGL reads them', () => {
  test('rows come out top first, and colour is no longer multiplied by alpha', () => {
    // 1×2: GL's first row is the bottom one.
    const pixels = new Uint8Array([
      // bottom: half-covered red, premultiplied
      100, 0, 0, 128,
      // top: opaque blue
      0, 0, 200, 255,
    ])
    const rows = unpremultipliedRows({ pixels, width: 1, height: 2 })
    expect([...rows.slice(0, 4)]).toEqual([0, 0, 200, 255])
    expect(rows[4]).toBe(199)
    expect([...rows.slice(5, 8)]).toEqual([0, 0, 128])
  })

  test('a fully clear pixel stays clear, so the card fill shows through', () => {
    const rows = unpremultipliedRows({ pixels: new Uint8Array([0, 0, 0, 0]), width: 1, height: 1 })
    expect([...rows]).toEqual([0, 0, 0, 0])
  })
})
