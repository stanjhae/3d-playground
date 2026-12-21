import { describe, expect, test } from 'vitest'

import { repeatMessage, repeatSpots } from './text-repeat'

const word = { box: { width: 0.3, height: 0.1 }, aspect: 0.9, anchor: { x: 0.5, y: 0.6 }, spacing: 1, angle: 0 }

const DEGREES = Math.PI / 180

/** A point of the side in a word's own axes, in panel heights: along it, and up it. */
function fromWord({ at, spot, aspect, angle }: { at: { x: number; y: number }; spot: { x: number; y: number }; aspect: number; angle: number }) {
  const [dx, dy] = [(at.x - spot.x) * aspect, at.y - spot.y]
  return { along: Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)), up: Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) }
}

/** The barest point along the side's four edges: how far it is past its nearest word, in steps of the spacing asked for. */
function leftover({ box, aspect, spacing, angle, spots }: typeof word & { spots: { x: number; y: number }[] }) {
  const [width, height] = [box.width * aspect, box.height]
  const gap = spacing * height
  const edges = Array.from({ length: 41 }, (_, index) => index / 40).flatMap((at) => [{ x: at, y: 0 }, { x: at, y: 1 }, { x: 0, y: at }, { x: 1, y: at }])

  return Math.max(
    ...edges.map((at) =>
      Math.min(
        ...spots.map((spot) => {
          const { along, up } = fromWord({ at, spot, aspect, angle })
          return Math.max((along - width / 2) / (width + gap), (up - height / 2) / (height + gap))
        }),
      ),
    ),
  )
}

describe('repeatSpots', () => {
  test('the spot nearest the word comes first, and every centre is on the side, as the saved format needs', () => {
    for (const angle of [0, 20 * DEGREES, -70 * DEGREES]) {
      const spots = repeatSpots({ ...word, angle })
      const far = spots.map((spot) => Math.hypot((spot.x - 0.5) * 0.9, spot.y - 0.6))
      expect(far[0]).toBeCloseTo(Math.min(...far))
      expect(spots.length).toBeGreaterThan(6)
      for (const spot of spots) {
        expect(Math.min(spot.x, spot.y)).toBeGreaterThanOrEqual(0)
        expect(Math.max(spot.x, spot.y)).toBeLessThanOrEqual(1)
      }
    }
  })

  test('words square to the side reach all four edges, as far in on one as on the other', () => {
    for (const width of [0.06, 0.2, 0.39, 0.8, 0.95]) {
      for (const spacing of [0.25, 1, 2, 4]) {
        const spots = repeatSpots({ ...word, box: { width, height: 0.1 }, spacing })
        const [xs, ys] = [spots.map((spot) => spot.x), spots.map((spot) => spot.y)]
        expect(Math.min(...xs) - width / 2).toBeLessThanOrEqual(1e-9)
        expect(Math.max(...xs) + width / 2).toBeGreaterThanOrEqual(1 - 1e-9)
        expect(Math.min(...ys) - 0.05).toBeLessThanOrEqual(1e-9)
        expect(Math.max(...ys) + 0.05).toBeGreaterThanOrEqual(1 - 1e-9)
        expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(1)
        expect(Math.min(...ys) + Math.max(...ys)).toBeCloseTo(1)
      }
    }
  })

  test.each([
    ['short', 0.1],
    ['long', 0.39],
    ['nearly as wide as the side', 0.8],
  ])('no point of an edge is more than half a step bare: a %s word, at any slant', (_, width) => {
    for (const aspect of [0.65, 0.9, 1.3]) {
      for (const spacing of [0.25, 1, 2]) {
        for (const degrees of [0, 5, 20, -30, 45, 70, 90, 135, 180]) {
          const grid = { ...word, box: { width, height: 0.1 }, aspect, spacing, angle: degrees * DEGREES }
          expect(leftover({ ...grid, spots: repeatSpots(grid) }), `${aspect} ${spacing}× ${degrees}°`).toBeLessThanOrEqual(0.5)
        }
      }
    }
  })

  test('a spacing that already reaches both edges is kept as asked', () => {
    // Three words of 0.3 with a centre on each edge: steps of half the side, 0.45 heights.
    const spots = repeatSpots({ ...word, spacing: 1.8 })
    expect([...new Set(spots.map((spot) => spot.x.toFixed(3)))].sort()).toEqual(['0.000', '0.500', '1.000'])
  })

  test('words never overlap, and more spacing means fewer of them', () => {
    for (const angle of [0, 20 * DEGREES, 45 * DEGREES, -70 * DEGREES]) {
      const spots = repeatSpots({ ...word, angle })
      for (const [index, a] of spots.entries()) {
        for (const b of spots.slice(index + 1)) {
          const { along, up } = fromWord({ at: b, spot: a, aspect: 0.9, angle })
          expect(along >= 0.27 || up >= 0.1).toBe(true)
        }
      }
      expect(repeatSpots({ ...word, angle, spacing: 3 }).length).toBeLessThan(spots.length)
    }
  })

  test('rows lean the way the words are drawn: clockwise, so the next word along a row sits lower', () => {
    const angle = 20 * DEGREES
    const [first, ...rest] = repeatSpots({ ...word, box: { width: 0.2, height: 0.1 }, angle })
    const next = rest.filter((spot) => fromWord({ at: spot, spot: first!, aspect: 0.9, angle }).up < 1e-6)
    expect(next.length).toBeGreaterThan(0)
    expect(next.every((spot) => Math.sign(spot.x - first!.x) === -Math.sign(spot.y - first!.y))).toBe(true)
  })
})

describe('repeatMessage', () => {
  test('says so when the side’s limit cut it short', () => {
    expect(repeatMessage({ result: { placed: 40, wanted: 61, sides: 'this' }, side: 'front', limit: 40 })).toBe(
      '40 of 61 words fit: a side holds 40 layers. Undo, then add more space or make the word bigger to cover the front.',
    )
    expect(repeatMessage({ result: { placed: 12, wanted: 12, sides: 'all' }, side: 'front', limit: 40 })).toBe('Repeated over every side, 12 words. Undo takes it back.')
  })
})
