import { Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, SphereGeometry, Vector2, type Intersection } from 'three'
import { describe, expect, test } from 'vitest'

import { accelerateRaycast } from './mesh-bvh'

function hits({ mesh }: { mesh: Mesh }) {
  const camera = new PerspectiveCamera(50, 1, 0.01, 100)
  camera.position.set(0.2, 0.1, 3)
  camera.updateMatrixWorld()
  const raycaster = new Raycaster()
  raycaster.setFromCamera(new Vector2(0.05, 0.03), camera)
  const out: Intersection[] = []
  mesh.updateMatrixWorld()
  mesh.raycast(raycaster, out)
  return out.sort((a, b) => a.distance - b.distance)
}

describe('accelerateRaycast', () => {
  test('finds the same hits, uv and faces as the plain raycast', () => {
    const geometry = new SphereGeometry(1, 96, 64)
    geometry.setAttribute('uv1', geometry.getAttribute('uv').clone())
    const plain = new Mesh(geometry, new MeshBasicMaterial())
    const fast = new Mesh(geometry, plain.material)
    accelerateRaycast({ mesh: fast })
    const index = Array.from(geometry.getIndex()!.array)

    const expected = hits({ mesh: plain })
    const actual = hits({ mesh: fast })

    expect(actual.length).toBe(expected.length)
    actual.forEach((hit, at) => {
      expect(hit.distance).toBeCloseTo(expected[at]!.distance, 6)
      expect(hit.faceIndex).toBe(expected[at]!.faceIndex)
      expect(hit.uv1!.x).toBeCloseTo(expected[at]!.uv1!.x, 6)
    })
    // The geometry's own triangle order is untouched.
    expect(Array.from(geometry.getIndex()!.array)).toEqual(index)
  })

  test('follows positions rewritten in place', () => {
    const geometry = new SphereGeometry(1, 96, 64)
    const mesh = new Mesh(geometry, new MeshBasicMaterial())
    accelerateRaycast({ mesh })
    const before = hits({ mesh })[0]!.distance
    geometry.scale(0.5, 0.5, 0.5)
    const after = hits({ mesh })[0]!.distance

    expect(after).toBeGreaterThan(before + 0.3)
  })
})
