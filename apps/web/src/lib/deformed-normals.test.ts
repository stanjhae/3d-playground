import { BufferAttribute, BufferGeometry, PlaneGeometry } from 'three'
import { describe, expect, test } from 'vitest'

import { applyFollowedNormals, followNormals } from './deformed-normals'

function positionsOf(geometry: BufferGeometry) {
  return Array.from(geometry.getAttribute('position').array as Float32Array)
}

describe('followNormals', () => {
  test('an unmoved mesh keeps its authored normals exactly', () => {
    const plane = new PlaneGeometry(1, 1, 4, 4)
    const normals = followNormals({ original: plane, positions: positionsOf(plane) })!

    expect(Array.from(normals)).toEqual(Array.from(plane.getAttribute('normal').array as Float32Array).map((n) => n + 0))
  })

  test('a uniform scale or move leaves the normals as they were', () => {
    const plane = new PlaneGeometry(1, 1, 4, 4)
    const moved = positionsOf(plane).map((value, at) => (at % 3 === 2 ? value + 0.3 : value * 2.5))
    const normals = followNormals({ original: plane, positions: moved })!

    for (let at = 0; at < normals.length; at += 3) {
      expect(normals[at + 2]).toBeCloseTo(1, 6)
    }
  })

  test('a plane tilted 90° about y turns its normals with it', () => {
    const plane = new PlaneGeometry(1, 1, 2, 2)
    // (x, y, 0) → (0, y, -x): the +z normal turns to +x.
    const source = positionsOf(plane)
    const moved = source.map((_, at) => {
      const vertex = Math.floor(at / 3)
      const axis = at % 3
      const x = source[vertex * 3]!
      const y = source[vertex * 3 + 1]!
      return axis === 0 ? 0 : axis === 1 ? y : -x
    })
    const normals = followNormals({ original: plane, positions: moved })!

    for (let at = 0; at < normals.length; at += 3) {
      expect(normals[at]).toBeCloseTo(1, 5)
      expect(normals[at + 1]).toBeCloseTo(0, 5)
      expect(normals[at + 2]).toBeCloseTo(0, 5)
    }
  })

  test('copies of a vertex on a UV seam stay smooth together', () => {
    // Two triangles meeting at a crease; the shared edge's vertices are
    // duplicated, as a UV seam splits them. Authored normals are smooth.
    const geometry = new BufferGeometry()
    const positions = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, // left triangle
      0, 0, 0, 0, 1, 0, -1, 0, 0, // right triangle, edge copied
    ])
    geometry.setAttribute('position', new BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(18).map((_, at) => (at % 3 === 2 ? 1 : 0)), 3))
    // Fold the right triangle up out of the plane.
    const moved = Array.from(positions)
    moved[15] = -0.5
    moved[17] = 0.5
    const normals = followNormals({ original: geometry, positions: moved })!

    // Vertex 0 and its copy (vertex 3) turn the same way.
    expect(normals[0]).toBeCloseTo(normals[9]!, 6)
    expect(normals[1]).toBeCloseTo(normals[10]!, 6)
    expect(normals[2]).toBeCloseTo(normals[11]!, 6)
    // And they did turn (the fold tilted them).
    expect(normals[2]).toBeLessThan(0.999)
  })

  test('null without normals or with a count mismatch', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))

    expect(followNormals({ original: geometry, positions: new Float32Array(9) })).toBeNull()
    expect(followNormals({ original: new PlaneGeometry(), positions: new Float32Array(3) })).toBeNull()
  })

  test('applyFollowedNormals sets a normal attribute of the right size', () => {
    const plane = new PlaneGeometry(1, 1, 3, 3)
    const copy = plane.clone()
    applyFollowedNormals({ geometry: copy, original: plane })

    expect(copy.getAttribute('normal').count).toBe(plane.getAttribute('position').count)
  })
})
