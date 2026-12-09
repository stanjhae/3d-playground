import { describe, expect, test } from 'vitest'

import { clothFromPattern } from './build-cloth'
import { fixtureTeePattern } from './pattern-fixtures'
import { linkKey, sameLink, usePatternLink } from './pattern-link'
import { LINK_BAND_MM, linkHighlight, linkTriangles, pieceAtVertex, trimHost } from './pattern-link-mesh'

/** The fixture tee as the drape meshes it: what the link reads (flat positions, pieces, triangles). */
function teeMesh() {
  const pattern = fixtureTeePattern()
  const built = clothFromPattern({ pattern, colliders: [] })
  return { pattern, mesh: { flat: Float32Array.from(built.flat), pieceOf: built.pieceOf, pieceIds: built.pieceIds, indices: built.triangles } }
}

const piecesOf = (mesh: ReturnType<typeof teeMesh>['mesh'], triangles: Uint32Array) => [...new Set(Array.from(triangles, (v) => mesh.pieceIds[mesh.pieceOf[v]!]))].sort()

describe('the pattern link on the draped cloth', () => {
  test('a piece lights its own island, whole', () => {
    const { pattern, mesh } = teeMesh()

    for (const pieceId of ['front', 'back', 'sleeveR', 'sleeveL']) {
      const triangles = linkTriangles({ mesh, pattern, link: { kind: 'piece', pieceId } })
      const piece = mesh.pieceIds.indexOf(pieceId)
      const island = Array.from({ length: mesh.indices.length / 3 }, (_, t) => mesh.pieceOf[mesh.indices[t * 3]!]).filter((owner) => owner === piece)
      expect(piecesOf(mesh, triangles)).toEqual([pieceId])
      expect(triangles.length / 3).toBe(island.length)
    }
  })

  test('a seam lights a band along both its sides, and nothing past them', () => {
    const { pattern, mesh } = teeMesh()
    const side = linkTriangles({ mesh, pattern, link: { kind: 'seam', seamId: 'sideL' } })
    expect(piecesOf(mesh, side)).toEqual(['back', 'front'])
    // A band, not the pieces: a small share of the two. A whole piece is lit full.
    expect(Math.min(...linkHighlight({ mesh, pattern, link: { kind: 'piece', pieceId: 'back' } }).weight.filter((w) => w > 0))).toBe(1)
    const both = linkTriangles({ mesh, pattern, link: { kind: 'piece', pieceId: 'front' } }).length + linkTriangles({ mesh, pattern, link: { kind: 'piece', pieceId: 'back' } }).length
    expect(side.length).toBeGreaterThan(0)
    expect(side.length / both).toBeLessThan(0.2)

    // The front's side seam (hemR to armR) runs up x = 255–260 mm: every lit
    // front triangle is within the band of it, lit full on it and fading inward.
    const front = mesh.pieceIds.indexOf('front')
    const { weight } = linkHighlight({ mesh, pattern, link: { kind: 'seam', seamId: 'sideL' } })
    for (let t = 0; t < side.length; t += 3) {
      const corners = [side[t]!, side[t + 1]!, side[t + 2]!]
      if (mesh.pieceOf[corners[0]!] !== front) continue
      expect(corners.some((v) => mesh.flat[v * 2]! > 255 - LINK_BAND_MM)).toBe(true)
    }
    for (let v = 0; v < weight.length; v += 1) {
      if (mesh.pieceOf[v] !== front) continue
      const x = mesh.flat[v * 2]!
      const y = mesh.flat[v * 2 + 1]!
      if (x > 254.5 && y < 430) expect(weight[v]).toBe(1)
      if (x < 255 - LINK_BAND_MM - 10) expect(weight[v]).toBe(0)
    }

    // A sleeve sewn to itself lights only that sleeve.
    expect(piecesOf(mesh, linkTriangles({ mesh, pattern, link: { kind: 'seam', seamId: 'underR' } }))).toEqual(['sleeveR'])
  })

  test('an open edge lights its own run; an unknown link lights nothing', () => {
    const { pattern, mesh } = teeMesh()
    // The front's hem: hemL (0) to hemR (1), along y = 0.
    const hem = linkTriangles({ mesh, pattern, link: { kind: 'edge', pieceId: 'front', index: 0 } })
    expect(piecesOf(mesh, hem)).toEqual(['front'])
    for (let t = 0; t < hem.length; t += 3) {
      expect([hem[t]!, hem[t + 1]!, hem[t + 2]!].some((v) => Math.abs(mesh.flat[v * 2 + 1]!) < LINK_BAND_MM)).toBe(true)
    }

    expect(linkTriangles({ mesh, pattern, link: { kind: 'seam', seamId: 'nowhere' } })).toHaveLength(0)
    expect(linkTriangles({ mesh, pattern, link: { kind: 'piece', pieceId: 'nowhere' } })).toHaveLength(0)
  })

  test('a tap on the cloth names its piece, and a pocket names the piece it is sewn on', () => {
    const { pattern, mesh } = teeMesh()
    const back = mesh.pieceOf.indexOf(mesh.pieceIds.indexOf('back'))
    expect(pieceAtVertex({ mesh, pattern, vertex: back })).toBe('back')

    const pocketed = { ...pattern, trims: { pockets: [{ id: 'p1', piece: 'front', x: 0, y: 200, w: 120, h: 140, sewn: [] }] } }
    expect(trimHost({ pattern: pocketed, pieceId: 'pocket:p1' })).toBe('front')
    expect(trimHost({ pattern: pocketed, pieceId: 'flap:p1' })).toBe('front')
    expect(trimHost({ pattern: pocketed, pieceId: 'back' })).toBeUndefined()
    expect(pieceAtVertex({ mesh: { pieceOf: Uint16Array.from([4]), pieceIds: [...mesh.pieceIds, 'pocket:p1'] }, pattern: pocketed, vertex: 0 })).toBe('front')
  })

  test('the store: a tap selects its piece, and the same link twice is no change', () => {
    usePatternLink.getState().tap('front')
    usePatternLink.getState().tap('front')
    expect(usePatternLink.getState().tapped).toEqual({ pieceId: 'front', seq: 2 })
    expect(usePatternLink.getState().selected).toEqual({ kind: 'piece', pieceId: 'front' })

    const before = usePatternLink.getState()
    usePatternLink.getState().setSelected({ kind: 'piece', pieceId: 'front' })
    expect(usePatternLink.getState()).toBe(before)
    expect(sameLink({ kind: 'edge', pieceId: 'front', index: 1 }, { kind: 'edge', pieceId: 'front', index: 2 })).toBe(false)
    expect(linkKey({ kind: 'seam', seamId: 'sideL' })).toBe('seam:sideL')
  })
})
