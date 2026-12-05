import { describe, expect, test } from 'vitest'

import { COVER_UNDER, skinCover, uncoveredIndex } from './avatar-cover'

/** A tube of cloth round the y axis (triangles, 9 floats each), or the part of it from `from` to `to` (radians). */
function tube({ radius, from = 0, to = Math.PI * 2 }: { radius: number; from?: number; to?: number }) {
  const out: number[] = []
  const segments = 48
  const [y0, y1] = [-0.3, 0.3]

  for (let s = 0; s < segments; s += 1) {
    const a = from + ((to - from) * s) / segments
    const b = from + ((to - from) * (s + 1)) / segments
    const p = (angle: number, y: number) => [Math.cos(angle) * radius, y, Math.sin(angle) * radius]
    out.push(...p(a, y0), ...p(b, y0), ...p(b, y1), ...p(a, y0), ...p(b, y1), ...p(a, y1))
  }

  return new Float32Array(out)
}

/** One skin vertex 10cm out along +x from the axis at the origin. */
function cover({ cloth, hideable = 1, pokeLimit, enclosureReach }: { cloth: Float32Array; hideable?: number; pokeLimit?: number; enclosureReach?: number }) {
  return skinCover({
    enclosureReach: enclosureReach === undefined ? undefined : new Float32Array([enclosureReach]),
    positions: new Float32Array([0.1, 0, 0]),
    axes: new Float32Array([0, 0, 0]),
    hideable: new Uint8Array([hideable]),
    pokeLimit: pokeLimit === undefined ? undefined : new Float32Array([pokeLimit]),
    cloth,
  })
}

describe('skinCover', () => {
  test('skin the cloth wraps round is left out', () => {
    const { covered, depth } = cover({ cloth: tube({ radius: 0.12 }) })
    expect(covered[0]).toBe(1)
    expect(depth[0]).toBe(0)
  })

  test('skin poking out through the cloth sinks to just behind it', () => {
    const { covered, depth } = cover({ cloth: tube({ radius: 0.07 }) })
    expect(covered[0]).toBe(0)
    expect(depth[0]).toBeCloseTo(0.03 + COVER_UNDER, 3)
  })

  test('skin in an opening, with cloth on one side only, stays drawn', () => {
    // Cloth over the +x side (the skin's), none on the far side of the axis.
    const { covered, depth } = cover({ cloth: tube({ radius: 0.12, from: -Math.PI / 3, to: Math.PI / 3 }) })
    expect(covered[0]).toBe(0)
    expect(depth[0]).toBe(0)
  })

  test('cloth deeper under the skin than its limit is an edge under bare skin: left be', () => {
    const { covered, depth } = cover({ cloth: tube({ radius: 0.07 }), pokeLimit: 0.02 })
    expect(covered[0]).toBe(0)
    expect(depth[0]).toBe(0)
  })

  test('cloth all round the limb (a sleeve) is poked through however deep', () => {
    const { depth, enclosed } = cover({ cloth: tube({ radius: 0.07 }), pokeLimit: 0.02, enclosureReach: 0.15 })
    expect(enclosed[0]).toBe(1)
    expect(depth[0]).toBeCloseTo(0.03 + COVER_UNDER, 3)
  })

  test('cloth on one side only (an armhole edge) is not a sleeve: the limit holds', () => {
    // Cloth over the skin's side only: in front, behind and opposite the axis there is none.
    const { depth, enclosed } = cover({ cloth: tube({ radius: 0.07, from: -0.4, to: 0.4 }), pokeLimit: 0.02, enclosureReach: 0.15 })
    expect(enclosed[0]).toBe(0)
    expect(depth[0]).toBe(0)
  })

  test('skin that is always drawn (a face, a hand) is never covered', () => {
    const { covered, depth } = cover({ cloth: tube({ radius: 0.12 }), hideable: 0 })
    expect(covered[0]).toBe(0)
    expect(depth[0]).toBe(0)
  })

  test('without cloth nothing is covered', () => {
    const { covered } = cover({ cloth: new Float32Array() })
    expect(covered[0]).toBe(0)
  })
})

describe('uncoveredIndex', () => {
  test('drops only triangles with every corner covered', () => {
    const index = [0, 1, 2, 1, 2, 3]
    const covered = new Uint8Array([1, 1, 1, 0])
    expect(uncoveredIndex({ index, covered })).toEqual([1, 2, 3])
  })
})
