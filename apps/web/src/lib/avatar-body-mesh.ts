import { type Object3D, Vector3 } from 'three'

import { type AvatarMeasurements, BASE_CHEST_CM, BASE_HEIGHT_CM } from './avatar-geometry'
import { styledBuild } from './avatar-display'
import type { BodyMesh } from './cloth/body-field'
import { createStyledFigure } from './styled-figure'

/**
 * Bumped when the figures' models, pose or scaling change the skin cloth
 * rests on, so drapes stored on the old body are no longer looked up.
 */
export const BODY_VERSION = 1

/**
 * Names the body a drape was made on. Only what changes the skin counts:
 * the build's model, and how far it is stretched across and up (the styled
 * figures take nothing from the waist or the hips), so two presets alike in
 * those share a drape.
 */
export function bodyKeyOf({ measurements }: { measurements: AvatarMeasurements }) {
  return `b${BODY_VERSION}:${styledBuild(measurements.build)}:${measurements.height}x${measurements.chest}`
}

/** The figure `AvatarBody` draws, as a plain mesh in the room's metres: posed, scaled, whole. */
export function avatarBodyMesh({ scene, measurements }: { scene: Object3D; measurements: AvatarMeasurements }): BodyMesh | null {
  const { root, body } = createStyledFigure({ scene, build: styledBuild(measurements.build) })

  if (!body) {
    return null
  }

  const across = measurements.chest / BASE_CHEST_CM
  const up = measurements.height / BASE_HEIGHT_CM
  root.updateMatrixWorld(true)
  body.mesh.skeleton.update()
  const count = body.rest.length / 3
  const positions = new Float32Array(count * 3)
  const point = new Vector3()

  for (let v = 0; v < count; v += 1) {
    body.mesh.getVertexPosition(v, point).applyMatrix4(body.mesh.matrixWorld)
    positions.set([point.x * across, point.y * up, point.z * across], v * 3)
  }

  body.mesh.geometry.dispose()
  return { key: bodyKeyOf({ measurements }), positions, index: Uint32Array.from(body.fullIndex), scale: [across, up] }
}
