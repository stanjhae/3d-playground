import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { beforeAll, describe, expect, test } from 'vitest'

import { listRailGarments } from './garments'
import { resolveTemplate, templateForGarment } from './template-manifest'

/**
 * The cloth shader prints front faces only (`INK_SIDE` in apply-ink.ts), so
 * every model must wind its printed cloth with the outside in front: a piece
 * wound the other way would lose its print where it is seen. Checked on the
 * models themselves: from a printed triangle, whichever side looks out to
 * open air must be its front.
 */

/** Printed triangles looked at on each model. */
const SAMPLES = 1200

let io: NodeIO

beforeAll(async () => {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
})

const files = [
  ...new Set(
    listRailGarments().flatMap(({ id }) => {
      const template = templateForGarment({ garmentId: id })
      const resolved = template ? resolveTemplate(template) : null
      return resolved?.ok ? [resolved.manifest.geometry.file] : []
    }),
  ),
]

describe('the printed side of every garment is its outside', () => {
  test('covers the garments on offer', () => {
    expect(files.length).toBeGreaterThan(8)
  })

  test.each(files)('%s', async (file) => {
    const { readFileSync } = (await import(
      // @ts-expect-error Node built-in
      'node:fs'
    )) as { readFileSync: (path: string) => Uint8Array<ArrayBuffer> }
    const document = await io.readBinary(readFileSync(`public${file}`))
    const positions: number[] = []
    const printed: number[] = []
    const point = new Vector3()

    for (const node of document.getRoot().listNodes()) {
      const matrix = new Matrix4().fromArray(node.getWorldMatrix())

      for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        const position = primitive.getAttribute('POSITION')!
        const uv = primitive.getAttribute('TEXCOORD_1')
        const indices = primitive.getIndices()?.getArray() ?? Uint32Array.from({ length: position.getCount() }, (_, index) => index)

        for (let at = 0; at < indices.length; at += 3) {
          const corners = [indices[at]!, indices[at + 1]!, indices[at + 2]!]

          if (uv && corners.every((corner) => uv.getElement(corner, [0, 0])[0]! >= 0)) {
            printed.push(positions.length / 3)
          }

          for (const corner of corners) {
            point.fromArray(position.getElement(corner, [0, 0, 0])).applyMatrix4(matrix)
            positions.push(point.x, point.y, point.z)
          }
        }
      }
    }

    // A procedural model has no print UV set of its own: nothing to check here.
    if (printed.length === 0) {
      return
    }

    const corners = new Float32Array(positions)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(corners.slice(), 3))
    const bvh = new MeshBVH(geometry)
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
    const ray = new Ray()
    const open = ({ side }: { side: 1 | -1 }) => {
      const normal = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize().multiplyScalar(side)
      ray.direction.copy(normal)
      ray.origin.copy(a).add(b).add(c).divideScalar(3).addScaledVector(normal, 0.00005)
      return !bvh.raycastFirst(ray, DoubleSide)
    }
    let front = 0
    let back = 0

    for (let at = 0; at < printed.length; at += Math.max(1, Math.floor(printed.length / SAMPLES))) {
      const start = printed[at]! * 3
      a.fromArray(corners, start)
      b.fromArray(corners, start + 3)
      c.fromArray(corners, start + 6)
      const [outside, inside] = [open({ side: 1 }), open({ side: -1 })]
      front += outside && !inside ? 1 : 0
      back += inside && !outside ? 1 : 0
    }

    expect(front, 'printed cloth seen from outside').toBeGreaterThan(100)
    expect(back / (front + back), 'printed cloth wound inside out').toBeLessThan(0.02)
  }, 30_000)
})
