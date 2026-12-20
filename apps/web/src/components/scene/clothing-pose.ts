import { createContext } from 'react'

import type { ArmPose, AvatarMeasurements } from '../../lib/avatar-geometry'
import type { BodyMesh } from '../../lib/cloth/body-field'
import type { ClothingPose } from '../../lib/tee-geometry'

/** AvatarBody sets 'worn' so house-form sleeves hang over the mannequin's arms. */
export const ClothingPoseContext = createContext<ClothingPose>('flat')

/**
 * AvatarBody sets the figure a real model is fitted to (its bust and hips:
 * `fitGarment`) and how far the model's frame stands above the body's
 * (`modelShoulderLift`), and how its arms hang (`modelArmPose`, so each
 * sleeve eases round the arm in it); null wherever a garment is shown on
 * its own.
 */
export const GarmentFitContext = createContext<{ measurements: AvatarMeasurements; lift: number; armPose: ArmPose } | null>(null)

/**
 * AvatarBody sets the figure a Pattern design is draped on (`PatternGarment`):
 * its real body once loaded, and its size against the base body (across,
 * up), which places the standard drape on it until its own lands. `failed`
 * is true when the figure couldn't be loaded: the standard drape is worn.
 * Null wherever a garment is shown on its own.
 */
export const FigureDrapeContext = createContext<{ body: BodyMesh | null; scale: readonly [number, number]; failed: boolean } | null>(null)
