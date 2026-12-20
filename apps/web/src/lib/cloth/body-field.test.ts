import { SphereGeometry } from 'three'
import { describe, expect, test } from 'vitest'

import { type BodyField, type BodyMesh, buildBodyField, skinDistance } from './body-field'
import { simulateCloth } from './solver'

/** A ball 20 cm across its radius, its middle 1 m up, its seam split as a model's is. */
function ball(): BodyMesh {
  const geometry = new SphereGeometry(0.2, 48, 32).translate(0, 1, 0)
  return { key: 'ball', positions: Float32Array.from(geometry.getAttribute('position').array), index: Uint32Array.from(geometry.getIndex()!.array), scale: [1, 1] }
}

function cellAt(field: BodyField, at: readonly [number, number, number]) {
  const [i, j, k] = at.map((value, axis) => Math.round((value - field.origin[axis]!) / field.cell)) as [number, number, number]
  const point = [i, j, k].map((n, axis) => field.origin[axis]! + n * field.cell)
  return { value: field.distance[i + field.size[0] * (j + field.size[1] * k)]!, exact: Math.hypot(point[0]!, point[1]! - 1, point[2]!) - 0.2 }
}

describe('skinDistance', () => {
  test('is the distance to the skin, negative inside, over a split seam too', () => {
    const at = skinDistance(ball())
    expect(at(0, 1.3, 0)).toBeCloseTo(0.1, 3)
    expect(at(0.25, 1, 0)).toBeCloseTo(0.05, 3)
    expect(at(-0.25, 1, 0)).toBeCloseTo(0.05, 3)
    expect(at(0, 1, 0.15)).toBeCloseTo(-0.05, 2)
  })
})

describe('buildBodyField', () => {
  test('reads the skin within a millimetre near it, and the right side of it far from it', () => {
    const field = buildBodyField(ball())

    for (const point of [[0.2, 1, 0], [0, 1.21, 0], [0.12, 1.1, 0.12], [0, 0.82, 0]] as const) {
      const { value, exact } = cellAt(field, point)
      expect(Math.abs(value - exact)).toBeLessThan(0.0015)
    }

    expect(cellAt(field, [0, 1, 0]).value).toBeLessThan(-0.1)
    expect(cellAt(field, [0.23, 1.23, 0.23]).value).toBeGreaterThan(0.1)
  })

  test('cloth dropped on it rests on the skin, held off by its thickness', () => {
    const field = buildBodyField(ball())
    const result = simulateCloth(
      {
        // One free particle over the top, one that starts inside, one that misses.
        positions: Float64Array.from([0, 1.25, 0, 0.05, 1.1, 0.02, 0.5, 1.2, 0]),
        links: new Uint32Array(),
        rest: new Float64Array(),
        compliance: new Float64Array(),
        stitches: new Uint32Array(),
        colliders: [],
        field,
      },
      { maxSeconds: 1.5 },
    )
    const from = (i: number) => Math.hypot(result.positions[i * 3]!, result.positions[i * 3 + 1]! - 1, result.positions[i * 3 + 2]!)
    expect(from(0)).toBeCloseTo(0.204, 2)
    expect(from(1)).toBeGreaterThan(0.2)
    // Nothing under the third: it falls to the floor.
    expect(result.positions[7]!).toBeLessThan(0.5)
  })
})
