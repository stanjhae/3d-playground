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

/** Every vertex of the lit surfaces under `root`, in world space. */
function surfaceBox({ root }: { root: Object3D }) {
  const box = new Box3()
  const point = new Vector3()
  const instance = new Matrix4()
  const corners = new Box3()

  root.traverseVisible((node) => {
    if (!isLitSurface(node)) {
      return
    }

    // Instanced trims (stitches, buttons): each copy where it sits, not the
    // shared shape at the origin, which framed a unit box round the root.
    if (node instanceof InstancedMesh) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox()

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
