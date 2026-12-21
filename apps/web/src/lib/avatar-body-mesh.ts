import { type Object3D, Vector3 } from 'three'

import { type ArmPose, type AvatarMeasurements, BASE_CHEST_CM, BASE_HEIGHT_CM, type LegPose } from './avatar-geometry'
import { bodyKeyOf } from './avatar-body-key'
import { styledBuild } from './avatar-display'
import type { BodyMesh } from './cloth/body-field'
import { createStyledFigure } from './styled-figure'

/**
 * The figure `AvatarBody` draws, as a plain mesh in the room's metres: posed,
 * scaled, whole. Its key names the house pose a Pattern design is draped on;
 * posed for a ready model (`armPose`, `legPose`) it is only measured against.
 */
export function avatarBodyMesh({
  scene,
  measurements,
  armPose,
  legPose,
}: {
  scene: Object3D
  measurements: AvatarMeasurements
  armPose?: ArmPose
  legPose?: LegPose
}): BodyMesh | null {
  const { root, body } = createStyledFigure({ scene, build: styledBuild(measurements.build), armPose, legPose })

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
