import { describe, expect, test } from 'vitest'

import { coverRect, layoutMatchupCard } from './matchup-card'
import { SHARE_CARD } from './share-card'

/** A rough measure: each character is about half the font size, as in Inter Tight. */
const measure = (text: string, font: string) => text.length * Number(font.match(/(\d+)px/)![1]) * 0.45

describe('the matchup card layout', () => {
  const layout = layoutMatchupCard({ measure })

  test('two 4:5 frames side by side, inside the card', () => {
    const [first, second] = layout.frames
    expect(first.width / first.height).toBeCloseTo(4 / 5)
    expect(second.y).toBe(first.y)
    expect(second.x).toBeGreaterThan(first.x + first.width)
    expect(second.x + second.width).toBeLessThanOrEqual(SHARE_CARD.width)
    expect(first.y).toBeGreaterThanOrEqual(0)
    expect(first.y + first.height).toBeLessThanOrEqual(SHARE_CARD.height)
  })

  test('the "or" sits between the frames', () => {
    const [first, second] = layout.frames
    expect(layout.badge.x).toBeGreaterThan(first.x + first.width - layout.badge.radius)
    expect(layout.badge.x).toBeLessThan(second.x + layout.badge.radius)
  })

  test('the words stay left of the frames and inside the card', () => {
    const limit = layout.frames[0].x

    for (const run of [...layout.heading, ...layout.lines]) {
      expect(run.x + measure(run.text, run.font)).toBeLessThan(limit)
    }

    expect(layout.call.box.x + layout.call.box.width).toBeLessThan(limit)
    expect(layout.call.box.y + layout.call.box.height).toBeLessThan(SHARE_CARD.height)
  })

  test('a wide font steps the heading down rather than running into the frames', () => {
    const wide = layoutMatchupCard({ measure: (text, font) => measure(text, font) * 1.3 })
    expect(wide.heading[0]!.font).not.toBe(layout.heading[0]!.font)
  })
})

describe('cover', () => {
  test('a tall image fills the frame and is centred', () => {
    expect(coverRect({ frame: { x: 0, y: 0, width: 400, height: 500 }, width: 800, height: 1200 })).toEqual({ x: 0, y: -50, width: 400, height: 600 })
  })
})
