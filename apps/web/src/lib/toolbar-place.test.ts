import { describe, expect, test } from 'vitest'

import { placeToolbar } from './toolbar-place'

const viewport = { width: 1440, height: 900 }
const bounds = { left: 420, top: 80, right: 1000, bottom: 880 }
const frame = { left: 460, top: 140, right: 960, bottom: 720 }
const size = { width: 240, height: 40 }

describe('placeToolbar', () => {
  test('sits above the item, centred on it, inside its panel', () => {
    const placed = placeToolbar({ mark: { top: 400, bottom: 500, x: 700 }, size, frame, bounds, viewport, preferBelow: false })
    expect(placed).toEqual({ left: 580, top: 352 })
  })

  test('goes below an item at the top of its panel rather than over the side’s name', () => {
    const placed = placeToolbar({ mark: { top: 150, bottom: 260, x: 700 }, size, frame, bounds, viewport, preferBelow: false })
    expect(placed.top).toBe(268)
  })

  test('keeps below when asked, and goes above when below has no room', () => {
    expect(placeToolbar({ mark: { top: 400, bottom: 500, x: 700 }, size, frame, bounds, viewport, preferBelow: true }).top).toBe(508)
    expect(placeToolbar({ mark: { top: 400, bottom: 700, x: 700 }, size, frame, bounds, viewport, preferBelow: true }).top).toBe(352)
  })

  test('never runs past the flat sides’ left edge onto the tools', () => {
    const placed = placeToolbar({ mark: { top: 400, bottom: 500, x: 470 }, size, frame, bounds, viewport, preferBelow: false })
    expect(placed.left).toBe(464)
  })

  test('a panel narrower than the toolbar centres it within the flat sides instead', () => {
    const narrow = { left: 440, top: 140, right: 640, bottom: 400 }
    const placed = placeToolbar({ mark: { top: 200, bottom: 260, x: 450 }, size, frame: narrow, bounds, viewport, preferBelow: false })
    expect(placed.left).toBe(424)
    expect(placed.top).toBe(152)
  })

  test('an item filling its panel puts the toolbar just outside it, in the flat sides', () => {
    const placed = placeToolbar({ mark: { top: 150, bottom: 715, x: 700 }, size, frame, bounds, viewport, preferBelow: false })
    expect(placed.top).toBe(102)
  })
})
