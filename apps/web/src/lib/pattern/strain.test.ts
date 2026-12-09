import { describe, expect, test } from 'vitest'

import { clothFromPattern } from './build-cloth'
import type { CanonicalPattern } from './pattern-document'
import { fixtureTeePattern } from './pattern-fixtures'
import {
  GLOBAL_STRAIN_MAX,
  fabricStretchLimit,
  pieceLimits,
  strainColor,
  strainLegend,
  strainLevels,
  triangleStrain,
  vertexStrain,
} from './strain'

/** The fixture tee with its bodice cut from denim; its sleeves stay jersey. */
function withFabric(): CanonicalPattern {
  const tee = fixtureTeePattern()
  return { ...tee, pieces: tee.pieces.map((piece) => (piece.id === 'front' || piece.id === 'back' ? { ...piece, fabric: 'denim' as const } : piece)) }
}

/** The fixture tee's flat pieces, meshed as the drape meshes them. */
function flatTee(pattern = fixtureTeePattern()) {
  const built = clothFromPattern({ pattern, colliders: [] })
  return { flat: Float32Array.from(built.flat), indices: built.triangles, pieceOf: built.pieceOf, pieceIds: built.pieceIds }
}

/** Every vertex placed by `map` from its flat position (millimetres) to metres. */
function placed(flat: Float32Array, map: (x: number, y: number) => [number, number, number]) {
  const positions = new Float32Array((flat.length / 2) * 3)

  for (let v = 0; v < flat.length / 2; v += 1) {
    positions.set(map(flat[v * 2]! / 1000, flat[v * 2 + 1]! / 1000), v * 3)
  }

  return positions
}

describe('the strain map', () => {
  test('a flat-laid piece reads 0%', () => {
    const tee = flatTee()
    const positions = placed(tee.flat, (x, y) => [x, y, 0])
    const strain = triangleStrain({ positions, flat: tee.flat, indices: tee.indices })

    expect(strain.length).toBe(tee.indices.length / 3)
    expect(Math.max(...strain.map(Math.abs))).toBeLessThan(1e-5)
    expect(Math.max(...vertexStrain({ mesh: { positions, flat: tee.flat, indices: tee.indices } }).map(Math.abs))).toBeLessThan(1e-5)
  })

  test('moving the cloth without stretching it still reads 0%', () => {
    const tee = flatTee()
    // Turned 40° about y and lifted onto a figure: a rigid move.
    const c = Math.cos(0.7)
    const s = Math.sin(0.7)
    const positions = placed(tee.flat, (x, y) => [c * x + 0.2, y + 1.1, -s * x])
    expect(Math.max(...triangleStrain({ positions, flat: tee.flat, indices: tee.indices }).map(Math.abs))).toBeLessThan(1e-5)
  })

  test('a known uniform stretch reads its value, however the cloth is turned', () => {
    const tee = flatTee()
    // 8% across the grain, 3% along it, then wrapped onto a slope.
    const positions = placed(tee.flat, (x, y) => [1.08 * x, 1.03 * y * 0.8, 1.03 * y * 0.6])
    const strain = triangleStrain({ positions, flat: tee.flat, indices: tee.indices })

    for (const value of strain) {
      expect(value).toBeCloseTo(0.08, 5)
    }

    for (const value of vertexStrain({ mesh: { positions, flat: tee.flat, indices: tee.indices } })) {
      expect(value).toBeCloseTo(0.08, 5)
    }
  })

  test('a stretch on the bias reads its principal value', () => {
    const tee = flatTee()
    // 5% along the 45° diagonal only: F = I + 0.05·d·dᵀ.
    const k = 0.05 / 2
    const positions = placed(tee.flat, (x, y) => [x + k * (x + y), y + k * (x + y), 0])
    for (const value of triangleStrain({ positions, flat: tee.flat, indices: tee.indices })) {
      expect(value).toBeCloseTo(0.05, 5)
    }
  })

  test('compression alone reads below zero, and the ramp shows it as none', () => {
    const tee = flatTee()
    const positions = placed(tee.flat, (x, y) => [0.95 * x, 0.97 * y, 0])
    const strain = triangleStrain({ positions, flat: tee.flat, indices: tee.indices })
    expect(strain[0]).toBeCloseTo(-0.03, 5)
    const levels = strainLevels({ mesh: { ...tee, positions }, pattern: fixtureTeePattern(), scale: 'global' })
    expect(Math.max(...levels)).toBe(0)
  })

  test('Global puts a strain on one fixed scale; Fabric against each fabric’s own limit', () => {
    const pattern = withFabric()
    const tee = flatTee(pattern)
    const positions = placed(tee.flat, (x, y) => [1.06 * x, 1.06 * y, 0])
    const mesh = { ...tee, positions }

    const global = strainLevels({ mesh, pattern, scale: 'global' })
    for (const level of global) {
      expect(level).toBeCloseTo(0.06 / GLOBAL_STRAIN_MAX, 4)
    }

    // Front and back denim (6%), sleeves jersey (20%).
    const fabric = strainLevels({ mesh, pattern, scale: 'fabric' })
    const front = tee.pieceIds.indexOf('front')
    const sleeve = tee.pieceIds.indexOf('sleeveR')
    expect(fabric[tee.pieceOf.indexOf(front)]).toBeCloseTo(1, 4)
    expect(fabric[tee.pieceOf.indexOf(sleeve)]).toBeCloseTo(0.3, 4)
  })

  test("each fabric's limit comes from its drape parameters", () => {
    expect(fabricStretchLimit({ fabric: 'jersey' })).toBeCloseTo(0.2, 6)
    expect(fabricStretchLimit({ fabric: 'woven' })).toBeCloseTo(0.1, 6)
    expect(fabricStretchLimit({ fabric: 'denim' })).toBeCloseTo(0.06, 6)
    // Canvas: stiff, and heavy (mass 1.25).
    expect(fabricStretchLimit({ fabric: 'canvas' })).toBeCloseTo(0.05, 6)
    // A mirror takes its source's fabric; an unnamed piece is jersey.
    const limits = pieceLimits({ pattern: withFabric(), pieceIds: ['front', 'sleeveL', 'nowhere'] })
    expect(Array.from(limits).map((limit) => Math.round(limit * 100))).toEqual([6, 20, 20])
  })

  test('the legend is the ramp the cloth is coloured from', () => {
    const legend = strainLegend()
    expect(legend).toHaveLength(5)
    const css = (level: number) => `rgb(${strainColor({ level }).map((channel) => Math.round(channel * 255)).join(' ')})`
    expect(css(0)).toBe(legend[0])
    expect(css(0.5)).toBe(legend[2])
    expect(css(1)).toBe(legend[4])
    expect(css(3)).toBe(legend[4])
    expect(css(-1)).toBe(legend[0])
  })
})
