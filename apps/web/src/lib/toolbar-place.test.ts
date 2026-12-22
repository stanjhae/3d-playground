import { describe, expect, test } from 'vitest'

import { dockToolbar, placeToolbar } from './toolbar-place'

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

  test('a toolbar wider than the flat sides stays on screen rather than run off it', () => {
    // A 392 px phone: the Flat view's canvas between 24 px gutters, a 370 px toolbar.
    const phone = { width: 392, height: 850 }
    const box = { left: 24, top: 120, right: 368, bottom: 500 }
    const placed = placeToolbar({ mark: { top: 300, bottom: 340, x: 300 }, size: { width: 370, height: 44 }, frame: box, bounds: box, viewport: phone, preferBelow: false })
    expect(placed.left).toBeGreaterThanOrEqual(8)
    expect(placed.left + 370).toBeLessThanOrEqual(392 - 8)
  })
})

describe('dockToolbar (a phone’s Flat view, 21 Dec)', () => {
  const phone = { width: 392, height: 850 }
  // The side between the Flat view's gutters, and the zoom's row under it.
  const side = { left: 79, top: 225, right: 313, bottom: 513 }
  const row = { left: 36, top: 525, right: 356, bottom: 573 }

  test('a toolbar wider than the side docks in the row under it, off the cloth', () => {
    const placed = dockToolbar({ size: { width: 258, height: 42 }, frame: side, dock: row, viewport: phone })!
    expect(placed.top).toBeGreaterThanOrEqual(side.bottom)
    expect(placed.left).toBe(67)
    expect(placed.top).toBe(528)
  })

  test('stays on screen when the row is wider than the toolbar is not', () => {
    const placed = dockToolbar({ size: { width: 370, height: 84 }, frame: side, dock: row, viewport: phone })!
    expect(placed.left).toBeGreaterThanOrEqual(8)
    expect(placed.left + 370).toBeLessThanOrEqual(392 - 8)
    expect(placed.top).toBe(row.top)
  })

  test('a side with room across keeps the toolbar riding beside the item', () => {
    const wide = { left: 460, top: 140, right: 960, bottom: 720 }
    expect(dockToolbar({ size: { width: 258, height: 42 }, frame: wide, dock: { left: 460, top: 730, right: 960, bottom: 770 }, viewport: { width: 1440, height: 900 } })).toBeNull()
    expect(dockToolbar({ size: { width: 258, height: 42 }, frame: side, dock: null, viewport: phone })).toBeNull()
  })
})
