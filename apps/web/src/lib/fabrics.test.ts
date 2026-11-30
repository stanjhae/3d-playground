import { describe, expect, test } from 'vitest'

import { DETAIL_IDS } from './fabric-detail'
import { FABRIC_MAP_SRC, type FabricMapId, fabricMapFiles, isFabricMapId } from './fabric-maps'
import { BASE_FABRIC_IDS, M6_FABRIC_IDS, getFabricById, getFabricByMapId, getFabricForOverride, listFabrics, offeredFabricIds } from './fabrics'

describe('listFabrics', () => {
  test('includes the five families and at least eight editorial colors', () => {
    const fabrics = listFabrics()
    const names = fabrics.map((fabric) => fabric.name)

    expect(names).toEqual(
      expect.arrayContaining(['Cotton', 'Silk', 'Wool', 'Denim', 'Leather']),
    )
    expect(fabrics.length).toBeGreaterThanOrEqual(13)

    for (const fabric of fabrics) {
      expect(fabric).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          name: expect.any(String),
          color: expect.stringMatching(/^#/),
          roughness: expect.any(Number),
          metalness: expect.any(Number),
        }),
      )
      expect(fabric).not.toHaveProperty('slider')
      expect(fabric).not.toHaveProperty('roughnessRange')
    }
  })

  test('honors limit', () => {
    expect(listFabrics({ limit: 0 })).toEqual([])
    expect(listFabrics({ limit: 2 })).toHaveLength(2)
  })
})

describe('getFabricById', () => {
  test('returns a named preset', () => {
    const silk = getFabricById({ id: 'ivory-silk' })

    expect(silk?.name).toBe('Ivory Silk')
    expect(silk?.mapId).toBe('silk-shine')
  })

  test('returns undefined for unknown ids', () => {
    expect(getFabricById({ id: 'missing' })).toBeUndefined()
  })
})

describe('getFabricForOverride', () => {
  test('uses the first family preset when only a map is known', () => {
    expect(getFabricByMapId({ mapId: 'silk-shine' })?.id).toBe('silk')
    expect(getFabricForOverride({ mapId: 'silk-shine' })?.id).toBe('silk')
  })

  test('matches the editorial color on the same map family', () => {
    expect(
      getFabricForOverride({ mapId: 'silk-shine', color: '#e8c4b8' })?.id,
    ).toBe('blush-silk')
  })
})

describe('fabric maps', () => {
  const sources: Record<string, string> = FABRIC_MAP_SRC

  test('every mapId has its colour and roughness maps (and a grain map where it has no detail), each at most 64 KiB', async () => {
    const { existsSync, statSync } = (await import(
      // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
      'node:fs'
    )) as { existsSync: (path: URL) => boolean; statSync: (path: URL) => { size: number } }

    for (const fabric of listFabrics()) {
      if (!fabric.mapId) {
        continue
      }

      expect(isFabricMapId(fabric.mapId), `${fabric.id} uses ${fabric.mapId}`).toBe(true)
      const files = fabricMapFiles({ mapId: fabric.mapId as FabricMapId })
      expect(files.map).toBe(sources[fabric.mapId])
      // A cloth's relief is its detail or its own grain, never neither (chiffon and leather had none before M6).
      expect(Boolean(files.normal) !== Boolean(fabric.detailId), `${fabric.id}: a detail or a grain map`).toBe(true)

      for (const src of [files.map, files.rough, files.normal].filter((entry) => entry !== undefined)) {
        const file = new URL(`../../public${src}`, import.meta.url)
        expect(existsSync(file), `${src} exists`).toBe(true)
        expect(statSync(file).size).toBeLessThanOrEqual(64 * 1024)
      }
    }
  })

  test('every map is drawn by the script, so none comes from outside the project', async () => {
    const { FABRIC_MAPS } = await import('../../scripts/build-fabric-maps.mjs')

    expect(FABRIC_MAPS.map((map) => map.id).sort()).toEqual(Object.keys(FABRIC_MAP_SRC).sort())

    for (const map of FABRIC_MAPS) {
      expect(Boolean(map.height), map.id).toBe(Boolean(fabricMapFiles({ mapId: map.id as FabricMapId }).normal))
    }
  })

  test('every listed map is used by a fabric', () => {
    const used = new Set(listFabrics().map((fabric) => fabric.mapId))

    for (const mapId of Object.keys(sources)) {
      expect(used.has(mapId), mapId).toBe(true)
    }
  })
})

describe('the new cloths', () => {
  test.each(['linen', 'satin', 'jersey', 'chiffon', 'canvas'])('%s comes in two or three colourways', (family) => {
    const base = getFabricById({ id: family })
    const colourways = listFabrics().filter((fabric) => fabric.mapId === base?.mapId)

    expect(base).toBeDefined()
    expect(colourways.length).toBeGreaterThanOrEqual(2)
    expect(colourways.length).toBeLessThanOrEqual(3)
    expect(new Set(colourways.map((fabric) => fabric.color)).size).toBe(colourways.length)
  })

  test('chiffon is sheer and canvas is rough', () => {
    expect(getFabricById({ id: 'chiffon' })?.opacity).toBeLessThan(1)
    expect(getFabricById({ id: 'canvas' })?.roughness).toBeGreaterThanOrEqual(0.95)
  })

  test('every relief a fabric names exists, and a family shares one', () => {
    for (const fabric of listFabrics()) {
      if (fabric.detailId) {
        expect(DETAIL_IDS).toContain(fabric.detailId)
      }

      const head = fabric.mapId ? getFabricByMapId({ mapId: fabric.mapId }) : undefined
      expect(fabric.detailId, fabric.id).toBe(head?.detailId)
      expect(fabric.mapRepeat, fabric.id).toBe(head?.mapRepeat)
      expect(fabric.grainScale, fabric.id).toBe(head?.grainScale)
    }
  })
})

describe('the M6 cloths', () => {
  test('each is a base cloth with a texture of its own, after the first ten', () => {
    expect(BASE_FABRIC_IDS.slice(10)).toEqual([...M6_FABRIC_IDS])
    expect(listFabrics({ limit: BASE_FABRIC_IDS.length }).map((fabric) => fabric.id)).toEqual([...BASE_FABRIC_IDS])
    expect(new Set(M6_FABRIC_IDS.map((id) => getFabricById({ id })?.mapId)).size).toBe(M6_FABRIC_IDS.length)
  })

  test('velvet has sheen, vinyl a clearcoat, organza is sheer', () => {
    expect(getFabricById({ id: 'velvet' })?.sheen).toBe(1)
    expect(getFabricById({ id: 'vinyl' })?.clearcoat).toBe(1)
    expect(getFabricById({ id: 'organza' })?.opacity).toBeLessThan(getFabricById({ id: 'chiffon' })!.opacity!)
  })

  test('the pickers offer them only behind the flag', () => {
    expect(offeredFabricIds({ order: BASE_FABRIC_IDS, more: false })).toEqual(BASE_FABRIC_IDS.slice(0, 10))
    expect(offeredFabricIds({ order: BASE_FABRIC_IDS, more: true })).toEqual([...BASE_FABRIC_IDS])
  })
})
