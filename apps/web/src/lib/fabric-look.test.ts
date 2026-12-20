import { describe, expect, test } from 'vitest'

import { DETAIL_IDS, SURFACE_STRENGTH, resolveDetail } from './fabric-detail'
import { FABRIC_LOOKS, type FabricLook } from './fabric-look'
import { BASE_FABRIC_IDS, listFabrics } from './fabrics'

const looks = Object.entries(FABRIC_LOOKS) as [string, FabricLook][]

describe('the look table', () => {
  test('has every base cloth, and each looks like no other', () => {
    expect(Object.keys(FABRIC_LOOKS).sort()).toEqual([...BASE_FABRIC_IDS].sort())
    expect(new Set(looks.map(([, look]) => JSON.stringify(look))).size).toBe(looks.length)

    // Not by a hair: any two differ clearly in at least one thing the eye reads.
    const read = (look: FabricLook) => [
      look.roughness,
      look.specularIntensity ?? 1,
      (look.ior ?? 1.5) / 2,
      look.anisotropy ?? 0,
      look.sheen ?? 0,
      look.clearcoat ?? 0,
      look.opacity ?? 1,
      look.edge,
      look.detailId ? DETAIL_IDS.indexOf(look.detailId) : -1,
    ]

    for (const [a, first] of looks) {
      for (const [b, second] of looks) {
        if (a < b) {
          const apart = Math.max(...read(first).map((value, index) => Math.abs(value - read(second)[index]!)))
          expect(apart, `${a} and ${b}`).toBeGreaterThanOrEqual(0.1)
        }
      }
    }
  })

  test.each(looks)('%s holds only values three.js takes', (_id, look) => {
    for (const key of ['roughness', 'metalness', 'specularIntensity', 'anisotropy', 'sheen', 'sheenRoughness', 'sheenTint', 'clearcoat', 'clearcoatRoughness', 'opacity', 'edge'] as const) {
      const value = look[key]

      if (value !== undefined) {
        expect(value, key).toBeGreaterThanOrEqual(0)
        expect(value, key).toBeLessThanOrEqual(1)
      }
    }

    expect(look.ior ?? 1.5).toBeGreaterThanOrEqual(1)
    expect(look.ior ?? 1.5).toBeLessThanOrEqual(2.333)
    // Cloth is not metal: a hint of it at most, for a coloured highlight.
    expect(look.metalness).toBeLessThanOrEqual(0.1)
    expect(look.sheenColor ?? '#ffffff').toMatch(/^#[0-9a-f]{6}$/)
    expect(Boolean(look.detailId) !== (look.grainScale !== undefined), 'a relief of its own or a grain').toBe(true)
  })

  test('reads as the cloth does: sheers see-through, satin directional, denim and canvas matte and heavy, knits soft', () => {
    const { chiffon, organza, satin, silk, denim, canvas, wool, jersey, cotton } = FABRIC_LOOKS

    for (const sheer of [chiffon, organza]) {
      expect(sheer.opacity).toBeLessThan(0.5)
    }

    for (const [id, look] of looks) {
      expect(look.opacity === undefined, id).toBe(id !== 'chiffon' && id !== 'organza')
      expect(look.anisotropy !== undefined, id).toBe(id === 'satin' || id === 'silk')
    }

    expect(satin.anisotropy).toBeGreaterThan(silk.anisotropy!)
    expect(Math.min(denim.roughness, canvas.roughness)).toBeGreaterThan(0.9)
    expect(Math.min(denim.edge, canvas.edge)).toBeGreaterThan(cotton.edge * 3)
    expect(Math.min(wool.sheen!, jersey.sheen!)).toBeGreaterThan(0.4)
  })

  test('a colourway has its cloth’s look', () => {
    for (const fabric of listFabrics()) {
      const base = listFabrics().find((entry) => entry.mapId === fabric.mapId)!
      expect(fabric, fabric.id).toMatchObject(FABRIC_LOOKS[base.id as keyof typeof FABRIC_LOOKS])
    }
  })
})

test('a Surface picked by name shows at least as strongly as it would on its own cloth', () => {
  for (const id of DETAIL_IDS) {
    expect(resolveDetail({ surface: id })).toEqual({ id, scale: SURFACE_STRENGTH[id] })
    expect(resolveDetail({ detailId: id, detailScale: 0.5, surface: id })!.scale).toBe(SURFACE_STRENGTH[id])
    expect(resolveDetail({ detailId: id, detailScale: 9, surface: id })!.scale).toBe(9)
  }
})
