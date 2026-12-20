import { describe, expect, test } from 'vitest'

import {
  FRAME_HANDLE_NAMES,
  FRAME_STALK_PX,
  FRAME_TARGET_PX,
  type Pt,
  frameMirrored,
  framePoints,
  frameReach,
  hitFrame,
  placeActionBar,
  snapToCentreLine,
  snapTurn,
  turnDegrees,
  turnFromDrag,
  turnKeyStep,
} from './selection-frame'

const deg = (d: number) => (d * Math.PI) / 180

/** A 100 × 60 px frame centred at (200, 200), unturned: top-left, top-right, bottom-right, bottom-left. */
const box: [Pt, Pt, Pt, Pt] = [
  { x: 150, y: 170 },
  { x: 250, y: 170 },
  { x: 250, y: 230 },
  { x: 150, y: 230 },
]

describe('framePoints', () => {
  test('the rotate handle sits a stalk above the top edge, sides at the middles', () => {
    const points = framePoints({ corners: box, stretches: true })
    expect(points.centre).toEqual({ x: 200, y: 200 })
    expect(points.stalk.from).toEqual({ x: 200, y: 170 })
    expect(points.stalk.to).toEqual({ x: 200, y: 170 - FRAME_STALK_PX })
    expect(points.edges).toEqual([
      { x: 200, y: 170 },
      { x: 250, y: 200 },
      { x: 200, y: 230 },
      { x: 150, y: 200 },
    ])
    expect(points.rotateBelow).toBe(false)
  })

  test('a frame that does not stretch has no side handles', () => {
    expect(framePoints({ corners: box, stretches: false }).edges).toBeNull()
  })

  test('near the top of its bounds the stalk hangs below instead', () => {
    const points = framePoints({ corners: box, stretches: false, bounds: { left: 0, top: 160, right: 400, bottom: 400 } })
    expect(points.rotateBelow).toBe(true)
    expect(points.stalk.to).toEqual({ x: 200, y: 230 + FRAME_STALK_PX })
  })

  test('a turned frame carries its stalk out along its own up', () => {
    // Turned 90° clockwise on screen: the frame's top edge is now on the right.
    const turned: [Pt, Pt, Pt, Pt] = [
      { x: 230, y: 150 },
      { x: 230, y: 250 },
      { x: 170, y: 250 },
      { x: 170, y: 150 },
    ]
    const points = framePoints({ corners: turned, stretches: false })
    expect(points.stalk.to.x).toBeCloseTo(230 + FRAME_STALK_PX)
    expect(points.stalk.to.y).toBeCloseTo(200)
  })
})

describe('hitFrame', () => {
  const points = framePoints({ corners: box, stretches: true })

  test('every handle answers within a 44 px target, however small it is drawn', () => {
    const reach = FRAME_TARGET_PX / 2 - 1
    expect(hitFrame({ points, at: { x: 150 - reach, y: 170 } })).toBe('top-left')
    expect(hitFrame({ points, at: { x: 250 + 15, y: 170 - 15 } })).toBe('top-right')
    expect(hitFrame({ points, at: { x: 250, y: 230 + reach } })).toBe('bottom-right')
    expect(hitFrame({ points, at: { x: 150, y: 230 } })).toBe('bottom-left')
    expect(hitFrame({ points, at: { x: 250 + reach, y: 200 } })).toBe('right')
    expect(hitFrame({ points, at: { x: 150 - 10, y: 200 } })).toBe('left')
    expect(hitFrame({ points, at: { x: 200, y: 140 - reach } })).toBe('rotate')
  })

  test('just past the reach is nothing', () => {
    expect(hitFrame({ points, at: { x: 150 - FRAME_TARGET_PX / 2 - 2, y: 170 - FRAME_TARGET_PX / 2 } })).toBeNull()
  })

  test('the middle half always moves, even on a mark smaller than a finger', () => {
    const tiny = framePoints({
      corners: [
        { x: 195, y: 195 },
        { x: 205, y: 195 },
        { x: 205, y: 205 },
        { x: 195, y: 205 },
      ],
      stretches: true,
    })
    expect(hitFrame({ points: tiny, at: { x: 200, y: 200 } })).toBe('move')
    // Its corner still answers from just outside it.
    expect(hitFrame({ points: tiny, at: { x: 212, y: 212 } })).toBe('bottom-right')
  })

  test('the frame body away from handles moves', () => {
    expect(hitFrame({ points, at: { x: 225, y: 215 } })).toBe('move')
  })

  test('a corner wins over a side at the same distance', () => {
    const small = framePoints({
      corners: [
        { x: 180, y: 190 },
        { x: 220, y: 190 },
        { x: 220, y: 210 },
        { x: 180, y: 210 },
      ],
      stretches: true,
    })
    // 20 px from the top-right corner and 20 px from the right side's middle.
    expect(hitFrame({ points: small, at: { x: 240, y: 190 } })).toBe('top-right')
  })

  test('every handle has a name', () => {
    expect(Object.values(FRAME_HANDLE_NAMES).every((name) => name.length > 0)).toBe(true)
    expect(FRAME_HANDLE_NAMES.rotate).toBe('Rotate handle')
  })
})

describe('turning', () => {
  test('a quarter sweep clockwise on screen turns the item a quarter clockwise (positive, as the artwork draws it)', () => {
    const turn = turnFromDrag({ centre: { x: 0, y: 0 }, from: { x: 0, y: -50 }, to: { x: 50, y: 0 }, start: 0 })
    expect(turn).toBeCloseTo(Math.PI / 2)
  })

  test('seen mirrored, the same sweep turns the other way', () => {
    const turn = turnFromDrag({ centre: { x: 0, y: 0 }, from: { x: 0, y: -50 }, to: { x: 50, y: 0 }, start: 0, mirrored: true })
    expect(turn).toBeCloseTo(-Math.PI / 2)
  })

  test('crossing the back never jumps a whole turn', () => {
    const turn = turnFromDrag({ centre: { x: 0, y: 0 }, from: { x: -50, y: -1 }, to: { x: -50, y: 1 }, start: 0 })
    expect(Math.abs(turn)).toBeLessThan(0.1)
  })

  test('mirrored frames are told apart', () => {
    expect(frameMirrored(box)).toBe(false)
    expect(frameMirrored([box[1], box[0], box[3], box[2]])).toBe(true)
  })

  test('snaps gently at 0, 45 and 90 degrees, and lets go past 5', () => {
    expect(snapTurn({ rotation: deg(3) })).toEqual({ rotation: 0, snapped: 0 })
    expect(snapTurn({ rotation: deg(43) }).snapped).toBe(45)
    expect(snapTurn({ rotation: deg(43) }).rotation).toBeCloseTo(deg(45))
    expect(snapTurn({ rotation: deg(-88) }).snapped).toBe(270)
    expect(snapTurn({ rotation: deg(92) }).rotation).toBeCloseTo(deg(90))
    expect(snapTurn({ rotation: deg(20) })).toEqual({ rotation: deg(20), snapped: null })
    expect(snapTurn({ rotation: deg(51) }).snapped).toBeNull()
  })

  test('degrees read 0 to 359', () => {
    expect(turnDegrees(deg(-45))).toBe(315)
    expect(turnDegrees(deg(360))).toBe(0)
    expect(turnDegrees(-0)).toBe(0)
  })

  test('Alt + arrows turn a degree, Shift fifteen; other keys do not', () => {
    expect(turnKeyStep({ key: 'ArrowRight', altKey: true, shiftKey: false })).toBeCloseTo(deg(1))
    expect(turnKeyStep({ key: 'ArrowLeft', altKey: true, shiftKey: true })).toBeCloseTo(-deg(15))
    expect(turnKeyStep({ key: 'ArrowLeft', altKey: false, shiftKey: false })).toBeNull()
    expect(turnKeyStep({ key: 'ArrowUp', altKey: true, shiftKey: false })).toBeNull()
    expect(turnKeyStep({ key: 'ArrowLeft', altKey: true, shiftKey: false, metaKey: true })).toBeNull()
  })
})

describe('snapToCentreLine', () => {
  test('pulls a centre near x 0.5 onto it', () => {
    expect(snapToCentreLine({ x: 0.505 })).toEqual({ x: 0.5, snapped: true })
    expect(snapToCentreLine({ x: 0.53 })).toEqual({ x: 0.53, snapped: false })
  })
})

describe('placeActionBar', () => {
  const stage = { left: 0, top: 0, right: 392, bottom: 600 }
  const bar = { width: 220, height: 48 }

  test('above the selection by default, centred and kept in the stage', () => {
    const at = placeActionBar({ frame: { left: 100, top: 200, right: 300, bottom: 320 }, stage, bar })
    expect(at.side).toBe('above')
    expect(at.top + bar.height).toBeLessThanOrEqual(200)
    expect(at.left).toBe(90)
  })

  test('clear of the stage\'s own notes: below when a note sits where it would go above', () => {
    const note = { left: 60, top: 120, right: 330, bottom: 160 }
    const at = placeActionBar({ frame: { left: 100, top: 200, right: 300, bottom: 320 }, stage, bar, avoid: [note] })
    expect(at.side).toBe('below')
    expect(at.top).toBeGreaterThanOrEqual(320)
  })

  test('never on a note, even when the selection fills the stage and no side fits', () => {
    const note = { left: 12, top: 64, right: 200, bottom: 98 }
    const apart = (at: { left: number; top: number }) =>
      at.left + bar.width <= note.left || note.right <= at.left || at.top + bar.height <= note.top || note.bottom <= at.top

    for (const frame of [
      { left: 10, top: 10, right: 382, bottom: 590 },
      { left: 10, top: 100, right: 382, bottom: 590 },
      { left: 100, top: -40, right: 380, bottom: 560 },
    ]) {
      const at = placeActionBar({ frame, stage, bar, avoid: [note] })
      expect(apart(at), JSON.stringify(at)).toBe(true)
      expect(at.top).toBeGreaterThanOrEqual(stage.top)
      expect(at.top + bar.height).toBeLessThanOrEqual(stage.bottom)
    }
  })

  test('below it near the stage top', () => {
    const at = placeActionBar({ frame: { left: 100, top: 20, right: 300, bottom: 200 }, stage, bar })
    expect(at.side).toBe('below')
    expect(at.top).toBeGreaterThanOrEqual(200)
  })

  test('to one side when neither above nor below has room', () => {
    const wide = { left: 0, top: 0, right: 1200, bottom: 600 }
    const at = placeActionBar({ frame: { left: 100, top: 20, right: 500, bottom: 580 }, stage: wide, bar })
    expect(at.side).toBe('right')
    expect(at.left).toBeGreaterThanOrEqual(500)
  })

  test('on the left near the right edge', () => {
    const wide = { left: 0, top: 0, right: 1200, bottom: 600 }
    const at = placeActionBar({ frame: { left: 800, top: 20, right: 1150, bottom: 580 }, stage: wide, bar })
    expect(at.side).toBe('left')
    expect(at.left + bar.width).toBeLessThanOrEqual(800)
  })

  test('never leaves a 392 px stage, even by a selection at its edge', () => {
    const at = placeActionBar({ frame: { left: 300, top: 300, right: 392, bottom: 400 }, stage, bar })
    expect(at.left).toBeGreaterThanOrEqual(0)
    expect(at.left + bar.width).toBeLessThanOrEqual(392)
  })

  test('the reach covers every handle, rotate included', () => {
    const points = framePoints({ corners: box, stretches: true })
    const reach = frameReach({ points })
    expect(reach.top).toBe(170 - FRAME_STALK_PX - FRAME_TARGET_PX / 2)
    expect(reach.left).toBe(150 - FRAME_TARGET_PX / 2)
    expect(reach.bottom).toBe(230 + FRAME_TARGET_PX / 2)
  })
})
