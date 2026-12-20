import { requireDrape } from './pattern-drape-status'
import type {
  AngleCameraPreset,
  CameraPreset,
} from './editor-store'
import type { Object3D, PerspectiveCamera } from 'three'

import { cropFov, isPresentationPreset, presentationView, type PresentationPreset } from './fit-camera'
import { presentedBounds } from './presented-bounds'
import { STILL_FRAME, STUDIO_CAMERA } from './studio-camera'

export type StudioCanvasProbe = {
  width: number
  height: number
  offsetWidth: number
  offsetHeight: number
  isConnected: boolean
  hidden?: boolean
  className?: string
  parentElement: StudioCanvasProbe | null
  ownerDocument?: {
    defaultView?: {
      getComputedStyle: (element: StudioCanvasProbe) => {
        display: string
        visibility: string
      }
    } | null
  } | null
}

export function shouldEnterLook({
  thumbnailDataUrl,
}: {
  thumbnailDataUrl: string
}) {
  return thumbnailDataUrl.length > 0
}

export function lumaSpread({
  pixels,
}: {
  pixels: ArrayLike<number>
}) {
  let min = 255
  let max = 0

  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const luma =
      (pixels[index] ?? 0) * 0.3 +
      (pixels[index + 1] ?? 0) * 0.59 +
      (pixels[index + 2] ?? 0) * 0.11
    min = Math.min(min, luma)
    max = Math.max(max, luma)
  }

  return max - min
}

export function canvasHasSceneFromPixels({
  pixels,
}: {
  pixels: ArrayLike<number>
}) {
  return lumaSpread({ pixels }) > 8
}

export function isLiveStudioCanvas({
  canvas,
}: {
  canvas: StudioCanvasProbe | HTMLCanvasElement | null
}) {
  if (!canvas) {
    return false
  }

  if (canvas.width < 2 || canvas.height < 2) {
    return false
  }

  if (canvas.offsetWidth < 2 || canvas.offsetHeight < 2) {
    return false
  }

  if (!canvas.isConnected) {
    return false
  }

  let node: StudioCanvasProbe | HTMLElement | null = canvas

  while (node) {
    if ('hidden' in node && node.hidden) {
      return false
    }

    if (
      typeof node.className === 'string' &&
      node.className.split(/\s+/).includes('hidden')
    ) {
      return false
    }

    const view = node.ownerDocument?.defaultView

    if (
      view &&
      typeof Element !== 'undefined' &&
      node instanceof Element
    ) {
      const style = (
        view as Window
      ).getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false
      }
    }

    node = node.parentElement as StudioCanvasProbe | HTMLElement | null
  }

  return true
}

export function canvasHasScene({
  canvas,
}: {
  canvas: HTMLCanvasElement
}) {
  if (typeof document === 'undefined') {
    return false
  }

  try {
    const probe = document.createElement('canvas')
    probe.width = 48
    probe.height = 48
    const context = probe.getContext('2d')

    if (!context) {
      return false
    }

    context.drawImage(canvas, 0, 0, 48, 48)
    return canvasHasSceneFromPixels({
      pixels: context.getImageData(0, 0, 48, 48).data,
    })
  } catch {
    return false
  }
}

export async function captureFramedStill({
  canvas,
  type = 'image/jpeg',
}: {
  canvas: HTMLCanvasElement | null
  type?: 'image/jpeg' | 'image/png'
}): Promise<string> {
  if (!canvas || !isLiveStudioCanvas({ canvas })) {
    return ''
  }

  if (!canvasHasScene({ canvas })) {
    return ''
  }

  try {
    const source =
      type === 'image/png'
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.82)
    return await frameStill({ dataUrl: source, type })
  } catch {
    return ''
  }
}

/**
 * Renders the studio's scene from `view` into a `width`×`height` picture,
 * without moving the studio's own camera: a second camera draws one frame,
 * its middle is copied out (cover crop, as `frameStill` crops), and the
 * person's view is drawn straight back, all in one task, so the browser
 * never shows the other frame. `view` is given the scene to measure, and
 * returns where to look from (null: no picture). Hover and selection
 * outlines are hidden for that frame. Empty on any failure.
 */
export async function renderFromView({
  canvas,
  width,
  height,
  view,
  type = 'image/jpeg',
  quality = 0.72,
  sharpen = false,
}: {
  canvas: HTMLCanvasElement | null
  width: number
  height: number
  view: ({ scene }: { scene: Object3D }) => { position: readonly [number, number, number]; target: readonly [number, number, number] } | null
  type?: 'image/jpeg' | 'image/png' | 'image/webp'
  quality?: number
  /**
   * When the canvas's middle holds fewer pixels than `width`×`height`, draw
   * this one frame at a higher pixel ratio (`sharpenBoost`) rather than
   * stretch it, so a large picture (the spec sheet's views) is sharp.
   */
  sharpen?: boolean
}): Promise<string> {
  if (!canvas || !isLiveStudioCanvas({ canvas }) || typeof document === 'undefined') {
    return ''
  }

  // Loaded here, not on import: this module is also in bundles without a 3D stage.
  const { _roots } = await import('@react-three/fiber')
  const root = _roots.get(canvas)

  if (!root) {
    return ''
  }

  const { gl, scene, camera: live, invalidate } = root.store.getState()
  const seat = view({ scene })

  if (!seat) {
    return ''
  }

  const frame = document.createElement('canvas')
  frame.width = width
  frame.height = height
  const context = frame.getContext('2d')

  if (!context) {
    return ''
  }

  const canvasAspect = canvas.width / canvas.height
  const pixelRatio = gl.getPixelRatio()
  const boost = sharpen ? sharpenBoost({ canvas, width, height }) : 1
  // A copy of the studio's camera, not `new PerspectiveCamera()`: importing
  // three here would load all of it, not just the classes the app renders.
  const camera = (live as PerspectiveCamera).clone()
  // The picture is the canvas's middle: its vertical fov is the studio's.
  camera.fov = cropFov({ canvasAspect, frameAspect: width / height, fov: STUDIO_CAMERA.fov })
  camera.aspect = canvasAspect
  camera.zoom = 1
  camera.position.set(...seat.position)
  camera.lookAt(...seat.target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()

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

    if (boost > 1) {
      // The drawing buffer only; the page's layout keeps its size.
      gl.setPixelRatio(pixelRatio * boost)
    }

    gl.render(scene, camera)
    const scale = Math.max(width / canvas.width, height / canvas.height)
    const cropWidth = width / scale
    const cropHeight = height / scale
    context.fillStyle = STILL_FRAME.fill
    context.fillRect(0, 0, width, height)
    context.drawImage(canvas, (canvas.width - cropWidth) / 2, (canvas.height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, width, height)
    drawn = true
  } catch {
    // Nothing was read: no picture this time.
  } finally {
    for (const outline of outlines) {
      outline.visible = true
    }

    if (boost > 1) {
      gl.setPixelRatio(pixelRatio)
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

  return type === 'image/png' ? frame.toDataURL('image/png') : frame.toDataURL(type, quality)
}

/** Most a sharpened frame multiplies the pixel ratio by, and the longest side its drawing buffer may reach. */
const SHARPEN_MAX = { boost: 3, side: 4096 }

/**
 * How much to raise the canvas's pixel ratio for one frame so its middle
 * holds a `width`×`height` picture: 1 when it already does, never past
 * `SHARPEN_MAX`.
 */
export function sharpenBoost({ canvas, width, height }: { canvas: { width: number; height: number }; width: number; height: number }) {
  const need = Math.max(width / canvas.width, height / canvas.height)
  const room = SHARPEN_MAX.side / Math.max(canvas.width, canvas.height)
  return Math.max(1, Math.min(need, SHARPEN_MAX.boost, room))
}

/** drei's `<Outlines>` (hover and selection): a mesh drawn with its own outline shader. */
export function isSelectionOutline(object: Object3D) {
  const material = (object as { isMesh?: boolean; material?: { uniforms?: Record<string, unknown> } }).material
  return Boolean((object as { isMesh?: boolean }).isMesh && material?.uniforms && 'thickness' in material.uniforms && 'screenspace' in material.uniforms)
}

/**
 * A published still (4:5, `STILL_FRAME`) of a whole-garment view, framed as
 * the share stage frames it (`presentedBounds`, `presentationView`): the
 * garment, or the figure wearing it, fills about four fifths of the height,
 * centred, never cut off. Empty when there is nothing to measure; the caller
 * falls back to the studio's own seat (`captureFramedStill`).
 */
export async function captureFittedStill({
  canvas,
  preset,
  frame = STILL_FRAME,
}: {
  canvas: HTMLCanvasElement | null
  preset: PresentationPreset
  /** A larger picture of the same 4:5 (the spec sheet's), drawn sharp (`sharpen`) at a higher quality. */
  frame?: { width: number; height: number }
}): Promise<string> {
  const { width, height } = frame
  const large = frame !== STILL_FRAME

  return renderFromView({
    canvas,
    width,
    height,
    ...(large ? { sharpen: true, quality: 0.86 } : {}),
    view: ({ scene }) => {
      const box = presentedBounds({ root: scene })
      return box ? presentationView({ box, preset, aspect: width / height }) : null
    },
  })
}

function waitFrames({ count }: { count: number }) {
  return new Promise<void>((resolve) => {
    let remaining = count

    function tick() {
      remaining -= 1

      if (remaining <= 0) {
        resolve()
        return
      }

      requestAnimationFrame(tick)
    }

    requestAnimationFrame(tick)
  })
}

/** The views a cloud publication captures, in upload order (#179). */
export const PUBLISHED_STILL_PRESETS: AngleCameraPreset[] = [
  'front',
  'threeQuarter',
  'back',
  // Wearer's right, then wearer's left.
  'left',
  'right',
]

/** The local look keeps its three angle previews. */
export const LOOK_STILL_PRESETS: AngleCameraPreset[] = ['front', 'threeQuarter', 'back']

export async function captureAngleStills({
  canvas,
  setCameraPreset,
  setCapturingAngles,
  restorePreset,
  presets = LOOK_STILL_PRESETS,
  settleMs = 220,
  onView,
  frame,
}: {
  canvas: HTMLCanvasElement | null
  setCameraPreset: ({
    cameraPreset,
  }: {
    cameraPreset: CameraPreset
  }) => void
  setCapturingAngles: ({
    capturingAngles,
  }: {
    capturingAngles: boolean
  }) => void
  restorePreset: CameraPreset
  presets?: AngleCameraPreset[]
  settleMs?: number
  /** Called before each view is framed, for a progress line ("view 2 of 5"). */
  onView?: ({ index, total }: { index: number; total: number }) => void
  /** Front, 3/4 and Back larger than the published stills (`captureFittedStill`). */
  frame?: { width: number; height: number }
}): Promise<string[]> {
  const stills: string[] = []

  // Never photograph a pattern mid-drape (no wait when there is none): better no picture than half a garment.
  await requireDrape()
  setCapturingAngles({ capturingAngles: true })

  try {
    for (const [index, cameraPreset] of presets.entries()) {
      onView?.({ index, total: presets.length })
      setCameraPreset({ cameraPreset })
      await waitFrames({ count: 3 })
      await new Promise<void>((resolve) => {
        setTimeout(resolve, settleMs)
      })
      await waitFrames({ count: 1 })
      // Front, 3/4 and Back frame the garment as measured, like the share
      // stage; the sleeve views frame their sleeve from the studio's seat.
      const still =
        (isPresentationPreset(cameraPreset) ? await captureFittedStill({ canvas, preset: cameraPreset, ...(frame ? { frame } : {}) }) : '') ||
        (await captureFramedStill({ canvas }))

      if (still) {
        stills.push(still)
      }
    }
  } finally {
    setCameraPreset({ cameraPreset: restorePreset })
    setCapturingAngles({ capturingAngles: false })
    await waitFrames({ count: 1 })
  }

  return stills
}

export async function frameStill({
  dataUrl,
  type = 'image/jpeg',
}: {
  dataUrl: string
  type?: 'image/jpeg' | 'image/png'
}): Promise<string> {
  if (!dataUrl || typeof document === 'undefined') {
    return dataUrl
  }

  return new Promise((resolve) => {
    const image = new Image()

    image.onload = () => {
      const frame = document.createElement('canvas')
      const { width, height } = STILL_FRAME
      frame.width = width
      frame.height = height

      const context = frame.getContext('2d')

      if (!context) {
        resolve('')
        return
      }

      context.fillStyle = STILL_FRAME.fill
      context.fillRect(0, 0, width, height)

      const sourceRatio = image.width / Math.max(1, image.height)
      const targetRatio = width / height
      let drawWidth: number
      let drawHeight: number
      let drawX = 0
      let drawY = 0

      if (sourceRatio > targetRatio) {
        drawHeight = height
        drawWidth = height * sourceRatio
        drawX = (width - drawWidth) / 2
      } else {
        drawWidth = width
        drawHeight = width / sourceRatio
        drawY = (height - drawHeight) / 2
      }

      context.drawImage(image, drawX, drawY, drawWidth, drawHeight)
      resolve(
        type === 'image/png'
          ? frame.toDataURL('image/png')
          : frame.toDataURL('image/jpeg', 0.72),
      )
    }

    image.onerror = () => {
      resolve('')
    }

    image.src = dataUrl
  })
}
