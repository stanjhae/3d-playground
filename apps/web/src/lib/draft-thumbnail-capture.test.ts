import { Scene } from 'three'
import { describe, expect, it } from 'vitest'

import { thumbnailFrontView } from './draft-thumbnail-capture'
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
