import { describe, expect, test } from 'vitest'

import { broadShare, DETAIL_IDS, DETAIL_LABELS, detailNormalLevels, detailNormalMap, detailNormalMapAt, detailNormalTexels, detailTileMm } from './fabric-detail'
import { BASE_FABRIC_IDS, getFabricById } from './fabrics'

test('no Surface name repeats a Fabric name (expert audit P2-3)', () => {
  const fabrics = new Set(BASE_FABRIC_IDS.map((id) => getFabricById({ id })?.name))

  for (const label of Object.values(DETAIL_LABELS)) {
    expect(fabrics.has(label), label).toBe(false)
  }

  expect(DETAIL_LABELS.satin).toBe('Satin weave')
  expect(DETAIL_LABELS.canvas).toBe('Plain weave')
})

describe.each(DETAIL_IDS)('%s normal map', (id) => {
  const { size, texels } = detailNormalTexels({ id })
  const channel = ({ x, y, at }: { x: number; y: number; at: number }) => texels[(y * size + x) * 4 + at]!

  test('is the same every time', () => {
    const again = detailNormalTexels({ id }).texels
    expect(again.every((value, index) => value === texels[index])).toBe(true)
  })

  test('every texel is a unit normal facing out of the cloth', () => {
    let worstLength = 0
    let lowestZ = 1

    for (let index = 0; index < texels.length; index += 4) {
      const x = (texels[index]! / 255) * 2 - 1
      const y = (texels[index + 1]! / 255) * 2 - 1
      const z = (texels[index + 2]! / 255) * 2 - 1
      worstLength = Math.max(worstLength, Math.abs(Math.hypot(x, y, z) - 1))
      lowestZ = Math.min(lowestZ, z)
    }

    expect(worstLength).toBeLessThan(0.05)
    expect(lowestZ).toBeGreaterThan(0.5)
  })

  test('tilts evenly, so it adds texture without shading the cloth one way', () => {
    let red = 0
    let green = 0

    for (let index = 0; index < texels.length; index += 4) {
      red += texels[index]!
      green += texels[index + 1]!
    }

    const count = texels.length / 4
    expect(red / count / 255).toBeCloseTo(0.5, 2)
    expect(green / count / 255).toBeCloseTo(0.5, 2)
  })

  test('has no seam where the tile repeats', () => {
    for (const at of [0, 1]) {
      let seam = 0
      let inner = 0

      for (let line = 0; line < size; line += 1) {
        const [ex, ey, nx, ny] = at === 0 ? [size - 1, line, 0, line] : [line, size - 1, line, 0]
        seam = Math.max(seam, Math.abs(channel({ x: ex, y: ey, at }) - channel({ x: nx, y: ny, at })))

        for (let step = 1; step < size; step += 1) {
          const [ax, ay, bx, by] = at === 0 ? [step - 1, line, step, line] : [line, step - 1, line, step]
          inner = Math.max(inner, Math.abs(channel({ x: ax, y: ay, at }) - channel({ x: bx, y: by, at })))
        }
      }

      expect(seam).toBeLessThanOrEqual(inner + 2)
    }
  })

  test('is cached, one texture per detail and repeat, all sharing one image', () => {
    expect(detailNormalMap({ id })).toBe(detailNormalMap({ id }))
    expect(detailNormalMap({ id, repeat: 40 })).toBe(detailNormalMap({ id, repeat: 40 }))
    expect(detailNormalMap({ id, repeat: 40 }).repeat.x).toBe(40)
    expect(detailNormalMap({ id, repeat: 40 }).source).toBe(detailNormalMap({ id }).source)
  })
})

describe('at the cloth’s real size (expert audit P1-5)', () => {
  test('a denim wale is about a millimetre, not two centimetres', () => {
    // 8 texels a wale, 64 a tile.
    expect(detailTileMm({ id: 'twill' })).toBeCloseTo(89.6)
    // The tee's body UVs span about 546 mm a unit (tee-real-v7.glb).
    const wales = detailNormalMapAt({ id: 'twill', uvMm: 546 }).repeat.x * 64
    expect(546 / wales).toBeGreaterThan(1)
    expect(546 / wales).toBeLessThan(1.6)
  })

  test('a piece twice the size per UV unit tiles twice as often', () => {
    const body = detailNormalMapAt({ id: 'canvas', uvMm: 550 }).repeat.x
    const sleeve = detailNormalMapAt({ id: 'canvas', uvMm: 275 }).repeat.x
    expect(body / sleeve).toBeCloseTo(2, 1)
  })

  test('a fabric’s own stitch size wins over the detail’s', () => {
    expect(detailTileMm({ id: 'knit', unitMm: 2 })).toBeGreaterThan(detailTileMm({ id: 'knit' }))
  })

  test('quilting stays centimetres across, and a stitch or yarn about a millimetre', () => {
    expect(detailTileMm({ id: 'quilting' }) / 4).toBeGreaterThanOrEqual(30)

    for (const id of ['knit', 'twill', 'canvas', 'satin'] as const) {
      expect(detailTileMm({ id }) / 64, id).toBeLessThan(3)
    }
  })
})

describe('two scales in one map: the weave up close, its broad figure across the room (client, 17 Dec)', () => {
  /** How far a level's normals lean, on average: what the light has to work with. */
  const lean = ({ texels }: { texels: Uint8Array }) => {
    let sum = 0

    for (let at = 0; at < texels.length; at += 4) {
      sum += Math.hypot((texels[at]! / 255) * 2 - 1, (texels[at + 1]! / 255) * 2 - 1)
    }

    return sum / (texels.length / 4)
  }
  /** The level the GPU reads with a pixel `mm` across. */
  const levelAt = ({ id, mm }: { id: (typeof DETAIL_IDS)[number]; mm: number }) =>
    detailNormalLevels({ id }).reduce((best, level) => (Math.abs(detailTileMm({ id }) / level.size - mm) < Math.abs(detailTileMm({ id }) / best.size - mm) ? level : best))

  test.each(DETAIL_IDS)('%s has every level down to one texel, each half the last', (id) => {
    const sizes = detailNormalLevels({ id }).map(({ size }) => size)
    expect(sizes).toEqual([512, 256, 128, 64, 32, 16, 8, 4, 2, 1])
    expect(detailNormalMap({ id }).mipmaps).toHaveLength(sizes.length)
    expect(detailNormalMap({ id }).generateMipmaps).toBe(false)
  })

  test('the broad figure is missing from a close-up and whole by half a millimetre a pixel', () => {
    expect(broadShare({ texelMm: 0.05 })).toBe(0)
    expect(broadShare({ texelMm: 0.5 })).toBe(1)
    expect(broadShare({ texelMm: 0.2 })).toBeGreaterThan(broadShare({ texelMm: 0.15 }))
  })

  // A phone's whole-garment view is about a millimetre a pixel, a desktop's up to two.
  test.each(['knit', 'twill', 'quilting', 'rib', 'canvas'] as const)('%s still leans with the whole garment in view', (id) => {
    expect(lean(levelAt({ id, mm: 1 }))).toBeGreaterThan(0.05)
  })

  test('nothing is left to shimmer once the figure itself is under a pixel: the smallest levels are flat', () => {
    for (const id of DETAIL_IDS) {
      expect(lean(detailNormalLevels({ id }).at(-1)!), id).toBeLessThan(0.02)
    }
  })
})

async function sha256({ texels }: { texels: Uint8Array }) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(texels))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

test('the knit stays the same texel for texel (a broad figure since 19 Dec, so it shows from across the room)', async () => {
  const { texels } = detailNormalTexels({ id: 'knit' })

  expect(await sha256({ texels })).toBe(
    '0d43e1e8f7bc198ad032f8e673f684078f3d0115848784bad9093f2668d93742',
  )
})

test('the details differ from one another', async () => {
  const hashes = await Promise.all(DETAIL_IDS.map((id) => sha256({ texels: detailNormalTexels({ id }).texels })))
  expect(new Set(hashes).size).toBe(DETAIL_IDS.length)
})
