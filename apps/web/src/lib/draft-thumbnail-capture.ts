import type { Object3D } from 'three'

import { renderFromView } from './capture-still'
import { presentationView } from './fit-camera'
import { waitForDrape } from './pattern-drape-status'
import { presentedBounds } from './presented-bounds'
import { type StageFraming, modelSeat, presetTarget, stillSeat } from './studio-camera'

/** The My Studio card still (collaborator point 13): small, and the same size as the flat one. */
export const DRAFT_STILL = { width: 240, height: 260 } as const

type Vec3 = [number, number, number]
type FrameVec3 = readonly [number, number, number]

/** Where the card's front still is taken from, and what it looks at. */
export type FrontView = { seat: Vec3; target: Vec3 }

/**
 * The card's front view, framed as the share stage and the published stills
 * frame the garment (collaborator point 8): measured from the scene
 * (`presentedBounds`: the garment, or the figure wearing it) and fitted to
 * the card's shape (`presentationView`). Before anything is drawn there is
 * nothing to measure, and the publish still's seat stands in: a real model
 * fitted by its own size, otherwise the preset seat. Worked out from the
 * scene, never by moving the studio's camera.
 */
export function thumbnailFrontView({
  scene,
  modelFrame,
  framing,
}: {
  scene: Object3D
  modelFrame?: { min: FrameVec3; max: FrameVec3; sleeves: { left?: FrameVec3; right?: FrameVec3 } }
  framing: StageFraming
}): FrontView {
  const box = presentedBounds({ root: scene })

  if (box) {
    const view = presentationView({ box, preset: 'front', aspect: DRAFT_STILL.width / DRAFT_STILL.height })
    return { seat: view.position, target: view.target }
  }

  if (modelFrame) {
    return modelSeat({ preset: 'front', frame: modelFrame, live: false })
  }

  return { seat: [...stillSeat({ preset: 'front', framing })], target: [...presetTarget({ preset: 'front' })] }
}

/**
 * A front still of the garment for the owner's My Studio card, taken
 * without touching the studio (collaborator point 13): `renderFromView`
 * draws one frame from a second camera and puts the person's view straight
 * back, so nothing the studio is doing (a drag, a glide, a publish) sees a
 * change. Empty when there is no live studio canvas, `ready` says no, or
 * the garment is still draping.
 */
export async function captureFrontThumbnail({
  canvas,
  ready,
  frontView,
}: {
  canvas: HTMLCanvasElement | null
  /** Asked again just before the frame is drawn: false skips this still. */
  ready: () => boolean
  frontView: ({ scene }: { scene: Object3D }) => FrontView
}): Promise<string> {
  if (!canvas || !ready() || typeof document === 'undefined') {
    return ''
  }

  if ((await waitForDrape({ timeoutMs: 5_000 })) === 'timeout') {
    return ''
  }

  return renderFromView({
    canvas,
    width: DRAFT_STILL.width,
    height: DRAFT_STILL.height,
    view: ({ scene }) => {
      if (!ready()) {
        return null
      }

      const { seat, target } = frontView({ scene })
      return { position: seat, target }
    },
    // A browser that can't encode WebP (older Safari) answers PNG.
    type: 'image/webp',
    quality: 0.82,
  })
}
