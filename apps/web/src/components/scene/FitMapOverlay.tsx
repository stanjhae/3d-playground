import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  type Group,
  type InterleavedBufferAttribute,
  Mesh,
  MeshLambertMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three'

import { ARM_LENGTH, ARM_START, armFrame, type ArmPose, type AvatarMeasurements } from '../../lib/avatar-geometry'
import { easeAtHeight, easeColor, estimateFit, type FitSize } from '../../lib/fit-estimate'

/** Within this of an arm's axis (metres, base frame), cloth is sleeve. */
const SLEEVE_REACH = 0.09

/** A new attribute over the same data, so it gets its own GPU buffer. */
function ownAttribute(attribute: BufferAttribute | InterleavedBufferAttribute) {
  return attribute instanceof BufferAttribute
    ? new BufferAttribute(attribute.array, attribute.itemSize, attribute.normalized)
    : attribute.clone()
}

type Overlay = { source: Mesh; geometry: BufferGeometry; position: unknown; mesh: Mesh }

/**
 * The fit map: a coloured skin over every mesh of the worn garment, tight
 * (red) to loose (blue), from `estimateFit`. Each vertex takes its zone's
 * ease by its height on the body, or the sleeves' near an arm. Loaded only
 * when the map is turned on (AvatarBody).
 */
export default function FitMapOverlay({
  garment,
  body,
  garmentId,
  size,
  measurements,
  armPose,
}: {
  /** The group holding the worn garment's meshes. */
  garment: RefObject<Group | null>
  /** The mannequin's root: its frame, divided by its scale, is the base body frame. */
  body: Group
  garmentId: string
  size: FitSize
  measurements: AvatarMeasurements
  armPose: ArmPose
}) {
  const fits = useMemo(() => estimateFit({ garmentId, size, measurements }), [garmentId, measurements, size])
  const invalidate = useThree((state) => state.invalidate)
  const overlays = useRef<Overlay[]>([])
  const material = useRef<MeshLambertMaterial | null>(null)

  if (!material.current) {
    material.current = new MeshLambertMaterial({
      vertexColors: true,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      // Colours read as the legend's, not tone-mapped.
      toneMapped: false,
    })
  }

  const clear = () => {
    for (const overlay of overlays.current) {
      overlay.source.remove(overlay.mesh)
      overlay.geometry.dispose()
    }
    overlays.current = []
  }

  // The colours depend on the size and figure: rebuild when they change.
  useEffect(() => {
    clear()
    invalidate()
    return () => {
      clear()
      invalidate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fits, armPose, body])

  useEffect(() => () => material.current?.dispose(), [])

  useFrame(() => {
    const root = garment.current
    if (!root) return

    const sources: Mesh[] = []
    root.traverse((object) => {
      if (object instanceof Mesh && !object.userData.fitMap && object.geometry.getAttribute('position')) sources.push(object)
    })

    // A mesh re-fitted or reshaped since gets a new skin.
    const stale = overlays.current.some(
      (overlay) => !sources.includes(overlay.source) || overlay.position !== overlay.source.geometry.getAttribute('position'),
    )
    if (!stale && overlays.current.length === sources.length) return

    clear()
    body.updateMatrixWorld(true)
    const toBody = body.matrixWorld.clone().invert()
    const arms = (['left', 'right'] as const).map((side) => armFrame({ side, pose: armPose }))
    const sleeves = fits.find((fit) => fit.zone === 'sleeves')
    const point = new Vector3()
    const offset = new Vector3()
    const color = new Color()

    for (const source of sources) {
      const position = source.geometry.getAttribute('position')
      const colors = new Float32Array(position.count * 3)
      const toBase = toBody.clone().multiply(source.matrixWorld)

      for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position, index).applyMatrix4(toBase)
        let ease = easeAtHeight({ fits, y: point.y })

        if (sleeves) {
          for (const arm of arms) {
            offset.copy(point).sub(arm.origin)
            const along = offset.dot(arm.dir)
            if (along < ARM_START || along > ARM_START + ARM_LENGTH) continue
            if (offset.addScaledVector(arm.dir, -along).length() < SLEEVE_REACH && Math.abs(point.x) > 0.19) {
              ease = sleeves.ease
            }
          }
        }

        // The ramp is sRGB, as the legend shows it; vertex colours are linear.
        const [r, g, b] = easeColor({ ease })
        color.setRGB(r, g, b, SRGBColorSpace)
        colors[index * 3] = color.r
        colors[index * 3 + 1] = color.g
        colors[index * 3 + 2] = color.b
      }

      // Its own attributes over the garment's arrays: disposing the overlay
      // must not delete the GPU buffers the garment is drawn from.
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', ownAttribute(position))
      const normal = source.geometry.getAttribute('normal')
      if (normal) geometry.setAttribute('normal', ownAttribute(normal))
      if (source.geometry.index) geometry.setIndex(ownAttribute(source.geometry.index))
      geometry.setAttribute('color', new BufferAttribute(colors, 3))
      const mesh = new Mesh(geometry, material.current!)
      mesh.name = 'fit-map'
      mesh.userData.fitMap = true
      // Never picked: taps go to the garment underneath.
      mesh.raycast = () => {}
      source.add(mesh)
      overlays.current.push({ source, geometry, position, mesh })
    }

    invalidate()
  })

  return null
}
