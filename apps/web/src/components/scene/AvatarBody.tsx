import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Group } from 'three'

import {
  createProceduralAvatar,
  disposeAvatarGroup,
  modelShoulderLift,
  realGarmentSeat,
  type AvatarMeasurements,
} from '../../lib/avatar-geometry'
import { useEditorStore } from '../../lib/editor-store'
import { ClothingPoseContext, GarmentFitContext } from './clothing-pose'

/**
 * The mannequin wearing `children`. In the studio it follows the editor
 * (its measurements, the design's model); the share page passes the
 * published design's instead, since the store isn't that design's there.
 */
export function AvatarBody({
  children,
  measurements: measurementsProp,
  modelSrc: modelSrcProp,
  garmentId: garmentIdProp,
}: {
  children?: ReactNode
  measurements?: AvatarMeasurements
  /** The real model worn (`document.modelSrc` when it has a `modelFrame`); null for the procedural tee. */
  modelSrc?: string | null
  garmentId?: string
}) {
  const storeMeasurements = useEditorStore((state) => state.avatarMeasurements)
  // A real model stands in the mannequin's scale; its seat drops it onto the shoulders.
  const storeModelSrc = useEditorStore((state) => (state.document.modelFrame ? (state.document.modelSrc ?? '') : null))
  const storeGarmentId = useEditorStore((state) => state.garmentId)
  const modelSrc = modelSrcProp === undefined ? storeModelSrc : modelSrcProp
  const realSeat = useMemo(() => (modelSrc === null ? null : realGarmentSeat({ modelSrc })), [modelSrc])
  const avatarMeasurements = measurementsProp ?? storeMeasurements
  // The tee eases out over each figure's bust and hips (garment-fit.ts).
  const fitsTee = (garmentIdProp ?? storeGarmentId) === 'tee'
  const fit = useMemo(
    () => (realSeat && fitsTee ? { measurements: avatarMeasurements, lift: modelShoulderLift({ modelSrc }) } : null),
    [avatarMeasurements, fitsTee, modelSrc, realSeat],
  )
  const [mount, setMount] = useState<{
    root: Group
    garment: ReturnType<typeof createProceduralAvatar>['garment']
  } | null>(null)
  const mountRef = useRef(mount)
  mountRef.current = mount

  useEffect(() => {
    const built = createProceduralAvatar({ measurements: avatarMeasurements })
    setMount((previous) => {
      if (previous) {
        disposeAvatarGroup({ group: previous.root })
      }

      return {
        root: built.root,
        garment: built.garment,
      }
    })
  }, [avatarMeasurements])

  useEffect(() => {
    return () => {
      const current = mountRef.current

      if (current) {
        disposeAvatarGroup({ group: current.root })
      }
    }
  }, [])

  if (!mount) {
    return null
  }

  return (
    <group>
      <primitive object={mount.root} />
      <group position={mount.garment.position} scale={mount.garment.scale}>
        <ClothingPoseContext.Provider value="worn">
          {realSeat ? (
            <group position={realSeat.position} scale={realSeat.scale}>
              <GarmentFitContext.Provider value={fit}>{children}</GarmentFitContext.Provider>
            </group>
          ) : (
            children
          )}
        </ClothingPoseContext.Provider>
      </group>
    </group>
  )
}
