import { describe, expect, it } from 'vitest'

import { isTapStroke, surfaceGesture } from './surface-gesture'

describe('surfaceGesture', () => {
  it('inks only with the Draw tool on', () => {
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: false, rotatingView: false })).toBe('stroke')

    for (const designTool of ['text', 'graphics', 'upload'] as const) {
      expect(surfaceGesture({ designTool, wordArmed: false, hitsLayer: false, rotatingView: false })).toBe('none')
    }
  })

  it('leaves the press to the orbit while Rotate view is held', () => {
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: true, rotatingView: true })).toBe('none')
    expect(surfaceGesture({ designTool: 'graphics', wordArmed: false, hitsLayer: true, rotatingView: true })).toBe('none')
  })

  it('with Draw on, a stroke that starts on a placed graphic draws instead of dragging it (audit, 10 Dec)', () => {
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: true, rotatingView: false })).toBe('stroke')
  })

  it('drags a placed graphic with the other tools', () => {
    for (const designTool of ['text', 'graphics', 'upload'] as const) {
      expect(surfaceGesture({ designTool, wordArmed: false, hitsLayer: true, rotatingView: false })).toBe('drag-layer')
    }
  })

  it('places an armed word on bare cloth, but a press on a mark grabs the mark', () => {
    expect(surfaceGesture({ designTool: 'text', wordArmed: true, hitsLayer: false, rotatingView: false })).toBe('place-text')
    expect(surfaceGesture({ designTool: 'text', wordArmed: true, hitsLayer: true, rotatingView: false })).toBe('drag-layer')
  })

  it('turns instead of drawing on the 3D cloth while the camera is on Orbit', () => {
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: false, rotatingView: false, orbiting: true })).toBe('none')
    // A view such as Front draws again; the flat panels never orbit.
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: false, rotatingView: false, orbiting: false })).toBe('stroke')
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: false, rotatingView: false })).toBe('stroke')
    // With Draw on, a mark under the press never moves: the press turns the view.
    expect(surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: true, rotatingView: false, orbiting: true })).toBe('none')
    // Another tool still grabs it on purpose.
    expect(surfaceGesture({ designTool: 'graphics', wordArmed: false, hitsLayer: true, rotatingView: false, orbiting: true })).toBe('drag-layer')
  })
})

describe('isTapStroke', () => {
  it('a press that never moved is a tap, a line is not', () => {
    expect(isTapStroke({ points: [] })).toBe(true)
    expect(isTapStroke({ points: [{ x: 0.4, y: 0.5 }] })).toBe(true)
    expect(isTapStroke({ points: [{ x: 0.4, y: 0.5 }, { x: 0.403, y: 0.502 }] })).toBe(true)
    expect(isTapStroke({ points: [{ x: 0.4, y: 0.5 }, { x: 0.43, y: 0.5 }] })).toBe(false)
  })
})
