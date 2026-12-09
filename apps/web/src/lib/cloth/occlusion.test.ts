import { describe, expect, test } from 'vitest'

import { OCCLUSION_STRENGTH, bakeOcclusion } from './occlusion'

/** A square sheet of n × n vertices, `size` metres across, at height `z`, facing `facing` (+1 up, −1 down). */
function sheet({ n = 9, size = 0.2, z = 0, facing = 1, base = 0 }: { n?: number; size?: number; z?: number; facing?: 1 | -1; base?: number }) {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      positions.push((i / (n - 1) - 0.5) * size, (j / (n - 1) - 0.5) * size, z)
      normals.push(0, 0, facing)
    }
  }

  for (let j = 0; j < n - 1; j += 1) {
    for (let i = 0; i < n - 1; i += 1) {
      const a = base + j * n + i
      indices.push(a, a + 1, a + n, a + 1, a + n + 1, a + n)
    }
  }

  return { positions, normals, indices }
}

function join(...parts: ReturnType<typeof sheet>[]) {
  return {
    positions: Float32Array.from(parts.flatMap((part) => part.positions)),
    normals: Float32Array.from(parts.flatMap((part) => part.normals)),
    indices: Uint32Array.from(parts.flatMap((part) => part.indices)),
  }
}

describe('baked ambient occlusion', () => {
  test('open cloth is unshaded', () => {
    const occlusion = bakeOcclusion(join(sheet({})))
    expect(occlusion).toHaveLength(81)
    expect(Math.min(...occlusion)).toBe(255)
  })

  test('cloth under a close fold is shaded; the fold over it, facing away, is not', () => {
    const under = sheet({})
    const over = sheet({ z: 0.012, base: 81 })
    const occlusion = bakeOcclusion(join(under, over))
    // The middle of the lower sheet: nearly all of its sky is the sheet 12 mm over it.
    const middle = 40
    expect(occlusion[middle]!).toBeLessThan(255 * (1 - OCCLUSION_STRENGTH * 0.6))
    expect(occlusion[81 + middle]).toBe(255)
  })

  test('a fold further off shades less', () => {
    const near = bakeOcclusion(join(sheet({}), sheet({ z: 0.01, base: 81 })))[40]!
    const far = bakeOcclusion(join(sheet({}), sheet({ z: 0.04, base: 81 })))[40]!
    expect(far).toBeGreaterThan(near)
    expect(far).toBeLessThan(255)
    // Past the reach, nothing.
    expect(bakeOcclusion(join(sheet({}), sheet({ z: 0.2, base: 81 })))[40]).toBe(255)
  })

  test('the same mesh always bakes the same', () => {
    const mesh = join(sheet({}), sheet({ z: 0.02, size: 0.15, base: 81 }))
    expect(bakeOcclusion(mesh)).toEqual(bakeOcclusion(mesh))
  })
})
