import { describe, expect, test } from 'vitest'

import { placementFor } from './place'
import type { PatternPlacement } from './pattern-document'

/** A 400 mm wide band, 40 mm tall: a ring about 64 mm round the axis. */
const BAND: [number, number][] = [
  [-200, 0],
  [200, 0],
  [200, 40],
  [-200, 40],
]

const at = (place: PatternPlacement, point: [number, number]) => placementFor({ place, outline: BAND })(point)

describe('a wrap turned round its axis', () => {
  const still: PatternPlacement = { anchor: 'neck', wrap: 'cylinder', offset: [0, 0, 0], rot: 0 }

  test('no turn puts the band’s middle at the front, as before', () => {
    const [x, , z] = at(still, [0, 20])
    expect(Math.abs(x)).toBeLessThan(0.001)
    expect(z).toBeGreaterThan(0)
  })

  test('a turn of half its length takes the middle round to the back, the same height and radius', () => {
    const before = at(still, [0, 20])
    const after = at({ ...still, offset: [200, 0, 0] }, [0, 20])

    expect(after[1]).toBeCloseTo(before[1], 4)
    expect(after[2]).toBeLessThan(0)
    // The ends, which met at the back, meet at the front.
    const end = at({ ...still, offset: [200, 0, 0] }, [200, 20])
    expect(end[2]).toBeGreaterThan(0)
    expect(Math.abs(end[0])).toBeLessThan(0.002)
  })

  test('a plane piece still slides across by the same offset', () => {
    const plane: PatternPlacement = { anchor: 'front', wrap: 'plane', offset: [0, 0, 0], rot: 0 }
    // On the round drape body a plane torso piece starts wrapped (`round-drape.test.ts`).
    const a = placementFor({ place: plane, outline: BAND, shape: 'flat' })([0, 0])
    const b = placementFor({ place: { ...plane, offset: [50, 0, 0] }, outline: BAND, shape: 'flat' })([0, 0])
    expect(b[0] - a[0]).toBeCloseTo(0.05, 4)
  })
})
