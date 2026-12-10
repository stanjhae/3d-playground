import { createContext } from 'react'

import type { ArmPose, AvatarMeasurements } from '../../lib/avatar-geometry'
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
