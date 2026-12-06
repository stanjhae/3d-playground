import { Box3, Mesh, type Object3D, PerspectiveCamera, Vector3 } from 'three'

import { canvasHasScene, isLiveStudioCanvas } from './capture-still'
import { waitForDrape } from './pattern-drape-status'
import {
  STILL_FRAME,
  type StageFraming,
  captureFov,
  figureStillBounds,
  figureStillSeat,
  modelSeat,
  presetTarget,
  stillSeat,
} from './studio-camera'

/** The My Studio card still (collaborator point 13): small, and the same size as the flat one. */
export const DRAFT_STILL = { width: 240, height: 260 } as const

type Vec3 = [number, number, number]
type FrameVec3 = readonly [number, number, number]

/** Where the card's front still is taken from, and what it looks at. */
export type FrontView = { seat: Vec3; target: Vec3 }

/** `AvatarBody.tsx`'s name for the garment the figure wears. */
const WORN_GARMENT = 'avatar-garment'

/**
 * The front view a publish's still would take (`StudioCamera` with
 * `capturingAngles`): a real model fitted by its own size, the figure
 * wearing the garment framed round it in try-on, otherwise the tee's still
 * seat. Worked out from the scene, never by moving the studio's camera.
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
  if (modelFrame) {
    return modelSeat({ preset: 'front', frame: modelFrame, live: false })
  }

  if (framing === 'figure') {
    const figure = scene.getObjectByName('avatar-root')
    const garment = scene.getObjectByName(WORN_GARMENT)

    if (figure?.visible && garment?.visible) {
      scene.updateMatrixWorld()
      const body = new Box3().setFromObject(figure)
      const worn = new Box3()
      const point = new Vector3()

      garment.traverseVisible((node) => {
        const position = node instanceof Mesh ? node.geometry.getAttribute('position') : undefined

        for (let index = 0; position && index < position.count; index += 1) {
          worn.expandByPoint(point.fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld))
        }
      })

      const fitted =
        body.isEmpty() || worn.isEmpty()
          ? null
          : figureStillSeat({
              preset: 'front',
              bounds: figureStillBounds({
                garment: { min: worn.min.toArray(), max: worn.max.toArray() },
                figure: { top: body.max.y, floor: body.min.y },
              }),
            })

      if (fitted) {
        return fitted
      }
    }
  }

  return { seat: [...stillSeat({ preset: 'front', framing })], target: [...presetTarget({ preset: 'front' })] }
}

/** drei's `<Outlines>` (hover and selection): a mesh drawn with its own outline shader. */
function isSelectionOutline(object: Object3D) {
  const material = (object as Mesh).material as { uniforms?: Record<string, unknown> } | undefined
  return Boolean(object instanceof Mesh && material?.uniforms && 'thickness' in material.uniforms && 'screenspace' in material.uniforms)
}

/**
 * A front still of the garment for the owner's My Studio card, taken
 * without touching the studio (collaborator point 13). The studio's own
 * camera, view state and selection are left as they are: a second camera
 * at the front still's seat draws one frame, it is copied out, and the
 * person's view is drawn straight back, all in one task, so the browser
 * never shows the front frame and nothing the studio is doing (a drag, a
 * glide, a publish) sees a change. Hover and selection outlines are hidden
 * for that one frame. Empty when there is no live studio canvas, `ready`
 * says no, or the garment is still draping.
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
  if (!canvas || !isLiveStudioCanvas({ canvas }) || !ready() || typeof document === 'undefined') {
    return ''
  }

  if ((await waitForDrape({ timeoutMs: 5_000 })) === 'timeout') {
    return ''
  }

  // Loaded here, not on import: this module is also in bundles without a 3D stage.
  const { _roots } = await import('@react-three/fiber')
  const root = _roots.get(canvas)

  if (!root || !isLiveStudioCanvas({ canvas }) || !ready()) {
    return ''
  }

  const { gl, scene, camera: live, invalidate } = root.store.getState()
  const { width, height } = DRAFT_STILL
  const frame = document.createElement('canvas')
  frame.width = width
  frame.height = height
  const context = frame.getContext('2d')

  if (!context) {
    return ''
  }

  const view = frontView({ scene })
  const front = new PerspectiveCamera()
  front.copy(live as PerspectiveCamera, false)
  front.fov = captureFov({ aspect: canvas.width / canvas.height })
  front.aspect = canvas.width / canvas.height
  front.zoom = 1
  front.position.set(...view.seat)
  front.lookAt(...view.target)
  front.updateProjectionMatrix()
  front.updateMatrixWorld()

  const outlines: Object3D[] = []
  scene.traverse((object) => {
    if (object.visible && isSelectionOutline(object)) {
      outlines.push(object)
    }
  })
  let drawn = false

  try {
    for (const outline of outlines) {
      outline.visible = false
    }

    gl.render(scene, front)
    // The canvas centre, cropped to the card's shape, as `frameStill` does.
    const scale = Math.max(width / canvas.width, height / canvas.height)
    const cropWidth = width / scale
    const cropHeight = height / scale
    context.fillStyle = STILL_FRAME.fill
    context.fillRect(0, 0, width, height)
    context.drawImage(canvas, (canvas.width - cropWidth) / 2, (canvas.height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, width, height)
    drawn = true
  } catch {
    // Nothing was read: no still this time.
  } finally {
    for (const outline of outlines) {
      outline.visible = true
    }

    // The person's own view, back before the browser shows anything.
    try {
      gl.render(scene, live)
    } catch {
      // The next frame draws it.
    }

    invalidate()
  }

  if (!drawn || !canvasHasScene({ canvas: frame })) {
    return ''
  }

  // A browser that can't encode WebP (older Safari) answers PNG.
  return frame.toDataURL('image/webp', 0.82)
}
