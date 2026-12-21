import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three'
import { describe, expect, test } from 'vitest'

import { BASE_TINT_ATTRIBUTE, BASE_TINT_ON, tintUnprinted } from './apply-ink'
import { createEmptyCanonicalDocument } from './canonical-document'
import { tintedColors } from './export/garment-glb'
import { baseColorSampler } from './paint-atlas'
import { toRenderDocument } from './render-projection'

/** A strip of corners along x at height `y`, with print UVs (−1 for unprinted trim). */
function strip({ y, printed }: { y: number; printed: boolean }) {
  const positions: number[] = []
  const uvs: number[] = []

  for (let i = 0; i < 5; i += 1) {
    positions.push(i * 0.1, y, 0)
    uvs.push(printed ? 0.1 + i * 0.2 : -1, printed ? 0.9 : -1)
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('inkUv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setAttribute('uv1', new BufferAttribute(new Float32Array(uvs), 2))
  return new Mesh(geometry, new MeshStandardMaterial({ color: '#ffffff' }))
}

describe('unprinted trim follows a gradient or blend base (the neck rib)', () => {
  test('each unprinted corner takes the base colour at the nearest printed corner; printed corners are left to the print', () => {
    const body = strip({ y: 0, printed: true })
    const rib = strip({ y: 0.02, printed: false })
    // Red on the left of the body, blue on the right.
    tintUnprinted({ meshes: [body, rib], colorAt: (u) => (u < 0.5 ? [255, 0, 0] : [0, 0, 255]) })
    const tint = rib.geometry.getAttribute(BASE_TINT_ATTRIBUTE)
    expect(tint.getW(0)).toBe(BASE_TINT_ON)
    expect(tint.getX(0)).toBeCloseTo(1)
    expect(tint.getZ(0)).toBeCloseTo(0)
    expect(tint.getX(4)).toBeCloseTo(0)
    expect(tint.getZ(4)).toBeCloseTo(1)
    expect(body.geometry.getAttribute(BASE_TINT_ATTRIBUTE).getW(2)).toBe(0)
  })

  test('with no such base the trim keeps the cloth colour', () => {
    const body = strip({ y: 0, printed: true })
    const rib = strip({ y: 0.02, printed: false })
    tintUnprinted({ meshes: [body, rib], colorAt: () => [255, 0, 0] })
    tintUnprinted({ meshes: [body, rib], colorAt: null })
    expect(rib.geometry.getAttribute(BASE_TINT_ATTRIBUTE).getW(0)).toBe(0)
  })

  test('the GLB carries the same colours per vertex: white where it prints, the tint on the trim', () => {
    const body = strip({ y: 0, printed: true })
    const rib = strip({ y: 0.02, printed: false })
    tintUnprinted({ meshes: [body, rib], colorAt: () => [0, 255, 0] })
    const colors = tintedColors({ geometry: rib.geometry, materials: [rib.material as MeshStandardMaterial] })!
    expect([colors.getX(0), colors.getY(0), colors.getZ(0)]).toEqual([0, 1, 0])
    // The body has nothing tinted: no colours needed.
    expect(tintedColors({ geometry: body.geometry, materials: [body.material as MeshStandardMaterial] })).toBeNull()
  })

  test('the sampler reads the base alone, and only for a gradient or blend', () => {
    const document = createEmptyCanonicalDocument({})
    document.base = { kind: 'blend', points: [{ panel: 'front', x: 0.5, y: 0.5, color: '#ff0000' }, { panel: 'back', x: 0.5, y: 0.5, color: '#0000ff' }] }
    const render = toRenderDocument({ document }).document
    const sample = baseColorSampler({ document: render })!
    const front = render.panelUv!.front!
    expect(sample((front.u0 + front.u1) / 2, (front.v0 + front.v1) / 2)).toEqual([255, 0, 0])

    document.base = { kind: 'stripes', colors: ['#ffffff', '#000000'], period: 0.1, angle: 0 }
    expect(baseColorSampler({ document: toRenderDocument({ document }).document })).toBeNull()
  })
})
