import { createContext } from 'react'

import type { ArmPose, AvatarMeasurements, LegPose } from '../../lib/avatar-geometry'
import type { BodyMesh } from '../../lib/cloth/body-field'
import type { FitSize } from '../../lib/fit-estimate'
import type { ClothingPose } from '../../lib/tee-geometry'

/** AvatarBody sets 'worn' so house-form sleeves hang over the mannequin's arms. */
export const ClothingPoseContext = createContext<ClothingPose>('flat')

/**
 * AvatarBody sets the figure a real model is fitted to (its bust and hips:
 * `fitGarment`) and how far the model's frame stands above the body's
 * (`modelShoulderLift`), and how its arms hang (`modelArmPose`, so each
 * sleeve eases round the arm in it), and the size it is worn in at its own
 * measure (`wearTrueSize`); null wherever a garment is shown on its own.
 */
export const GarmentFitContext = createContext<{
  measurements: AvatarMeasurements
  lift: number
  armPose: ArmPose
  legPose: LegPose
  size: FitSize
  /** Cut close through the bodice (`isFittedModel`). */
  fitted: boolean
  /** Whether it also eases out over the bust and hips: the tee. */
  ease: boolean
} | null>(null)

/**
 * AvatarBody sets the figure a Pattern design is draped on (`PatternGarment`):
 * its real body once loaded, and its size against the base body (across,
 * up), which places the standard drape on it until its own lands. `failed`
 * is true when the figure couldn't be loaded: the standard drape is worn.
 * Null wherever a garment is shown on its own.
 */
export const FigureDrapeContext = createContext<{ key: string; body: BodyMesh | null; scale: readonly [number, number]; failed: boolean } | null>(null)
