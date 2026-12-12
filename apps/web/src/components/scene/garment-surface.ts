import type { BufferAttribute, BufferGeometry, Matrix4, Mesh } from 'three'

import { createSurfaceMap, type SurfaceMap, type SurfacePart } from '../../lib/trims/surface-map'
import type { HostPart } from '../../lib/trims/trim-geometry'

/**
 * A ready-made garment's surface in its own frame (`surface-map.ts`): where
 * a panel point lands on the model. Trims are laid on it (`GarmentTrims`),
 * and the 3D resize handles sit on it (`CornerHandles`).
 */

/** Trim such as a collar or hardware: not cloth a neckline is found on. */
const NOT_CLOTH = /collar|hardware|trim/i

/** A float copy of any attribute (interleaved or quantised ones too). */
function floatsOf(attribute: BufferAttribute) {
  const out = new Float32Array(attribute.count * attribute.itemSize)
  const getters = [attribute.getX, attribute.getY, attribute.getZ, attribute.getW]

  for (let i = 0; i < attribute.count; i += 1) {
    for (let d = 0; d < attribute.itemSize; d += 1) {
      out[i * attribute.itemSize + d] = getters[d]!.call(attribute, i)
    }
  }

  return out
}

export type Surface = {
  map: SurfaceMap
  hosts: HostPart[]
  /** Each part's mesh, whose material a pocket on it wears. */
  meshes: Mesh[]
  neckParts: { positions: Float32Array; index: ArrayLike<number> | null }[]
}

export function buildSurface({
  meshes,
  toGarment,
  rects,
  printUv,
  bare = false,
}: {
  meshes: readonly Mesh[]
  toGarment: readonly Matrix4[]
  rects: Record<string, { u0: number; v0: number; u1: number; v1: number }>
  printUv: 'uv' | 'uv1'
  /** Only where things land (resize handles): no copies of each part's other attributes for a pocket to wear. */
  bare?: boolean
}): Surface {
  const parts: SurfacePart[] = []
  const hosts: HostPart[] = []
  const used: Mesh[] = []
  const neckParts: Surface['neckParts'] = []

  meshes.forEach((mesh, index) => {
    const geometry = mesh.geometry as BufferGeometry
    const position = geometry.getAttribute('position') as BufferAttribute | undefined
    const normal = geometry.getAttribute('normal') as BufferAttribute | undefined

    if (!position || !normal || mesh.userData.printable === false) {
      return
    }

    const matrix = toGarment[index]!
    const positions = floatsOf(position)
    const normals = floatsOf(normal)
    const e = matrix.elements

    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!]
      positions[i] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!
      positions[i + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!
      positions[i + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!
      const [a, b, c] = [normals[i]!, normals[i + 1]!, normals[i + 2]!]
      normals[i] = e[0]! * a + e[4]! * b + e[8]! * c
      normals[i + 1] = e[1]! * a + e[5]! * b + e[9]! * c
      normals[i + 2] = e[2]! * a + e[6]! * b + e[10]! * c
    }

    const index3 = geometry.index ? geometry.index.array : null

    if (!NOT_CLOTH.test(mesh.name)) {
      neckParts.push({ positions, index: index3 })
    }

    const print = geometry.getAttribute(printUv) as BufferAttribute | undefined

    if (!print) {
      return
    }

    const extra = bare
      ? []
      : Object.entries(geometry.attributes)
      .filter(([name, attribute]) => name !== 'position' && name !== 'normal' && attribute.itemSize <= 4 && !('isInterleavedBufferAttribute' in attribute && name === 'skinIndex'))
      .map(([name, attribute]) => ({ name, array: floatsOf(attribute as BufferAttribute), itemSize: attribute.itemSize }))

    // The ink shader reads the print UVs as `inkUv`; a pocket carries them under that name too.
    if (!bare && !extra.some((entry) => entry.name === 'inkUv')) {
      extra.push({ name: 'inkUv', array: floatsOf(print), itemSize: 2 })
    }

    parts.push({ positions, normals, printUv: floatsOf(print), index: index3 })
    hosts.push({ extra })
    used.push(mesh)
  })

  return { map: createSurfaceMap({ parts, rects }), hosts, meshes: used, neckParts }
}

