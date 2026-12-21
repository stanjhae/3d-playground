import { ContactShadows, OrbitControls } from '@react-three/drei'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  NeutralToneMapping,
  CanvasTexture,
  type DirectionalLight,
  PCFShadowMap,
  PMREMGenerator,
  SRGBColorSpace,
  TOUCH,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

import { groundCrop, stageBackground, type BackgroundId } from '../../lib/backgrounds'
import type { ModelFrame } from '../../lib/design-document'
import { onClothHold } from '../../lib/cloth-pointer'
import { noteNearestDrawView, useEditorStore } from '../../lib/editor-store'
import { figureStillSeat } from '../../lib/fit-camera'
import {
  LANDING_CAMERA_POSITIONS,
  LANDING_VIEW_PANEL,
  studioEnvAppearance,
  type LandingCameraView,
  type StudioEnvMode,
} from '../../lib/landing-demo'
import { prefersReducedMotion } from '../../lib/prefers-reduced-motion'
import { presentedBounds } from '../../lib/presented-bounds'
import { isTryOn } from '../../lib/try-on'
import { AVATAR_GARMENT } from './AvatarBody'
import { useStageFit } from './stage-fit'
import {
  CAMERA_PRESET_POSITIONS,
  captureFov,
  COMPACT_STAGE_WIDTH,
  compactLiveSeat,
  HAND_TURN_PX,
  liveSeat,
  modelSeat,
  nearestPreset,
  presetTarget,
  stillSeat,
  STUDIO_CAMERA,
  type CameraPresetName,
  type StageFraming,
} from '../../lib/studio-camera'
import { useLgUp, useStudioWideMark } from '../../lib/viewport'

export { CAMERA_PRESET_POSITIONS, STUDIO_CAMERA }

export const INTRO_DURATION = 1.2
const INTRO_FROM = [3.05, 1.82, 4.25] as const

/**
 * The canvases render on demand (`frameloop="demand"`): an idle studio
 * draws nothing, so two open tabs on software WebGL no longer starve the
 * page (IndexedDB reads stalled for seconds in CI). Anything that changes
 * the picture asks for a frame; animations ask for the next one until they
 * settle. The first frame after an idle gap reports the whole gap as its
 * delta, so that one frame steps by this much instead. Frames that follow
 * an animating frame keep their real delta, so slow machines still finish
 * on time.
 */
export const IDLE_FRAME_STEP = 1 / 60

/** Every editor change (document, paint, camera preset, capture) redraws. */
function RenderOnEditorChange() {
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => useEditorStore.subscribe(() => invalidate()), [invalidate])

  return null
}

/**
 * The seamless backdrop: a screen-fixed gradient, so no floor edge or horizon
 * shows from any angle. An sRGB background skips tone mapping, so these are
 * the exact colours on screen and in a still. A background with a picture
 * (Forest, Beach) shows the gradient until the picture loads, then the
 * picture cropped to fill the stage, as CSS `cover` would. A picture with
 * ground in it (`StageBackground.ground`) is slid so that ground meets the
 * floor wherever the camera puts it (client review, 21 Dec), so the garment
 * stands on the sand instead of at the waterline.
 */
function StudioBackdrop({
  top,
  bottom,
  image,
  ground,
  floorY = 0,
}: {
  top: string
  bottom: string
  image?: string
  ground?: number
  /** The floor's height in the scene (`FLOOR_HEIGHT`): where the ground row goes. */
  floorY?: number
}) {
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  // The picture's ground row as drawn into the stage-shaped canvas (0 top): `cover` can crop its top and bottom.
  const groundRow = useRef<number | null>(null)
  const backdrop = useRef<CanvasTexture | null>(null)
  const floorPoint = useMemo(() => new Vector3(), [])
  const invalidate = useThree((state) => state.invalidate)
  const width = useThree((state) => state.size.width)
  const height = useThree((state) => state.size.height)
  const [picture, setPicture] = useState<HTMLImageElement | null>(null)
  // The picture's crop follows the stage's shape; a gradient doesn't need to.
  const cropAspect = picture && width > 0 && height > 0 ? width / height : 1

  useEffect(() => {
    setPicture(null)

    if (!image) {
      return
    }

    let live = true
    const element = new Image()
    element.decoding = 'async'
    element.src = image
    element
      .decode()
      .then(() => {
        if (live) {
          setPicture(element)
        }
      })
      // No picture: the gradient stays, in the picture's own colours.
      .catch(() => {})

    return () => {
      live = false
    }
  }, [image])

  useLayoutEffect(() => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')

    if (picture) {
      // The stage's shape, the picture cropped to fill it.
      canvas.height = 512
      canvas.width = Math.max(2, Math.min(2048, Math.round(512 * cropAspect)))
      const scale = Math.max(canvas.width / picture.naturalWidth, canvas.height / picture.naturalHeight)
      const drawnWidth = picture.naturalWidth * scale
      const drawnHeight = picture.naturalHeight * scale
      context?.drawImage(picture, (canvas.width - drawnWidth) / 2, (canvas.height - drawnHeight) / 2, drawnWidth, drawnHeight)
      groundRow.current = ground === undefined ? null : ((canvas.height - drawnHeight) / 2 + ground * drawnHeight) / canvas.height
    } else {
      groundRow.current = null
      canvas.width = 2
      canvas.height = 256

      if (context) {
        const gradient = context.createLinearGradient(0, 0, 0, canvas.height)
        gradient.addColorStop(0, top)
        gradient.addColorStop(1, bottom)
        context.fillStyle = gradient
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
    }

    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    scene.background = texture
    backdrop.current = texture
    invalidate()

    return () => {
      scene.background = null
      backdrop.current = null
      texture.dispose()
    }
  }, [bottom, cropAspect, ground, invalidate, scene, top, picture])

  // Before each frame: where the floor is on screen, and the picture slid to meet it. Only on
  // frames drawn anyway (the camera moved, the stage resized), so an idle stage still draws none.
  useFrame(() => {
    const texture = backdrop.current
    const row = groundRow.current

    if (!texture || row === null) {
      return
    }

    floorPoint.set(0, floorY, 0).project(camera)
    const crop = groundCrop({ ground: row, floorAt: (1 - floorPoint.y) / 2 })
    texture.repeat.set(crop.repeat, crop.repeat)
    texture.offset.set(crop.offsetX, crop.offsetY)
  })

  return null
}

export function StudioRenderer({
  exposure = 1.12,
}: {
  exposure?: number
}) {
  const gl = useThree((state) => state.gl)

  useLayoutEffect(() => {
    gl.outputColorSpace = SRGBColorSpace
    // Khronos PBR Neutral keeps a lit cloth close to its swatch: ACES Filmic
    // washed the darker colours out (Oxblood #6b1d2a drew about #97303f) so
    // the studio's swatches and the garment disagreed (UX review 26 Nov, item 8).
    gl.toneMapping = NeutralToneMapping
    gl.toneMappingExposure = exposure
    gl.shadowMap.enabled = true
    // PCFSoftShadowMap is deprecated in three@0.185 (falls back with a warning).
    gl.shadowMap.type = PCFShadowMap
  }, [exposure, gl])

  return null
}

export function StudioEnvironment({
  intensity = 0.72,
}: {
  intensity?: number
}) {
  const scene = useThree((state) => state.scene)
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)

  // The room is lit once per renderer; the studio/outdoor switch only
  // changes how strongly it shows.
  useLayoutEffect(() => {
    const generator = new PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const env = generator.fromScene(room, 0.04).texture
    room.dispose()
    generator.dispose()
    scene.environment = env

    return () => {
      scene.environment = null
      env.dispose()
    }
  }, [gl, scene])

  useLayoutEffect(() => {
    scene.environmentIntensity = intensity
    invalidate()
  }, [intensity, invalidate, scene])

  return null
}

/**
 * Where the key light's shadow map is spent: a box around what the stage
 * shows (centre height and half its size, metres). The default ±5 m box
 * gave a garment about a twentieth of the map; this gives it most of it.
 */
const SHADOW_BOX: Record<StageFraming, { centreY: number; half: number }> = {
  garment: { centreY: 0.75, half: 0.75 },
  figure: { centreY: 0.95, half: 1.15 },
}

/** The key light's direction (from its target), studio and outdoor. */
const KEY_DIRECTION = { studio: [2.2, 3.4, 1.6], outdoor: [3.2, 4.2, 1.2] } as const

function KeyLight({
  outdoor,
  intensity,
  framing,
}: {
  outdoor: boolean
  intensity: number
  framing: StageFraming
}) {
  const light = useRef<DirectionalLight>(null)
  const invalidate = useThree((state) => state.invalidate)
  const { centreY, half } = SHADOW_BOX[framing]
  const [dx, dy, dz] = KEY_DIRECTION[outdoor ? 'outdoor' : 'studio']

  // Aimed at the middle of what's shown, from the same direction as before.
  useLayoutEffect(() => {
    const current = light.current

    if (!current) {
      return
    }

    current.target.position.set(0, centreY, 0)
    current.target.updateMatrixWorld()
    const camera = current.shadow.camera
    camera.left = -half
    camera.right = half
    camera.top = half
    camera.bottom = -half
    camera.near = 0.5
    camera.far = Math.hypot(dx, dy, dz) + half * 2 + 1
    camera.updateProjectionMatrix()
    current.shadow.needsUpdate = true
    invalidate()
  }, [centreY, dx, dy, dz, half, invalidate])

  return (
    <directionalLight
      ref={light}
      castShadow
      color={outdoor ? '#fff8e8' : '#fffaf2'}
      intensity={intensity}
      position={[dx, dy + centreY, dz]}
      shadow-mapSize-width={2048}
      shadow-mapSize-height={2048}
      // Double-sided cloth shadows itself; these keep it from speckling.
      shadow-bias={-0.0004}
      shadow-normalBias={0.008}
    />
  )
}

export function StudioLights({
  keyIntensity = 1.85,
  envMode = 'studio',
  framing = 'garment',
}: {
  keyIntensity?: number
  envMode?: StudioEnvMode
  framing?: StageFraming
}) {
  const outdoor = envMode === 'outdoor'

  return (
    <>
      <hemisphereLight
        args={[
          outdoor ? '#d7e8f5' : '#f4ead4',
          outdoor ? '#6a8a4a' : '#cfccc6',
          outdoor ? 0.55 : 0.32,
        ]}
      />
      <KeyLight outdoor={outdoor} intensity={keyIntensity} framing={framing} />
      <directionalLight
        color={outdoor ? '#8ec5e8' : '#e4e8ee'}
        intensity={outdoor ? 0.62 : 1.1}
        position={[-2.4, 1.2, -1.2]}
      />
      <directionalLight
        color={outdoor ? '#ffe0a8' : '#f2ede4'}
        intensity={outdoor ? 0.55 : 1.2}
        position={[0.2, 1.8, -2.4]}
      />
    </>
  )
}

/** Just under the tee's hem, so its shadow sits in frame; a figure stands on 0. */
const FLOOR_HEIGHT: Record<StageFraming, number> = { garment: 0.3, figure: 0 }

/**
 * A soft pool of shade under the tee. `ContactShadows` can't draw this one: it
 * looks up from the floor, and from there an open tube is nearly all back faces,
 * which its depth pass skips.
 */
function HemShadow({ height }: { height: number }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')

    if (context) {
      const shade = context.createRadialGradient(64, 64, 0, 64, 64, 64)
      shade.addColorStop(0, 'rgba(44, 42, 40, 0.3)')
      shade.addColorStop(0.55, 'rgba(44, 42, 40, 0.14)')
      shade.addColorStop(1, 'rgba(44, 42, 40, 0)')
      context.fillStyle = shade
      context.fillRect(0, 0, canvas.width, canvas.height)
    }

    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    return map
  }, [])

  useEffect(() => () => texture.dispose(), [texture])

  return (
    <mesh position={[0, height + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <planeGeometry args={[1.1, 0.5]} />
      <meshBasicMaterial depthWrite={false} map={texture} toneMapped={false} transparent />
    </mesh>
  )
}

export function StudioFloor({
  picking = true,
  framing = 'garment',
  outdoor = false,
}: {
  picking?: boolean
  framing?: StageFraming
  /** On sand or moss (`StageBackground.light`): a pool of shade under the feet too, so they are seen to touch it. */
  outdoor?: boolean
}) {
  const height = FLOOR_HEIGHT[framing]

  return (
    <>
      {/* Unseen: the backdrop is the floor. It only catches clicks off the garment. */}
      <mesh
        position={[0, height, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        // Not the garment: a graphic dropped here must not land on a panel.
        userData={{ stageCatcher: true }}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation()

          if (!picking || useEditorStore.getState().mode !== 'design') {
            return
          }

          useEditorStore.getState().selectMesh({ selectedMeshName: 'body' })
        }}
      >
        <circleGeometry args={[10, 64]} />
        <meshBasicMaterial depthWrite={false} opacity={0} transparent />
      </mesh>
      {framing === 'garment' ? (
        <HemShadow height={height} />
      ) : (
        <>
          <ContactShadows blur={2.8} far={4} opacity={0.36} position={[0, height + 0.01, 0]} scale={10} />
          {/* On sand or moss the contact shade is lost in the picture: a pool of shade under the feet, so they touch the ground. */}
          {outdoor ? <HemShadow height={height} /> : null}
        </>
      )}
    </>
  )
}

/**
 * Where a still of the figure wearing the garment is taken, measured from
 * the scene (`AvatarBody`): the garment's every vertex as worn, and the
 * figure's head and floor. Null without a figure wearing something.
 */
function figureStillFrom({ scene, preset }: { scene: Object3D; preset: CameraPresetName }) {
  const figure = scene.getObjectByName('avatar-root')
  const garment = scene.getObjectByName(AVATAR_GARMENT)

  if (!figure?.visible || !garment?.visible) {
    return null
  }

  // The figure head to about the knees, round what it wears (`figureStillBounds`).
  const bounds = presentedBounds({ root: scene })
  return bounds ? figureStillSeat({ preset, bounds }) : null
}

export function StudioCamera({
  intro = false,
  framing = 'garment',
  modelFrame,
  held = false,
  fit = false,
}: {
  intro?: boolean
  framing?: StageFraming
  /** A real model's bounds; the camera fits it instead of the preset seat. */
  modelFrame?: ModelFrame
  /** Another seat owns the camera (a landing view button): don't pull it back. */
  held?: boolean
  /** The studio: frame what the stage shows as measured, clear of its chrome (`useStageFit`). */
  fit?: boolean
}) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const scene = useThree((state) => state.scene)
  const aspect = useThree((state) => state.size.width / state.size.height)
  const stageWidth = useThree((state) => state.size.width)
  const lgUp = useLgUp()
  const studioWide = useStudioWideMark()
  const invalidate = useThree((state) => state.invalidate)
  const cameraPreset = useEditorStore((state) => state.cameraPreset)
  const capturingAngles = useEditorStore((state) => state.capturingAngles)
  const reducedMotion = prefersReducedMotion()
  const elapsed = useRef(reducedMotion || !intro ? INTRO_DURATION : 0)
  // Whether the last frame asked for another one (see IDLE_FRAME_STEP).
  const moving = useRef(false)
  const freeOrbit = (cameraPreset === 'orbit' || held) && !capturingAngles
  const seatPreset = cameraPreset === 'orbit' ? 'threeQuarter' : cameraPreset
  // What the stage shows: a new garment, or the figure put on or off, is framed afresh.
  const shown = useEditorStore((state) => `${state.garmentId}:${isTryOn(state) ? state.avatarId : ''}`)
  // A phone's live stage (see `presetSeat`): framed closer, by the garment's outline.
  const phoneStage = stageWidth < COMPACT_STAGE_WIDTH && !lgUp && !studioWide
  const stageFit = useStageFit({ active: fit && !capturingAngles && !held, preset: seatPreset, free: freeOrbit, reframe: shown, phone: phoneStage })

  // A real model (template-built garment) is fitted by its own size and
  // sleeves. Only the stage showing the design passes one: other stages
  // (a look page, the landing) frame their own garment by its preset.
  const fitted = useMemo(
    () => (modelFrame ? modelSeat({ preset: seatPreset, frame: modelFrame, live: !capturingAngles }) : null),
    [capturingAngles, modelFrame, seatPreset],
  )
  // The sleeve views aim at their sleeve; every other preset at the garment.
  const presetAim = stageFit ? stageFit.seat.target : fitted ? fitted.target : presetTarget({ preset: seatPreset })
  const baseSeat = stageFit
    ? stageFit.seat.position
    : fitted
      ? fitted.seat
      : capturingAngles
        ? stillSeat({ preset: seatPreset, framing })
        : liveSeat({ preset: seatPreset, framing })
  // A still of the figure frames it head to about the knees, round what it
  // wears, measured as it stands (`figureStillSeat`); the preset seat is the
  // fallback until there is a figure wearing something.
  const figureStill = capturingAngles && framing === 'figure' && !fitted
  const stillOfFigure = useCallback(
    () => (figureStill ? figureStillFrom({ scene, preset: seatPreset }) : null),
    [figureStill, scene, seatPreset],
  )
  // A phone's live stage comes closer; stills keep their own framing. A
  // garment fitted by its own size (`modelSeat`) is already framed for its
  // width, and closer still would cut a wide one (the hoodie) off at the
  // sides; a narrow 3D column beside the flat sides on a desktop isn't a
  // phone either, nor is the studio's wide layout from 768 px (`STUDIO_WIDE_ATTRIBUTE`,
  // 11 Dec layout), whose garment column sits beside the rail and panel.
  // Both from state, not read from the page in render: the studio marks
  // itself wide in an effect, after this has rendered (review of #556).
  const presetSeat = useMemo(
    () =>
      capturingAngles || stageFit || fitted || !phoneStage
        ? baseSeat
        : compactLiveSeat({ seat: baseSeat, aim: presetAim, preset: seatPreset, stageWidth }),
    // The seat and aim are new arrays each render; their values are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [capturingAngles, stageFit, fitted, phoneStage, seatPreset, stageWidth, ...baseSeat, ...presetAim],
  )

  const controls = useThree((state) => state.controls) as
    | { target: Vector3; enabled: boolean }
    | null
    | undefined
  const element = useThree((state) => state.gl.domElement)
  // Where a free camera turns about: the garment's middle (the 3/4 view's
  // aim), not a sleeve the last view looked at.
  const centreAim = useMemo(
    () =>
      stageFit
        ? stageFit.centre.target
        : modelFrame
          ? modelSeat({ preset: 'threeQuarter', frame: modelFrame, live: true }).target
          : presetTarget({ preset: 'threeQuarter' }),
    [modelFrame, stageFit],
  )

  // While a view holds the camera, the orbit turns about that view's aim, so
  // a hand turn starts from what's on screen instead of jumping to the centre.
  useLayoutEffect(() => {
    if (freeOrbit || !controls) {
      return
    }

    controls.target.set(presetAim[0], presetAim[1], presetAim[2])
  }, [controls, freeOrbit, presetAim])

  // A held view (Back, a sleeve) glides the camera to its seat every frame.
  // Any turn or zoom by hand on the canvas lets go of it, so the camera stays
  // where the hand left it (founder review 2, point 2). Only a press that
  // moves counts: a tap during the glide doesn't stop it halfway. Ink and
  // dragged graphics switch the orbit off, so they never let go.
  useEffect(() => {
    if (held) {
      return
    }

    let press: { x: number; y: number } | null = null
    const orbitOn = () => controls?.enabled !== false
    const release = () => {
      useEditorStore.getState().releaseHeldView()
    }
    const onDown = (event: PointerEvent) => {
      // With Draw on, one finger draws and never turns (two fingers do, in
      // `ClothTwoFinger`), so it never lets go of the view (client clip 2).
      // Only on the Draw step itself, brush in hand: the remembered tool on
      // another step, or Rotate view, leaves one finger to turn (19 Dec).
      const state = useEditorStore.getState()
      const drawing = state.mode === 'design' && state.createStep === 'design' && state.designTool === 'draw' && !state.rotateView
      press = event.pointerType === 'touch' && drawing ? null : { x: event.clientX, y: event.clientY }
    }
    const onMove = (event: PointerEvent) => {
      if (press && orbitOn() && Math.hypot(event.clientX - press.x, event.clientY - press.y) > HAND_TURN_PX) {
        press = null
        release()
      }
    }
    const onUp = () => {
      press = null
    }
    const onWheel = () => {
      if (orbitOn()) {
        release()
      }
    }

    element.addEventListener('pointerdown', onDown)
    element.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('wheel', onWheel)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [controls, element, held])

  useLayoutEffect(() => {
    camera.near = STUDIO_CAMERA.near
    camera.far = STUDIO_CAMERA.far
    // Stills crop the canvas to 4:5, and a narrow live canvas is no wider than
    // that; keep the garment inside it (#167).
    camera.fov = captureFov({ aspect })
    camera.updateProjectionMatrix()
    invalidate()

    if (freeOrbit) {
      return
    }

    const still = stillOfFigure()
    const seat = still
      ? still.seat
      : capturingAngles
        ? presetSeat
        : intro && !reducedMotion && elapsed.current < INTRO_DURATION
          ? INTRO_FROM
          : presetSeat
    camera.position.set(seat[0], seat[1], seat[2])
    camera.lookAt(...(still?.target ?? presetAim))
  }, [
    aspect,
    camera,
    cameraPreset,
    capturingAngles,
    freeOrbit,
    intro,
    invalidate,
    presetAim,
    presetSeat,
    reducedMotion,
    stillOfFigure,
  ])

  useFrame((_, frameDelta) => {
    const delta = moving.current ? frameDelta : Math.min(frameDelta, IDLE_FRAME_STEP)
    moving.current = false

    if (freeOrbit) {
      // Once let go, the pivot eases back to the garment's middle, so a turn
      // that began on a sleeve view doesn't swing the garment off-centre.
      // The landing seats its own camera (`held`) and is left alone.
      const target = controls?.target
      if (!held && !capturingAngles) {
        // Where the hand left it: Draw picked now turns to the nearest view.
        const orbit = controls as { getAzimuthalAngle?: () => number } | null | undefined
        const azimuth = orbit?.getAzimuthalAngle?.()
        if (azimuth !== undefined) noteNearestDrawView({ view: nearestPreset({ azimuth }) })
      }
      if (!held && !capturingAngles && target) {
        const blend = reducedMotion ? 1 : Math.min(1, delta * 4)
        target.x += (centreAim[0] - target.x) * blend
        target.y += (centreAim[1] - target.y) * blend
        target.z += (centreAim[2] - target.z) * blend
        if (target.distanceToSquared({ x: centreAim[0], y: centreAim[1], z: centreAim[2] }) > 1e-8) {
          moving.current = true
          invalidate()
        }
      }

      return
    }

    if (capturingAngles) {
      // Measured each frame: the figure or its garment may finish loading mid-capture.
      const still = stillOfFigure()
      const seat = still?.seat ?? presetSeat
      camera.position.set(seat[0], seat[1], seat[2])
      camera.lookAt(...(still?.target ?? presetAim))
      return
    }

    if (intro && !reducedMotion && elapsed.current < INTRO_DURATION) {
      elapsed.current = Math.min(INTRO_DURATION, elapsed.current + delta)
      const t = 1 - (1 - elapsed.current / INTRO_DURATION) ** 3

      camera.position.set(
        INTRO_FROM[0] + (presetSeat[0] - INTRO_FROM[0]) * t,
        INTRO_FROM[1] + (presetSeat[1] - INTRO_FROM[1]) * t,
        INTRO_FROM[2] + (presetSeat[2] - INTRO_FROM[2]) * t,
      )
      camera.lookAt(...presetAim)
      moving.current = true
      invalidate()
      return
    }

    const current = camera.position
    const blend = reducedMotion ? 1 : Math.min(1, delta * 4)
    current.x += (presetSeat[0] - current.x) * blend
    current.y += (presetSeat[1] - current.y) * blend
    current.z += (presetSeat[2] - current.z) * blend
    camera.lookAt(...presetAim)

    // Keep drawing until the camera reaches its seat.
    if (current.distanceToSquared({ x: presetSeat[0], y: presetSeat[1], z: presetSeat[2] }) > 1e-8) {
      moving.current = true
      invalidate()
    }
  })

  return null
}

export function IntroCamera({
  enabled = true,
}: {
  enabled?: boolean
}) {
  return <StudioCamera intro={enabled} />
}

function LandingCameraSeat({
  cameraView,
  modelFrame,
}: {
  /** None: seat the three-quarter view once, then leave the camera to the orbit. */
  cameraView?: LandingCameraView
  /** The real tee's bounds: its own fitted seats, not the drawn tee's. */
  modelFrame?: ModelFrame
}) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const controls = useThree((state) => state.controls) as
    | {
        target: { set: (x: number, y: number, z: number) => void }
        update: () => void
      }
    | null
    | undefined
  const seated = useRef(false)

  useLayoutEffect(() => {
    if (!cameraView) {
      // The landing owns its camera (no pull back to a seat), so it is placed
      // once where the studio's camera would start, and the orbit takes over.
      if (seated.current || !controls) {
        return
      }

      const start = modelFrame ? modelSeat({ preset: 'threeQuarter', frame: modelFrame, live: true }) : null
      const seat = start?.seat ?? STUDIO_CAMERA.position
      const target = start?.target ?? STUDIO_CAMERA.target
      camera.position.set(seat[0], seat[1], seat[2])
      camera.lookAt(target[0], target[1], target[2])
      controls.target.set(target[0], target[1], target[2])
      controls.update()
      seated.current = true
      return
    }

    seated.current = true
    // The studio's own seats for a real model. The landing's Left and Right
    // are the wearer's sides; the studio's sleeve seats are named by render
    // panel (render `left` is the wearer's right), hence the mapping.
    const fitted = modelFrame ? modelSeat({ preset: LANDING_VIEW_PANEL[cameraView] as CameraPresetName, frame: modelFrame, live: true }) : null
    let seat = fitted?.seat ?? LANDING_CAMERA_POSITIONS[cameraView]

    // The studio's sleeve seats sit behind the sleeve, so most of what shows
    // is the back. On the landing a sleeve is looked at from the front, on
    // its own side, at the same distance, so Left reads as the left sleeve.
    if (fitted && (cameraView === 'left' || cameraView === 'right')) {
      const [tx, ty, tz] = fitted.target
      const distance = Math.hypot(fitted.seat[0] - tx, fitted.seat[1] - ty, fitted.seat[2] - tz)
      const side = cameraView === 'left' ? 1 : -1
      seat = [tx + side * distance * 0.66, ty + distance * 0.12, tz + distance * 0.74]
    }

    const target = fitted?.target ?? STUDIO_CAMERA.target
    camera.position.set(seat[0], seat[1], seat[2])
    camera.lookAt(target[0], target[1], target[2])
    controls?.target.set(target[0], target[1], target[2])
    controls?.update()
  }, [camera, cameraView, controls, modelFrame])

  return null
}

/** What the stage shows: a fixed look when one is asked for, else the background. */
function stageLook({ envMode, background }: { envMode?: StudioEnvMode; background?: string | null }) {
  if (envMode) {
    const fixed = studioEnvAppearance({ envMode })
    return {
      top: fixed.background,
      bottom: fixed.backgroundLow,
      image: undefined,
      light: envMode,
      exposure: fixed.exposure,
      environmentIntensity: fixed.environmentIntensity,
      keyIntensity: fixed.keyIntensity,
    }
  }

  return stageBackground({ id: background })
}

export function StudioStage({
  children,
  picking = false,
  intro = false,
  envMode,
  background,
  framing = 'garment',
  modelFrame,
  cameraHeld = false,
  fit = false,
}: {
  children?: ReactNode
  picking?: boolean
  intro?: boolean
  /** A fixed look (the landing, thumbnails): the studio's own, whatever the design's background. */
  envMode?: StudioEnvMode
  /** The design's background, where it isn't the studio's (the share page). */
  background?: BackgroundId | string | null
  framing?: StageFraming
  modelFrame?: ModelFrame
  /** A landing view seats the camera itself (`StudioOrbit`'s `cameraView`). */
  cameraHeld?: boolean
  /** The studio's stage frames what it shows as measured (`StudioCamera`'s `fit`). */
  fit?: boolean
}) {
  const storeBackground = useEditorStore((state) => state.background)
  const look = stageLook({ envMode, background: background === undefined ? storeBackground : background })

  return (
    <>
      <StudioBackdrop
        top={look.top}
        bottom={look.bottom}
        image={look.image}
        ground={'ground' in look ? look.ground : undefined}
        floorY={FLOOR_HEIGHT[framing]}
      />
      <StudioRenderer exposure={look.exposure} />
      <StudioEnvironment intensity={look.environmentIntensity} />
      <StudioLights
        keyIntensity={look.keyIntensity}
        envMode={look.light}
        framing={framing}
      />
      <StudioFloor picking={picking} framing={framing} outdoor={look.light === 'outdoor'} />
      <StudioCamera intro={intro} framing={framing} modelFrame={modelFrame} held={cameraHeld} fit={fit} />
      <RenderOnEditorChange />
      {children}
    </>
  )
}

export function StudioOrbit({
  intro = false,
  turntable = false,
  zoom = true,
  cameraView,
  modelFrame,
  onTurn,
}: {
  intro?: boolean
  turntable?: boolean
  /** Off on the landing, where the wheel scrolls the page. */
  zoom?: boolean
  cameraView?: LandingCameraView
  /** With `cameraView`: the real model whose seats the views use. */
  modelFrame?: ModelFrame
  /**
   * The landing: its camera is seated here (a view, or the start), and a
   * drag by hand calls this, so the held side lets go and the tee turns.
   */
  onTurn?: () => void
}) {
  const reducedMotion = prefersReducedMotion()
  const [enabled, setEnabled] = useState(() => !intro || reducedMotion)
  const lockedView = Boolean(cameraView)
  const [spinning, setSpinning] = useState(
    turntable && !reducedMotion && !lockedView,
  )
  const painting = useEditorStore((state) => Boolean(state.activeStroke))
  const capturingAngles = useEditorStore((state) => state.capturingAngles)
  // In the studio with Draw on, one finger draws and two fingers turn: the
  // orbit's own one-finger turn stands down (client clip 2, 11 Dec).
  // Only on the Draw step with the brush: Draw remembered on another step, or
  // Rotate view, leaves one finger to turn the garment (client, 19 Dec).
  const drawByTouch = useEditorStore(
    (state) => !onTurn && !cameraView && state.mode === 'design' && state.createStep === 'design' && state.designTool === 'draw' && !state.rotateView,
  )
  // A graphic being dragged across the cloth holds the view as ink does.
  const draggingLayer = useEditorStore((state) => state.activeLayerEdit !== null)
  const controlsRef = useRef<{ enabled: boolean } | null>(null)
  // A held view doesn't disable the orbit: a drag lets go of it (`onTurn`).
  const orbitEnabled = enabled && !painting && !draggingLayer && !capturingAngles
  // A phone's stage seats the camera closer (`compactLiveSeat`): the orbit's
  // nearest distance must let it, or it pulls the tee back out.
  const compactStage = useThree((state) => state.size.width < COMPACT_STAGE_WIDTH)

  // Ink or a dragged graphic holds the cloth: stand the orbit down in the
  // same pointer event, and give it back only when the press lets go.
  useEffect(() => {
    return onClothHold((held) => {
      if (controlsRef.current) {
        controlsRef.current.enabled = !held && orbitEnabled
      }
    })
  }, [orbitEnabled])

  useEffect(() => {
    if (!intro || reducedMotion) {
      setEnabled(true)
      return
    }

    setEnabled(false)
    const timer = window.setTimeout(() => {
      setEnabled(true)
    }, INTRO_DURATION * 1000)

    return () => {
      window.clearTimeout(timer)
    }
  }, [intro, reducedMotion])

  useEffect(() => {
    setSpinning(turntable && !reducedMotion && !lockedView)
  }, [lockedView, reducedMotion, turntable])

  return (
    <>
      {cameraView || onTurn ? <LandingCameraSeat cameraView={cameraView} modelFrame={modelFrame} /> : null}
      <OrbitControls
        autoRotate={
          turntable && spinning && enabled && !capturingAngles && !lockedView
        }
        autoRotateSpeed={0.35}
        ref={controlsRef as never}
        // Shared through the scene, so a two-finger turn can drive it.
        makeDefault
        enabled={orbitEnabled}
        enablePan={false}
        enableZoom={zoom}
        touches={drawByTouch ? { TWO: TOUCH.DOLLY_PAN } : { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }}
        maxDistance={6.5}
        maxPolarAngle={Math.PI / 2.05}
        // A small garment framed in a big stage sits nearer than these used to allow (`useStageFit`).
        minDistance={compactStage ? 0.9 : 1.1}
        minPolarAngle={Math.PI / 4}
        onStart={() => {
          setSpinning(false)
          onTurn?.()
        }}
        onEnd={() => {
          if (turntable && !reducedMotion && !lockedView) {
            setSpinning(true)
          }
        }}
        target={[...STUDIO_CAMERA.target]}
      />
    </>
  )
}
