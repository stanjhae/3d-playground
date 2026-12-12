import type { Color, DirectionalLight, HemisphereLight, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three'

import { isLiveStudioCanvas, isSelectionOutline } from '../capture-still'
import type { Box } from '../fit-camera'
import { boxCentre } from '../fit-camera'
import { presentedBounds } from '../presented-bounds'
import { STUDIO_CAMERA } from '../studio-camera'
import { SHEET_STYLE, drawBackdrop, drawCaptionBar } from './contact-sheet'
import { type LightRig, type PrintSpot, type RigLight, SHOT_SIZE, type ShootAngle, type ShootBackdrop, rigLightPosition, shotView } from './shoot-presets'

/**
 * Takes the shoot's shots from the studio's own 3D scene, as the published
 * stills do (`renderFromView` in capture-still.ts): nothing is loaded or
 * built twice, and the shot shows exactly what the studio shows. Each shot
 * is one synchronous task: the renderer's drawing buffer is set to the
 * shot's size, the scene is lit with the backdrop's rig and drawn
 * see-through from the shot's camera, the pixels are copied onto the
 * backdrop, and everything is put back and the person's view redrawn
 * before the browser shows a frame. No render target is made, so there is
 * nothing on the GPU to dispose; the drawing buffer is the renderer's own.
 * (A render target would also skip the tone mapping and colour space the
 * stage draws with, so the cloth wouldn't match its swatch.)
 */

/** `AvatarBody.tsx`'s group for what the figure wears. */
const WORN_GARMENT = 'avatar-garment'
// AvatarBody's `FIGURE_SETTLED`, written out: importing it would tie this chunk to the scene's.
const FIGURE_SETTLED = 'figureSettled'

type RootState = {
  gl: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  size: { width: number; height: number }
  invalidate: () => void
}

type StudioLights = {
  hemisphere: HemisphereLight | null
  key: DirectionalLight | null
  fill: DirectionalLight | null
  rim: DirectionalLight | null
}

/**
 * The stage's lights (`StudioLights`): the hemisphere, the key (the one
 * casting shadows), then the fill and the rim in the order they're drawn.
 */
function findLights({ scene }: { scene: Object3D }): StudioLights {
  const found: StudioLights = { hemisphere: null, key: null, fill: null, rim: null }
  const others: DirectionalLight[] = []

  scene.traverse((object) => {
    if ((object as HemisphereLight).isHemisphereLight) {
      found.hemisphere ??= object as HemisphereLight
    } else if ((object as DirectionalLight).isDirectionalLight) {
      const light = object as DirectionalLight

      if (light.castShadow && !found.key) {
        found.key = light
      } else {
        others.push(light)
      }
    }
  })

  found.fill = others[0] ?? null
  found.rim = others[1] ?? null
  return found
}

/** Sets the stage as a shot needs it; the returned function puts every value back. */
function stageForShot({
  gl,
  scene,
  lights,
  rig,
  direction,
  centre,
}: {
  gl: WebGLRenderer
  scene: Scene
  lights: StudioLights
  rig: LightRig
  direction: readonly [number, number, number]
  centre: readonly [number, number, number]
}) {
  const restore: (() => void)[] = []
  const keep = (color: Color) => {
    const hex = color.getHex()
    restore.push(() => color.setHex(hex))
  }

  const background = scene.background
  const environment = scene.environmentIntensity
  const exposure = gl.toneMappingExposure
  const clearAlpha = gl.getClearAlpha()
  restore.push(() => {
    scene.background = background
    scene.environmentIntensity = environment
    gl.toneMappingExposure = exposure
    gl.setClearAlpha(clearAlpha)
  })
  // See-through: the backdrop is drawn under the shot in 2D.
  scene.background = null
  gl.setClearAlpha(0)
  scene.environmentIntensity = rig.environment
  gl.toneMappingExposure = rig.exposure

  if (lights.hemisphere) {
    const light = lights.hemisphere
    const intensity = light.intensity
    keep(light.color)
    keep(light.groundColor)
    restore.push(() => {
      light.intensity = intensity
    })
    light.color.set(rig.hemisphere.sky)
    light.groundColor.set(rig.hemisphere.ground)
    light.intensity = rig.hemisphere.intensity
  }

  const place = (light: DirectionalLight | null, setting: RigLight) => {
    if (!light) {
      return
    }

    const intensity = light.intensity
    const position = light.position.toArray()
    keep(light.color)
    restore.push(() => {
      light.intensity = intensity
      light.position.fromArray(position)
      light.updateMatrixWorld()
    })
    light.color.set(setting.color)
    light.intensity = setting.intensity
    light.position.set(...rigLightPosition({ light: setting, direction, centre }))
    light.updateMatrixWorld()
  }

  place(lights.key, rig.key)
  place(lights.fill, rig.fill)
  place(lights.rim, rig.rim)

  // Hover and selection outlines are the studio's, not the design's.
  scene.traverse((object) => {
    if (object.visible && isSelectionOutline(object)) {
      object.visible = false
      restore.push(() => {
        object.visible = true
      })
    }
  })

  return () => {
    for (const undo of restore.reverse()) {
      undo()
    }
  }
}

export type Shoot = {
  /** One shot, on its backdrop with the caption bar, or null if nothing could be drawn. */
  take: ({ angle, backdrop, picture }: { angle: ShootAngle; backdrop: ShootBackdrop; picture?: HTMLImageElement | null }) => HTMLCanvasElement | null
}

/**
 * Gets ready to shoot the studio's scene: finds its renderer and measures
 * what is on stage once (the figure head to toe, or the garment alone; and
 * the garment itself, for the detail, which frames `print` on its front).
 * Null when there is no live 3D view or nothing on it.
 */
export async function openShoot({ canvas, print = null }: { canvas: HTMLCanvasElement | null; print?: PrintSpot | null }): Promise<Shoot | null> {
  if (!canvas || !isLiveStudioCanvas({ canvas })) {
    return null
  }

  // Loaded here, as capture-still.ts does: fiber is already in the page with the stage.
  const { _roots } = await import('@react-three/fiber')
  const root = _roots.get(canvas)

  if (!root) {
    return null
  }

  const { scene } = root.store.getState() as unknown as RootState
  const subject = presentedBounds({ root: scene, wholeFigure: true })
  const worn = scene.getObjectByName(WORN_GARMENT)
  const garment = (worn ? presentedBounds({ root: worn }) : null) ?? subject

  if (!subject || !garment) {
    return null
  }

  return {
    take: ({ angle, backdrop, picture = null }) =>
      takeShot({ state: root.store.getState() as unknown as RootState, subject, garment, print, angle, backdrop, picture }),
  }
}

function takeShot({
  state,
  subject,
  garment,
  print,
  angle,
  backdrop,
  picture,
}: {
  state: RootState
  subject: Box
  garment: Box
  print: PrintSpot | null
  angle: ShootAngle
  backdrop: ShootBackdrop
  picture: HTMLImageElement | null
}): HTMLCanvasElement | null {
  const { gl, scene, camera: live, size, invalidate } = state
  const { width, height } = SHOT_SIZE
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const context = out.getContext('2d')

  if (!context) {
    return null
  }

  const view = shotView({ angle, subject, garment, print, aspect: width / height })
  // A copy of the studio's camera: importing three here would load all of it.
  const camera = live.clone()
  camera.fov = STUDIO_CAMERA.fov
  camera.aspect = width / height
  camera.zoom = 1
  camera.position.set(...view.position)
  camera.lookAt(...view.target)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()

  const pixelRatio = gl.getPixelRatio()
  const putBack = stageForShot({
    gl,
    scene,
    lights: findLights({ scene }),
    rig: backdrop.rig,
    direction: angle.direction,
    centre: boxCentre({ box: subject }),
  })
  let drawn = false

  try {
    // Only the drawing buffer changes, for this task: the canvas keeps its size on the page.
    gl.setDrawingBufferSize(width, height, 1)
    gl.render(scene, camera)
    drawBackdrop({ context, backdrop, width, height, picture })
    context.drawImage(gl.domElement, 0, 0, width, height)
    drawn = true
  } catch {
    // Nothing was read: no shot this time.
  } finally {
    putBack()
    gl.setDrawingBufferSize(size.width, size.height, pixelRatio)

    // The person's own view, back before the browser shows anything.
    try {
      gl.render(scene, live)
    } catch {
      // The next frame draws it.
    }

    invalidate()
  }

  if (!drawn) {
    out.width = 0
    return null
  }

  drawCaptionBar({ context, box: { x: 0, y: height - SHEET_STYLE.caption, width, height: SHEET_STYLE.caption }, note: angle.label })
  return out
}

/**
 * Resolves once the stage shows the figure wearing the design, and that
 * figure is the dressed one rather than the stand-in drawn while it loads
 * (`FIGURE_SETTLED` in AvatarBody.tsx, on a cold cache): true, or false
 * after `timeoutMs`, when the shoot goes ahead with whatever is there.
 * Polled, not subscribed: the scene has nothing to subscribe to.
 */
export async function waitForFigure({ canvas, timeoutMs = 10_000 }: { canvas: HTMLCanvasElement | null; timeoutMs?: number }) {
  if (!canvas) {
    return false
  }

  const { _roots } = await import('@react-three/fiber')
  const started = performance.now()

  while (performance.now() - started < timeoutMs) {
    const scene = _roots.get(canvas)?.store.getState().scene as Scene | undefined

    if (scene?.getObjectByName(WORN_GARMENT)?.userData[FIGURE_SETTLED] === true) {
      return true
    }

    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  return false
}
