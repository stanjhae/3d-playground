import { describe, expect, test } from 'vitest'

import { readGlb, replaceBufferView, stitchNormals } from '../../scripts/clean-normal-map.mjs'
import { closeSeams, clothNormals, mirrorPartners, symmetrize, trimBelow, WRAP_ANCHORS, wrapAroundBody } from '../../scripts/pattern-bake-finish.mjs'
import { bodyColliders } from './cloth/colliders'
import { clothFromPattern } from './pattern/build-cloth'
import { patternTemplateFor } from './pattern/templates'

describe('pattern bake finish (scripts/pattern-bake-finish.mjs)', () => {
  test('closing seams puts each stitched pair on one point, and says how wide the widest gap was', () => {
    const positions = [0, 0, 0, 0.02, 0, 0, 1, 1, 1]
    const { positions: closed, widestGap } = closeSeams({ positions, stitches: [0, 1] })
    expect(Array.from(closed.slice(0, 3))).toEqual([0.01, 0, 0])
    expect(Array.from(closed.slice(3, 6))).toEqual([0.01, 0, 0])
    expect(Array.from(closed.slice(6))).toEqual([1, 1, 1])
    expect(widestGap).toBeCloseTo(0.02)
  })

  test('normals are shared across a closed seam, so it shades as one surface', () => {
    // Two triangles meeting at a crease, each with its own copy of the shared edge.
    const positions = [0, 0, 0, 0, 1, 0, 1, 0, 0.5, 0, 0, 0, 0, 1, 0, -1, 0, 0.5]
    const normals = clothNormals({ positions, indices: [0, 2, 1, 3, 4, 5] })
    expect(Array.from(normals.slice(0, 3))).toEqual(Array.from(normals.slice(9, 12)))
    expect(normals[0]).toBeCloseTo(0)
  })

  test('trimming below a height cuts both sides of a seam at the same point, with flat coordinates to match', () => {
    // A quad from y 0 to 1, as two triangles; cut at 0.25.
    const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]
    const flat = [0, 0, 100, 0, 100, 100, 0, 100]
    const trimmed = trimBelow({ positions, flat, indices: [0, 1, 2, 0, 2, 3], pieceOf: [0, 0, 0, 0], height: 0.25 })
    const ys = Array.from({ length: trimmed.positions.length / 3 }, (_, i) => trimmed.positions[i * 3 + 1]!)
    expect(Math.min(...ys)).toBeCloseTo(0.25)
    // The points below are dropped; the shared diagonal is cut once.
    expect(trimmed.remap[0]).toBe(-1)
    expect(trimmed.remap[1]).toBe(-1)
    expect(trimmed.positions.length / 3).toBe(5)

    for (let i = 0; i < trimmed.positions.length / 3; i += 1) {
      expect(trimmed.flat[i * 2 + 1]).toBeCloseTo(trimmed.positions[i * 3 + 1]! * 100)
    }
  })

  test('wrapping bends a front and a back of the same width into one tube that meets at the sides', () => {
    // One row each: front and back, from x −0.2 to 0.2.
    const xs = [-0.2, -0.1, 0, 0.1, 0.2]
    const positions = [...xs.flatMap((x) => [x, 1, 0.1]), ...xs.flatMap((x) => [x, 1, -0.1])]
    const pieceOf = [...xs.map(() => 0), ...xs.map(() => 1)]
    const out = wrapAroundBody({ positions, pieceOf, facing: new Map([[0, WRAP_ANCHORS.front], [1, WRAP_ANCHORS.back]]) })
    const at = (i: number) => [out[i * 3]!, out[i * 3 + 1]!, out[i * 3 + 2]!]
    // Front and back edges meet at the side seam.
    expect(at(0)[0]).toBeCloseTo(at(5)[0]!)
    expect(at(0)[2]).toBeCloseTo(at(5)[2]!)
    expect(at(4)[2]).toBeCloseTo(0)
    // The centres stand in front and behind, a radius out.
    const radius = (2 * 0.2) / Math.PI
    expect(at(2)[2]).toBeCloseTo(radius)
    expect(at(7)[2]).toBeCloseTo(-radius)
    expect(at(2)[1]).toBe(1)
  })

  test.each(['vest', 'crop', 'dress'])('every %s piece finds its mirror image on the pattern: itself, or the other sleeve', (templateId) => {
    const pattern = patternTemplateFor({ templateId, templateVersion: 1 })!.pattern
    const built = clothFromPattern({ pattern, colliders: bodyColliders(), spacing: 12 })
    const partners = mirrorPartners({ start: built.input.positions, flat: built.flat, pieceOf: built.pieceOf, indices: built.triangles })
    const named = Object.fromEntries([...partners].map(([piece, partner]) => [built.pieceIds[piece], built.pieceIds[partner.piece]]))

    for (const id of built.pieceIds) {
      const mirror = id.endsWith('R') ? `${id.slice(0, -1)}L` : id.endsWith('L') ? `${id.slice(0, -1)}R` : id
      expect(named[id], id).toBe(mirror)
    }

    // The start is symmetric, so evening it out moves each point by less than half the 12 mm lattice.
    const even = symmetrize({ positions: built.input.positions, flat: built.flat, indices: built.triangles, pieceOf: built.pieceOf, partners })
    expect(even.moved).toBeLessThan(0.006)
  })
})

describe('stitch normal map (scripts/clean-normal-map.mjs)', () => {
  test('a plain map is flat, and a bright stitch line raises a ridge', () => {
    const width = 9
    const height = 9
    const rgba = new Uint8Array(width * height * 4).fill(20)
    const flat = stitchNormals({ rgba, width, height })
    expect(Array.from(flat.slice(0, 4))).toEqual([128, 128, 255, 255])

    // A bright vertical line down x = 4.
    for (let y = 0; y < height; y += 1) {
      rgba.set([255, 255, 255, 255], (y * width + 4) * 4)
    }

    const ridged = stitchNormals({ rgba, width, height })
    const red = (x: number) => ridged[(4 * width + x) * 4]!
    expect(red(3)).toBeLessThan(128)
    expect(red(5)).toBeGreaterThan(128)
    expect(red(0)).toBe(128)
  })

  test('swapping one buffer view keeps the others byte for byte', () => {
    const json = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: 12 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 3 },
        { buffer: 0, byteOffset: 4, byteLength: 4 },
        { buffer: 0, byteOffset: 8, byteLength: 4 },
      ],
    }
    const bin = new Uint8Array([1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11])
    const glb = replaceBufferView({ json: structuredClone(json), bin, viewIndex: 1, replacement: new Uint8Array([40, 41, 42, 43, 44, 45]) })
    const read = readGlb(glb)
    const view = (index: number) => {
      const entry = read.json.bufferViews[index]!
      return Array.from(read.bin.subarray(entry.byteOffset ?? 0, (entry.byteOffset ?? 0) + entry.byteLength))
    }
    expect(view(0)).toEqual([1, 2, 3])
    expect(view(1)).toEqual([40, 41, 42, 43, 44, 45])
    expect(view(2)).toEqual([8, 9, 10, 11])
    expect(read.json.bufferViews.every((entry) => (entry.byteOffset ?? 0) % 4 === 0)).toBe(true)
  })
})
