import type { AvatarMeasurements } from './avatar-geometry'
import { styledBuild } from './avatar-display'

/**
 * Bumped when the figures' models, pose or scaling change the skin cloth
 * rests on, so drapes stored on the old body are no longer looked up.
 */
export const BODY_VERSION = 1

/**
 * Names the body a drape was made on. Only what changes the skin counts:
 * the build's model, and how far it is stretched across and up (the styled
 * figures take nothing from the waist or the hips), so two presets alike in
 * those share a drape. Apart from `avatar-body-mesh.ts` so what only
 * compares keys doesn't load three.js.
 */
export function bodyKeyOf({ measurements }: { measurements: AvatarMeasurements }) {
  return `b${BODY_VERSION}:${styledBuild(measurements.build)}:${measurements.height}x${measurements.chest}`
}
