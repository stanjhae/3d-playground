import { describe, expect, test } from 'vitest'

import { type ClothPiece, FABRICS, buildCloth } from '../pattern/build-cloth'
import type { SelfCollisionMode } from './self-collision'
import { simulateCloth } from './solver'

/**
 * A strip of jersey folded back on itself like a hairpin and dropped on
 * the floor: the top layer falls onto the bottom one. Without
 * cloth-to-cloth collision it falls straight through to the floor.
 */

const LENGTH = 600
const WIDTH = 200
/** Where the fold starts and ends along the strip, millimetres. */
const FOLD = [280, 320] as const
const RADIUS_M = (FOLD[1] - FOLD[0]) / Math.PI / 1000
const FLOOR = 0.004
const THICKNESS = 0.002

function foldedStrip(): ClothPiece {
  const points: [number, number][] = [
    [0, 0],
    [LENGTH, 0],
    [LENGTH, WIDTH],
    [0, WIDTH],
  ]

  return {
    id: 'strip',
    flat: { points, corners: [0, 1, 2, 3] },
    pointIds: ['a', 'b', 'c', 'd'],
    place: ([u, v]) => {
      const z = v / 1000
      const bottom = FLOOR + 0.001

      if (u <= FOLD[0]) {
        return [u / 1000, bottom, z]
      }

      if (u >= FOLD[1]) {
        // Back the other way, a fold's height above.
        return [FOLD[0] / 1000 - (u - FOLD[1]) / 1000, bottom + RADIUS_M * 2, z]
      }

      const angle = ((u - FOLD[0]) / (FOLD[1] - FOLD[0])) * Math.PI
      return [FOLD[0] / 1000 + Math.sin(angle) * RADIUS_M, bottom + RADIUS_M - Math.cos(angle) * RADIUS_M, z]
    },
    stretchCompliance: FABRICS.jersey.stretch,
    bendCompliance: FABRICS.jersey.bend,
    thickness: THICKNESS,
  }
}

function dropStrip(mode: SelfCollisionMode) {
  const built = buildCloth({ pieces: [foldedStrip()], seams: [], colliders: [], spacing: 20 })
  // Collision starts halfway through the ramp; a short ramp has it on before the fold springs open.
  const result = simulateCloth(built.input, { maxSeconds: 3, thickness: FLOOR, rampSeconds: 0.06, selfCollision: mode })
  // The top layer, well clear of the fold and of its own edges (which may overhang the bottom one), and how low it got.
  let lowest = Infinity

  for (let i = 0; i < built.pieceOf.length; i += 1) {
    const [u, v] = [built.flat[i * 2]!, built.flat[i * 2 + 1]!]

    if (u > FOLD[1] + 60 && u < LENGTH - 40 && v > 30 && v < WIDTH - 30) {
      lowest = Math.min(lowest, result.positions[i * 3 + 1]!)
    }
  }

  return { built, result, lowest }
}

describe('cloth-to-cloth collision', () => {
  test('a folded strip dropped on the floor lands on itself, a fabric’s thickness up, not through itself', () => {
    const { lowest, built } = dropStrip('full')
    expect(built.input.triangles?.length).toBeGreaterThan(0)
    // The bottom layer is on the floor; the top one rests on it.
    expect(lowest).toBeGreaterThan(FLOOR + THICKNESS * 0.75)
    expect(lowest).toBeLessThan(FLOOR + THICKNESS * 3)
  }, 20_000)

  test('the light mode for slow phones holds it too', () => {
    expect(dropStrip('light').lowest).toBeGreaterThan(FLOOR + THICKNESS * 0.75)
  }, 20_000)

  test('without it, the top layer falls through to the floor (so the test means something)', () => {
    expect(dropStrip('off').lowest).toBeLessThan(FLOOR + THICKNESS * 0.25)
  }, 20_000)

  test('it repeats exactly', () => {
    const first = dropStrip('full').result.positions
    const second = dropStrip('full').result.positions
    expect(second.every((value, index) => value === first[index])).toBe(true)
  }, 20_000)
})
