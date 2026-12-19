import { describe, expect, it } from 'vitest'

import { drawStageNote, isPlacementTap, placeTextPrompt, placementMiss, isTapStroke, surfaceGesture } from './surface-gesture'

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

  it('by touch one finger draws on Orbit too: two fingers turn (client clip 2, 11 Dec)', () => {
    expect(
      surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: false, rotatingView: false, orbiting: true, pointerType: 'touch' }),
    ).toBe('stroke')
    // A mouse on Orbit still turns: the press is for turning there.
    expect(
      surfaceGesture({ designTool: 'draw', wordArmed: false, hitsLayer: false, rotatingView: false, orbiting: true, pointerType: 'mouse' }),
    ).toBe('none')
  })
})

describe('drawStageNote (client clip 2, 11 Dec)', () => {
  it('says which side a finger draws on, and that two fingers turn', () => {
    expect(drawStageNote({ preset: 'front', label: 'Front', touch: true })).toBe('Drawing on the front. Two fingers turn the garment.')
    expect(drawStageNote({ preset: 'left', label: 'Right sleeve', touch: true })).toBe('Drawing on the right sleeve. Two fingers turn the garment.')
    expect(drawStageNote({ preset: 'orbit', label: 'Orbit', touch: true })).toBe('Drawing where you turned it. Two fingers turn the garment.')
  })

  it('with a mouse, only Orbit needs a line: it is for turning, and says how to draw again', () => {
    // A fixed view draws where the pointer is: nothing laid over the garment.
    expect(drawStageNote({ preset: 'threeQuarter', label: '3/4', touch: false })).toBeNull()
    expect(drawStageNote({ preset: 'orbit', label: 'Orbit', touch: false })).toBe('Orbit turns the garment. Pick a view, such as Front, to draw on it.')
  })
})

describe('isPlacementTap (client clip 3, 11 Dec)', () => {
  it('a quick press that stays put places the word', () => {
    expect(isPlacementTap({ from: { x: 100, y: 100 }, to: { x: 104, y: 103 }, elapsedMs: 200 })).toBe(true)
  })

  it('a swipe turns the garment instead', () => {
    expect(isPlacementTap({ from: { x: 100, y: 100 }, to: { x: 160, y: 100 }, elapsedMs: 200 })).toBe(false)
  })

  it('a long rest is not a tap', () => {
    expect(isPlacementTap({ from: { x: 100, y: 100 }, to: { x: 100, y: 100 }, elapsedMs: 900 })).toBe(false)
  })

  it('a finger is given a phone’s touch slop and a slower tap (review of #556)', () => {
    // About 8 dp of drift and most of a second: a tap on an Android phone.
    const sloppy = { from: { x: 100, y: 100 }, to: { x: 108, y: 106 }, elapsedMs: 850 }
    expect(isPlacementTap({ ...sloppy, pointerType: 'touch' })).toBe(true)
    expect(isPlacementTap({ ...sloppy, pointerType: 'pen' })).toBe(true)
    // A mouse keeps the tighter tap.
    expect(isPlacementTap({ ...sloppy, pointerType: 'mouse' })).toBe(false)
    // A finger's swipe still turns the garment.
    expect(isPlacementTap({ from: { x: 100, y: 100 }, to: { x: 130, y: 100 }, elapsedMs: 200, pointerType: 'touch' })).toBe(false)
  })

  it('a press that places nothing says why', () => {
    expect(placementMiss({ from: { x: 100, y: 100 }, to: { x: 160, y: 100 }, elapsedMs: 200, pointerType: 'touch' })).toBe('moved')
    expect(placementMiss({ from: { x: 100, y: 100 }, to: { x: 100, y: 100 }, elapsedMs: 1500, pointerType: 'touch' })).toBe('held')
    expect(placementMiss({ from: { x: 100, y: 100 }, to: { x: 102, y: 100 }, elapsedMs: 200, pointerType: 'touch' })).toBeNull()
  })
})

describe('placeTextPrompt (client clip 3, 11 Dec)', () => {
  it('says where to tap, in words for the pointer', () => {
    expect(placeTextPrompt({ touch: true, hasWord: true })).toBe('Tap the garment where the text goes.')
    expect(placeTextPrompt({ touch: false, hasWord: true })).toBe('Click the garment where the text goes.')
  })

  it('with nothing typed yet, asks for the word first', () => {
    expect(placeTextPrompt({ touch: true, hasWord: false })).toBe('Type your text, then tap the garment where it goes.')
  })

  it('after a press that placed nothing, says why, and the word is still waiting', () => {
    expect(placeTextPrompt({ touch: true, hasWord: true, miss: 'moved' })).toBe('That turned the garment, so the text was not placed. Tap without moving to place it.')
    expect(placeTextPrompt({ touch: false, hasWord: true, miss: 'held' })).toBe('That was held, so the text was not placed. Click and let go to place it.')
  })
})

describe('Pockets & buttons', () => {
  it('a press on a print never takes it: the trim tool owns the press, or the garment turns', () => {
    for (const pointerType of ['mouse', 'touch']) {
      expect(surfaceGesture({ designTool: 'trims', wordArmed: false, hitsLayer: true, rotatingView: false, pointerType })).toBe('none')
      expect(surfaceGesture({ designTool: 'trims', wordArmed: true, hitsLayer: false, rotatingView: false, pointerType })).toBe('none')
    }
  })
})
