import { Box3, InstancedMesh, Matrix4, Mesh, type Object3D, Vector3 } from 'three'

import type { Box } from './fit-camera'
import { figureStillBounds } from './studio-camera'

/**
 * What a presentation frames, measured from the scene as drawn: the
 * garment, or the figure wearing it (head to about the knees, or lower when
 * the garment reaches lower: `figureStillBounds`). `fitCameraToBox` takes
 * it from here, so the share stage, Runway, the published stills and the
 * My Studio card stills all frame the same thing the same way.
 */

/** `AvatarBody.tsx`'s names: the figure, and the garment it wears. */
const FIGURE = 'avatar-root'
const WORN_GARMENT = 'avatar-garment'

/** Shown, with every parent shown too. */
function shown(object: Object3D) {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible) {
      return false
    }
  }

  return true
}

/**
 * A lit surface: the garment and the figure are drawn with standard (PBR)
 * materials. The stage's own meshes are not: the click catcher under the
 * floor, the floor shadows and drei's selection outlines are basic or
 * shader materials, and must not be framed.
 */
function isLitSurface(object: Object3D): object is Mesh {
  if (!(object instanceof Mesh)) {
    return false
  }

  const materials = Array.isArray(object.material) ? object.material : [object.material]
  return materials.some((material) => Boolean((material as { isMeshStandardMaterial?: boolean } | undefined)?.isMeshStandardMaterial))
}

/**
 * Marks an object, and everything under it, as not part of what is framed:
 * helpers drawn with lit materials that aren't the garment, like the trims'
 * shader warm-up (`TrimWarmup`), a speck at the scene's origin for a frame
 * or two.
 */
export const UNFRAMED = 'unframed'

/** Shown, not marked `UNFRAMED`, and the same for its children (`traverseVisible`, pruned). */
function eachFramed(node: Object3D, visit: (node: Object3D) => void) {
  if (!node.visible || node.userData[UNFRAMED]) {
    return
  }

  visit(node)

  for (const child of node.children) {
    eachFramed(child, visit)
  }
}

/**
 * Every vertex of the lit surfaces under `root`, in world space. An
 * instanced mesh's vertices are its shared geometry's, drawn once per
 * instance, so each instance's matrix places them: read bare, the trims'
 * topstitching (a unit cube drawn as a few hundred millimetre dashes) was a
 * metre-wide box at the origin, and the stage zoomed out to frame it
 * (beta, 8 Dec: the tee a fifth of its size once a pocket was added).
 */
function surfaceBox({ root }: { root: Object3D }) {
  const box = new Box3()
  const point = new Vector3()
  const corners = new Box3()
  const instance = new Matrix4()

  eachFramed(root, (node) => {
    if (!isLitSurface(node)) {
      return
    }

    if (node instanceof InstancedMesh) {
      // Each instance's copy of the geometry's own box: exact for the trims' boxes, and a few corners each, not every vertex.
      if (!node.geometry.boundingBox) {
        node.geometry.computeBoundingBox()
      }

      for (let index = 0; index < node.count; index += 1) {
        node.getMatrixAt(index, instance)
        box.union(corners.copy(node.geometry.boundingBox!).applyMatrix4(instance.premultiply(node.matrixWorld)))
      }

      return
    }

    const position = node.geometry.getAttribute('position')

    for (let index = 0; position && index < position.count; index += 1) {
      box.expandByPoint(point.fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld))
    }
  })

  return box
}

export function presentedBounds({
  root,
  wholeFigure = false,
}: {
  root: Object3D
  /**
   * The figure head to feet, round what it wears: the studio's live stage
   * and Runway, where a figure cut off at the shins looked like a mistake.
   */
  wholeFigure?: boolean
}): Box | null {
  root.updateMatrixWorld(true)
  const figure = root.getObjectByName(FIGURE)
  const worn = root.getObjectByName(WORN_GARMENT)

  if (figure && worn && shown(figure) && shown(worn)) {
    const body = new Box3().setFromObject(figure)
    const garment = surfaceBox({ root: worn })

    if (!body.isEmpty() && !garment.isEmpty()) {
      if (wholeFigure) {
        body.union(garment)
        return { min: body.min.toArray(), max: body.max.toArray() }
      }

      return figureStillBounds({
        garment: { min: garment.min.toArray(), max: garment.max.toArray() },
        figure: { top: body.max.y, floor: body.min.y },
      })
    }
  }

  const garment = surfaceBox({ root })
  return garment.isEmpty() ? null : { min: garment.min.toArray(), max: garment.max.toArray() }
}

/** How many surface points an outline keeps at most, spread evenly over the vertices. */
const OUTLINE_POINTS = 2400

/**
 * Directions whose furthest vertex an outline always keeps: the 26 of a
 * cube's faces, edges and corners. A view's edges are reached by vertices
 * close to these, so an outline sampled thinly still reaches them.
 */
const SUPPORT_DIRECTIONS: [number, number, number][] = []
for (const x of [-1, 0, 1]) {
  for (const y of [-1, 0, 1]) {
    for (const z of [-1, 0, 1]) {
      if (x || y || z) SUPPORT_DIRECTIONS.push([x, y, z])
    }
  }
}

/**
 * Points on what `presentedBounds` frames, in world space: the lit surfaces'
 * vertices, thinned to about `OUTLINE_POINTS`, with the furthest one along
 * each of `SUPPORT_DIRECTIONS`; a worn garment adds the figure's box corners.
 * A phone's stage frames these (`stageView`'s `outline`), so the garment is
 * framed by what is drawn, not by its box.
 */
export function presentedOutline({ root }: { root: Object3D }): [number, number, number][] | null {
  root.updateMatrixWorld(true)
  const figure = root.getObjectByName(FIGURE)
  const worn = root.getObjectByName(WORN_GARMENT)
  const wearing = Boolean(figure && worn && shown(figure) && shown(worn))
  const surfaces: Mesh[] = []

  eachFramed(wearing ? worn! : root, (node) => {
    if (isLitSurface(node)) surfaces.push(node)
  })

  let total = 0
  for (const surface of surfaces) {
    total += surface instanceof InstancedMesh ? surface.count * 8 : (surface.geometry.getAttribute('position')?.count ?? 0)
  }

  if (total === 0) {
    return null
  }

  const stride = Math.max(1, Math.floor(total / OUTLINE_POINTS))
  const points: [number, number, number][] = []
  const furthest = SUPPORT_DIRECTIONS.map(() => ({ reach: -Infinity, point: [0, 0, 0] as [number, number, number] }))
  const point = new Vector3()
  const corners = new Box3()
  const instance = new Matrix4()
  let seen = 0
  const take = (vector: Vector3) => {
    const at: [number, number, number] = [vector.x, vector.y, vector.z]
    SUPPORT_DIRECTIONS.forEach(([x, y, z], index) => {
      const reach = at[0] * x + at[1] * y + at[2] * z
      if (reach > furthest[index]!.reach) furthest[index] = { reach, point: at }
    })
    if (seen % stride === 0) points.push(at)
    seen += 1
  }

  for (const surface of surfaces) {
    if (surface instanceof InstancedMesh) {
      if (!surface.geometry.boundingBox) surface.geometry.computeBoundingBox()
      for (let index = 0; index < surface.count; index += 1) {
        surface.getMatrixAt(index, instance)
        corners.copy(surface.geometry.boundingBox!).applyMatrix4(instance.premultiply(surface.matrixWorld))
        for (let corner = 0; corner < 8; corner += 1) {
          take(point.set(corner & 1 ? corners.max.x : corners.min.x, corner & 2 ? corners.max.y : corners.min.y, corner & 4 ? corners.max.z : corners.min.z))
        }
      }
      continue
    }

    const position = surface.geometry.getAttribute('position')
    for (let index = 0; position && index < position.count; index += 1) {
      take(point.fromBufferAttribute(position, index).applyMatrix4(surface.matrixWorld))
    }
  }

  points.push(...furthest.map(({ point: at }) => at))

  if (wearing) {
    const body = new Box3().setFromObject(figure!)
    if (!body.isEmpty()) {
      for (let corner = 0; corner < 8; corner += 1) {
        points.push([corner & 1 ? body.max.x : body.min.x, corner & 2 ? body.max.y : body.min.y, corner & 4 ? body.max.z : body.min.z])
      }
    }
  }

  return points
}
