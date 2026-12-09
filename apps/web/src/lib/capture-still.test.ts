import { describe, expect, test } from 'vitest'

import {
  LOOK_STILL_PRESETS,
  PUBLISHED_STILL_PRESETS,
  canvasHasSceneFromPixels,
  captureFramedStill,
  isLiveStudioCanvas,
  lumaSpread,
  sharpenBoost,
  shouldEnterLook,
  type StudioCanvasProbe,
} from './capture-still'

function probe({
  width = 200,
  height = 200,
  offsetWidth = 200,
  offsetHeight = 200,
  isConnected = true,
  hidden = false,
  className = '',
  parent = null,
  display = 'block',
}: {
  width?: number
  height?: number
  offsetWidth?: number
  offsetHeight?: number
  isConnected?: boolean
  hidden?: boolean
  className?: string
  parent?: StudioCanvasProbe | null
  display?: string
} = {}): StudioCanvasProbe {
  const canvas: StudioCanvasProbe = {
    width,
    height,
    offsetWidth,
    offsetHeight,
    isConnected,
    hidden,
    className,
    parentElement: parent,
    ownerDocument: {
      defaultView: {
        getComputedStyle: () => ({
          display,
          visibility: 'visible',
        }),
      },
    },
  }

  return canvas
}

describe('shouldEnterLook', () => {
  test('blocks an empty still', () => {
    expect(shouldEnterLook({ thumbnailDataUrl: '' })).toBe(false)
  })

  test('lets a framed still enter', () => {
    expect(
      shouldEnterLook({ thumbnailDataUrl: 'data:image/jpeg;base64,abc' }),
    ).toBe(true)
  })
})

describe('isLiveStudioCanvas', () => {
  test('rejects a missing or hidden cloth canvas', () => {
    expect(isLiveStudioCanvas({ canvas: null })).toBe(false)
    expect(
      isLiveStudioCanvas({
        canvas: probe({ offsetWidth: 0, offsetHeight: 0 }),
      }),
    ).toBe(false)
    expect(isLiveStudioCanvas({ canvas: probe({ isConnected: false }) })).toBe(
      false,
    )
    expect(
      isLiveStudioCanvas({
        canvas: probe({ className: 'h-full hidden' }),
      }),
    ).toBe(false)
    expect(
      isLiveStudioCanvas({
        canvas: probe({
          parent: probe({ className: 'hidden', display: 'none' }),
        }),
      }),
    ).toBe(false)
  })

  test('accepts a visible cloth canvas', () => {
    expect(isLiveStudioCanvas({ canvas: probe() })).toBe(true)
  })
})

describe('canvas scene', () => {
  test('a black or empty buffer has no scene', () => {
    expect(lumaSpread({ pixels: [0, 0, 0, 255, 0, 0, 0, 255] })).toBe(0)
    expect(
      canvasHasSceneFromPixels({
        pixels: [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255],
      }),
    ).toBe(false)
  })

  test('a lit cloth has contrast', () => {
    expect(
      canvasHasSceneFromPixels({
        pixels: [12, 10, 8, 255, 240, 236, 220, 255],
      }),
    ).toBe(true)
  })
})

describe('captureFramedStill', () => {
  test('returns empty when the cloth is not live', async () => {
    await expect(captureFramedStill({ canvas: null })).resolves.toBe('')
  })
})

describe('still presets (#179)', () => {
  test('a publication captures front, three-quarter, back, wearer\'s right, wearer\'s left', () => {
    expect(PUBLISHED_STILL_PRESETS).toEqual(['front', 'threeQuarter', 'back', 'left', 'right'])
  })

  test('the local look keeps its three angles', () => {
    expect(LOOK_STILL_PRESETS).toEqual(['front', 'threeQuarter', 'back'])
  })
})

test('a large still raises the pixel ratio just enough for one frame, within limits', () => {
  // A 1200 × 1500 view from a 1440 × 800 canvas: its 4:5 middle is 640 × 800.
  expect(sharpenBoost({ canvas: { width: 1440, height: 800 }, width: 1200, height: 1500 })).toBeCloseTo(1.875, 5)
  // Already enough pixels: as it is.
  expect(sharpenBoost({ canvas: { width: 2880, height: 1800 }, width: 1200, height: 1500 })).toBe(1)
  // Never past 3×, nor past a 4096 px drawing buffer.
  expect(sharpenBoost({ canvas: { width: 400, height: 300 }, width: 1200, height: 1500 })).toBe(3)
  expect(sharpenBoost({ canvas: { width: 2000, height: 1000 }, width: 1200, height: 1500 })).toBeCloseTo(1.5, 5)
  expect(sharpenBoost({ canvas: { width: 3000, height: 1000 }, width: 1200, height: 1500 })).toBeCloseTo(4096 / 3000, 5)
})
