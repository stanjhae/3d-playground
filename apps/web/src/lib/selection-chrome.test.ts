import { describe, expect, test } from 'vitest'

import {
  ACTIVE_OUTLINE_FADE_MS,
  ACTIVE_OUTLINE_HOLD_MS,
  ACTIVE_OUTLINE_OPACITY,
  activeOutlineOpacity,
  panelFrameAt,
} from './selection-chrome'

/** The active side's outline on the cloth (collaborator, 5 Dec: red lines on the dress). */
describe('active side outline', () => {
  const at = (sinceSwitchMs: number, extra: Partial<Parameters<typeof activeOutlineOpacity>[0]> = {}) =>
    activeOutlineOpacity({ designing: true, capturingAngles: false, pointerOverPanel: false, sinceSwitchMs, ...extra })

  test('is hidden at rest, when no side was just picked', () => {
    expect(at(Infinity)).toEqual({ opacity: 0, nextChangeMs: null })
  })

  test('shows at 60% for a moment after a side switch, then fades out in steps', () => {
    expect(at(0)).toEqual({ opacity: ACTIVE_OUTLINE_OPACITY, nextChangeMs: ACTIVE_OUTLINE_HOLD_MS })
    expect(ACTIVE_OUTLINE_OPACITY).toBe(0.6)

    const seen: number[] = []
    let since = 0

    // Follow the schedule it gives, as the studio does.
    for (let guard = 0; guard < 20; guard += 1) {
      const { opacity, nextChangeMs } = at(since)
      seen.push(opacity)

      if (nextChangeMs === null) {
        break
      }

      expect(nextChangeMs).toBeGreaterThan(0)
      since += nextChangeMs
    }

    expect(since).toBe(ACTIVE_OUTLINE_FADE_MS)
    expect(seen.at(-1)).toBe(0)
    // Strictly fading, never brighter than the first frame.
    seen.slice(1).forEach((opacity, index) => expect(opacity).toBeLessThan(seen[index]!))
    expect(seen.length).toBeGreaterThanOrEqual(4)
  })

  test('stays while the pointer is over that side in 2D, and goes once it leaves', () => {
    expect(at(Infinity, { pointerOverPanel: true })).toEqual({ opacity: ACTIVE_OUTLINE_OPACITY, nextChangeMs: null })
    expect(at(5000, { pointerOverPanel: false }).opacity).toBe(0)
  })

  test('never shows outside the design step or while stills are captured', () => {
    for (const since of [0, 500, Infinity]) {
      expect(at(since, { pointerOverPanel: true, capturingAngles: true })).toEqual({ opacity: 0, nextChangeMs: null })
      expect(at(since, { pointerOverPanel: true, designing: false })).toEqual({ opacity: 0, nextChangeMs: null })
    }
  })

  test('a clock running backwards counts as just switched', () => {
    expect(at(-50).opacity).toBe(ACTIVE_OUTLINE_OPACITY)
  })
})

describe('the 2D panel under the pointer', () => {
  const frame = (panel: string | null) =>
    ({
      closest: (selector: string) => (selector === '[data-panel-frame]' && panel ? { dataset: { panelFrame: panel } } : null),
    }) as unknown as EventTarget

  test('is the side whose panel frame holds the target', () => {
    expect(panelFrameAt(frame('back'))).toBe('back')
    expect(panelFrameAt(frame(null))).toBeNull()
    // A side's thumbnail or tab names its side too.
    const thumbnail = { closest: (selector: string) => (selector === '[data-panel-target]' ? { dataset: { panelTarget: 'left' } } : null) } as unknown as EventTarget
    expect(panelFrameAt(thumbnail)).toBe('left')
    expect(panelFrameAt(null)).toBeNull()
    // A text node or the window has no `closest`.
    expect(panelFrameAt({} as EventTarget)).toBeNull()
  })
})
