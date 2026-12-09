import { BufferAttribute, BufferGeometry, type InterleavedBufferAttribute, type Material, Mesh } from 'three'

/**
 * A skin: a second mesh drawn over a garment mesh, sharing its shape, for
 * the fit and strain maps and the pattern link's highlight. It is a child
 * of the mesh it covers, so it follows every move; its geometry has its
 * own attributes over the garment's arrays, so disposing the skin never
 * deletes the GPU buffers the garment is drawn from.
 */

/** A new attribute over the same data, so it gets its own GPU buffer. */
export function ownAttribute(attribute: BufferAttribute | InterleavedBufferAttribute) {
  return attribute instanceof BufferAttribute
    ? new BufferAttribute(attribute.array, attribute.itemSize, attribute.normalized)
    : attribute.clone()
}

export type Skin = { source: Mesh; geometry: BufferGeometry; position: unknown; mesh: Mesh }

/** Marks a skin (and anything else drawn over the garment) so walks over the garment skip it. */
export const SKIN_FLAG = 'fitMap'

export function isSkin(object: { userData: Record<string, unknown> }) {
  return object.userData[SKIN_FLAG] === true
}

export function addSkin({
  source,
  material,
  name,
  color,
  colorSize = 3,
  index,
}: {
  source: Mesh
  material: Material
  name: string
  /** Per-vertex colours, linear RGB (or RGBA, with `colorSize` 4). */
  color?: Float32Array
  colorSize?: 3 | 4
  /** Triangles to draw (vertex index triples); the source's own when left out. */
  index?: Uint32Array
}): Skin {
  const position = source.geometry.getAttribute('position')
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', ownAttribute(position))
  const normal = source.geometry.getAttribute('normal')
  if (normal) geometry.setAttribute('normal', ownAttribute(normal))

  if (index) {
    geometry.setIndex(new BufferAttribute(index, 1))
  } else if (source.geometry.index) {
    geometry.setIndex(ownAttribute(source.geometry.index))
  }

  if (color) geometry.setAttribute('color', new BufferAttribute(color, colorSize))
  const mesh = new Mesh(geometry, material)
  mesh.name = name
  mesh.userData[SKIN_FLAG] = true
  // Never picked: taps go to the garment underneath.
  mesh.raycast = () => {}
  source.add(mesh)
  return { source, geometry, position, mesh }
}

export function removeSkin(skin: Skin) {
  skin.source.remove(skin.mesh)
  skin.geometry.dispose()
}

/** Whether a skin no longer fits its mesh: re-fitted, reshaped, or gone. */
export function skinStale(skin: Skin, sources: readonly Mesh[]) {
  return !sources.includes(skin.source) || skin.position !== skin.source.geometry.getAttribute('position')
}
