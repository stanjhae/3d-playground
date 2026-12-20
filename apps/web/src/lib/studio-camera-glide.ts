import { create } from 'zustand'

import type { Box, FittedView } from './fit-camera'
import { prefersReducedMotion } from './prefers-reduced-motion'
import type { CameraPresetName } from './studio-camera'

/**
 * The glide to the chest (client, 17 Dec): a Fabric or Surface tapped in
 * Colour & fabric brings the camera in, so the change is seen on cloth
 * rather than on a whole garment a hand high. It stays there while cloths
 * are compared and goes back when the choice is left. A hand on the garment,
 * or a view picked, ends it: the camera is the user's from then on.
 * `stage-fit.ts` moves the camera; this holds the rule.
 */

/** How close it comes, as a share of the distance the whole garment is framed from. */
export const GLIDE_REACH = 0.6
/** Where it looks, as a share of the garment's height up from its hem: the chest. */
export const GLIDE_HEIGHT = 0.68

/** Whether a tap may move the camera. */
export function mayGlide({
  reducedMotion,
  turning,
  preset,
}: {
  reducedMotion: boolean
  /** A hand is on the garment now. */
  turning: boolean
  preset: CameraPresetName
}) {
  // A sleeve view is a close-up already, and of something else.
  return !reducedMotion && !turning && preset !== 'left' && preset !== 'right'
}

/** The glide's seat for a framed view: the same direction, closer, aimed at the chest. */
export function glideView({ view, box }: { view: FittedView; box: Box }): FittedView {
  const target: FittedView['target'] = [view.target[0], box.min[1] + (box.max[1] - box.min[1]) * GLIDE_HEIGHT, view.target[2]]
  return {
    target,
    position: [0, 1, 2].map((axis) => target[axis]! + (view.position[axis]! - view.target[axis]!) * GLIDE_REACH) as FittedView['position'],
    distance: view.distance * GLIDE_REACH,
  }
}

/** Whether the camera is in at the chest. The stage reports a hand on it (`turning`). */
export const useClothGlide = create<{ near: boolean; turning: boolean }>(() => ({ near: false, turning: false }))

/** A Fabric or Surface was tapped. */
export function glideToCloth({ preset }: { preset: CameraPresetName }) {
  if (mayGlide({ reducedMotion: prefersReducedMotion(), turning: useClothGlide.getState().turning, preset })) {
    useClothGlide.setState({ near: true })
  }
}

/** The choice was left, a view picked, or a hand took the garment. */
export function endClothGlide() {
  if (useClothGlide.getState().near) {
    useClothGlide.setState({ near: false })
  }
}
