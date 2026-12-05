import type { PerspectiveCamera, Quaternion, Vector3 } from 'three'

import { waitForDrape } from './pattern-drape-status'
import type {
  AngleCameraPreset,
  CameraPreset,
} from './editor-store'
import { STILL_FRAME } from './studio-camera'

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

function canvasHasScene({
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
}): Promise<string[]> {
  const stills: string[] = []

  setCapturingAngles({ capturingAngles: true })
  // Never photograph a pattern mid-drape (no wait when there is none).
  await waitForDrape()

  try {
    for (const [index, cameraPreset] of presets.entries()) {
      onView?.({ index, total: presets.length })
      setCameraPreset({ cameraPreset })
      await waitFrames({ count: 3 })
      await new Promise<void>((resolve) => {
        setTimeout(resolve, settleMs)
      })
      await waitFrames({ count: 1 })
      const still = await captureFramedStill({ canvas })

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
  size = STILL_FRAME,
}: {
  dataUrl: string
  type?: 'image/jpeg' | 'image/png' | 'image/webp'
  /** The still's pixel size; the canvas is cropped to cover it. */
  size?: { width: number; height: number }
}): Promise<string> {
  if (!dataUrl || typeof document === 'undefined') {
    return dataUrl
  }

  return new Promise((resolve) => {
    const image = new Image()

    image.onload = () => {
      const frame = document.createElement('canvas')
      const { width, height } = size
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
          : type === 'image/webp'
            ? // A browser that can't encode WebP (older Safari) answers PNG.
              frame.toDataURL('image/webp', 0.82)
            : frame.toDataURL('image/jpeg', 0.72),
      )
    }

    image.onerror = () => {
      resolve('')
    }

    image.src = dataUrl
  })
}

/** The My Studio card still (collaborator point 13): small, and the same size as the flat one. */
export const DRAFT_STILL = { width: 240, height: 260 } as const

/** One frame, or a short timer when frames are paused (a hidden tab). */
function settle() {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(done, 60)
    requestAnimationFrame(done)
  })
}

type HeldView = {
  position: Vector3
  quaternion: Quaternion
  fov: number
  zoom: number
  target: Vector3 | null
}

/**
 * A front still of the garment for the owner's My Studio card, taken
 * without the person seeing the camera move. The studio renders on demand,
 * so while the still is taken its renderer draws no frame to the screen
 * and the canvas keeps showing its last one. The usual still state applies
 * (`capturingAngles`: still framing, the side outline and hover outlines
 * off), one front frame is drawn and read, and the camera as it was is
 * drawn over it at once; once the studio is back to its own state, that
 * view is drawn again with its outline. Empty when there is
 * no live studio canvas, a publish is already taking stills, or the
 * garment is still draping.
 */
export async function captureFrontThumbnail({
  canvas,
  getView,
  setCameraPreset,
  setCapturingAngles,
}: {
  canvas: HTMLCanvasElement | null
  getView: () => { cameraPreset: CameraPreset; capturingAngles: boolean }
  setCameraPreset: ({ cameraPreset }: { cameraPreset: CameraPreset }) => void
  setCapturingAngles: ({ capturingAngles }: { capturingAngles: boolean }) => void
}): Promise<string> {
  if (!canvas || !isLiveStudioCanvas({ canvas }) || getView().capturingAngles) {
    return ''
  }

  if ((await waitForDrape({ timeoutMs: 5_000 })) === 'timeout') {
    return ''
  }

  // Loaded here, not on import: this module is also in bundles without a 3D stage.
  const { _roots } = await import('@react-three/fiber')
  const root = _roots.get(canvas)
  // Publishing may have started while the drape settled.
  if (!root || getView().capturingAngles) {
    return ''
  }

  const three = () => root.store.getState()
  const { gl } = three()
  const camera = three().camera as PerspectiveCamera
  const controls = three().controls as { target?: Vector3 } | null
  const held: HeldView = {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    fov: camera.fov,
    zoom: camera.zoom,
    target: controls?.target?.clone() ?? null,
  }
  const restorePreset = getView().cameraPreset
  const draw = gl.render
  let shot = ''

  // Nothing reaches the screen until the view is back. Only the studio's
  // own frame is held: other renders (into textures, a bake of the cloth)
  // go on, or a garment could be left showing what they replace.
  gl.render = (scene, view) => {
    if (gl.getRenderTarget() === null && view === three().camera) {
      return
    }

    draw.call(gl, scene, view)
  }

  // The person's own view, drawn again. In the same task as the front
  // frame is read, so the browser never shows that frame.
  const drawHeldView = () => {
    camera.position.copy(held.position)
    camera.quaternion.copy(held.quaternion)
    camera.fov = held.fov
    camera.zoom = held.zoom
    camera.updateProjectionMatrix()

    if (held.target && controls?.target) {
      controls.target.copy(held.target)
    }

    try {
      draw.call(gl, three().scene, three().camera)
    } catch {
      // The next demand frame draws it.
    }
  }

  try {
    setCapturingAngles({ capturingAngles: true })
    setCameraPreset({ cameraPreset: 'front' })
    await settle()
    await settle()
    draw.call(gl, three().scene, three().camera)
    shot = canvasHasScene({ canvas }) ? canvas.toDataURL('image/png') : ''
  } catch {
    // Nothing was read: no still this time.
  } finally {
    drawHeldView()
    setCameraPreset({ cameraPreset: restorePreset })
    setCapturingAngles({ capturingAngles: false })
    await settle()
    await settle()
    gl.render = draw
    // Now with the side outline back, as the studio had it.
    drawHeldView()
    three().invalidate()
  }

  return shot ? frameStill({ dataUrl: shot, type: 'image/webp', size: DRAFT_STILL }) : ''
}
