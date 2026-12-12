import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Group, PerspectiveCamera } from 'three'

import { type CanonicalDocument, readCanonicalDocument } from '../../lib/canonical-document'
import { applyColourway } from '../../lib/colourways'
import type { DesignDocument, ModelFrame } from '../../lib/design-document'
import { resolveGarmentId } from '../../lib/design-schema'
import { customFabricAssetReferences } from '../../lib/fabric-import/custom-fabric'
import { type Box, fitCameraToBox, isPresentationPreset, presentationView, turntableBox } from '../../lib/fit-camera'
import { backgroundCss, stageBackground } from '../../lib/backgrounds'
import { LIBRARY_ASSET_SOURCES } from '../../lib/library-assets'
import { prefersReducedMotion } from '../../lib/prefers-reduced-motion'
import { toRenderDocument } from '../../lib/render-projection'
import { getPublicScene, loadSceneAssets, runwayStep, type ShareViewPreset } from '../../lib/share-3d'
import { presentedBounds } from '../../lib/presented-bounds'
import { captureFov, liveSeat, modelSeat, presetTarget, type StageFraming } from '../../lib/studio-camera'
import { fitDocumentToPrintFaces } from '../../lib/print-face'
import type { AvatarMeasurements } from '../../lib/avatar-geometry'
import { avatarMeasurementsFor } from '../../lib/avatars'
import { AvatarBody } from '../scene/AvatarBody'
import { Garment } from '../scene/Garment'
import { StudioStage } from '../scene/StudioStage'

/**
 * The share page's 3D view: the published version on its own garment model,
 * drawn by the studio's renderer (`toRenderDocument`, `Garment`,
 * `StudioStage`). Read-only: no picking, no editor state. A drag turns it
 * round; the page's buttons glide it to the views the stills show. Any
 * failure (no scene, an image that won't load, a lost context) calls
 * `onFail`, and the page keeps its stills; an imported fabric's map that
 * won't load only draws the garment as its closest preset
 * (`loadSceneAssets`).
 */

type Vec3 = readonly [number, number, number]

/** The render document, its image blobs, the stored design for its other colourways, and the figure it was tried on (none for older designs). */
type Prepared = {
  document: DesignDocument
  /** The stored design and what draws its images, for its other colourways. */
  canonical: CanonicalDocument
  assetSources: Record<string, string>
  sources: string[]
  avatar: AvatarMeasurements | null
}

/** No 3D for this design: the page keeps its stills, without a failure note. */
const UNSUPPORTED = 'unsupported' as const

async function prepare({ slug, seq }: { slug: string; seq: number }): Promise<Prepared | typeof UNSUPPORTED | null> {
  const result = await getPublicScene({ slug, seq })

  if (!result.ok) {
    return null
  }

  const read = readCanonicalDocument({ value: result.scene.document })

  if (!read.ok) {
    return null
  }

  // A pattern design is drawn from its stored drape, never re-simulated on a
  // visitor's device (docs/decisions.md, Pattern mode rule 2), and that drape
  // has no public read yet.
  if (read.document.pattern) {
    return UNSUPPORTED
  }

  // An imported fabric's maps fail softly: the garment then draws as its closest preset.
  const fabricMaps = customFabricAssetReferences({ customFabric: read.document.base.customFabric }).map((reference) => reference.assetId)
  const { sources: uploaded } = await loadSceneAssets({ assets: result.scene.assets, fabricMaps })
  const sources = Object.values(uploaded)

  try {
    const assetSources = { ...LIBRARY_ASSET_SOURCES, ...uploaded }
    // A wide front print made before print faces stays on the front here too.
    const canonical = fitDocumentToPrintFaces({ document: read.document })
    const projected = toRenderDocument({ document: canonical, assetSources })

    if (projected.missingAssets.length > 0) {
      sources.forEach((url) => URL.revokeObjectURL(url))
      return null
    }

    return { document: projected.document, canonical, assetSources, sources, avatar: avatarMeasurementsFor({ avatarId: read.document.avatar?.id }) ?? null }
  } catch (error) {
    sources.forEach((url) => URL.revokeObjectURL(url))
    throw error
  }
}

/**
 * Seat and aim for a view. Front, 3/4 and Back frame the garment as measured
 * (`presentedBounds`), filling about four fifths of the stage's height
 * whatever its shape (`presentationView`, as the stills and My Studio cards
 * do). The sleeve views, and every view until the garment is measured, use
 * the studio's seats: a real model's fitted seats, or the tee's own.
 */
function viewSeat({
  preset,
  modelFrame,
  framing,
  bounds,
  aspect,
}: {
  preset: ShareViewPreset
  modelFrame?: ModelFrame
  framing: StageFraming
  bounds: Box | null
  aspect: number
}): { seat: Vec3; target: Vec3 } {
  if (bounds && isPresentationPreset(preset)) {
    const view = presentationView({ box: bounds, preset, fov: captureFov({ aspect }), aspect })
    return { seat: view.position, target: view.target }
  }

  return modelFrame
    ? modelSeat({ preset, frame: modelFrame, live: true })
    : { seat: liveSeat({ preset, framing }), target: presetTarget({ preset }) }
}

type Controls = { target: { x: number; y: number; z: number; set: (x: number, y: number, z: number) => void }; update: () => void }

/** Shared by the seat, Runway and the hand: who has the camera now. */
type CameraState = {
  /** Gliding to a view's seat. */
  gliding: boolean
  /** Turned by hand or by Runway since a view was picked: a new size keeps its angle. */
  free: boolean
}

/**
 * Glides the camera to the chosen view, then leaves it to the hand. A view
 * picked again (`turn` changes) glides again; a drag stops the glide. When
 * the stage changes shape, or the garment is first measured, the camera is
 * framed again: at the view's seat, or, once turned by hand, at the same
 * angle and the distance that frames the garment from there.
 */
function ViewSeat({
  preset,
  turn,
  modelFrame,
  framing,
  bounds,
  state,
}: {
  preset: ShareViewPreset
  turn: number
  modelFrame?: ModelFrame
  framing: StageFraming
  bounds: Box | null
  state: { current: CameraState }
}) {
  const camera = useThree((three) => three.camera) as PerspectiveCamera
  const controls = useThree((three) => three.controls) as Controls | null
  const invalidate = useThree((three) => three.invalidate)
  const aspect = useThree((three) => three.size.width / Math.max(1, three.size.height))
  const goal = useMemo(() => viewSeat({ preset, modelFrame, framing, bounds, aspect }), [aspect, bounds, framing, modelFrame, preset])
  // The glide reads the latest goal each frame, so a resize mid-glide still lands right.
  const goalRef = useRef(goal)
  goalRef.current = goal
  const first = useRef(true)

  const cut = ({ seat, target }: { seat: Vec3; target: Vec3 }) => {
    if (!controls) {
      return
    }

    camera.position.set(...seat)
    controls.target.set(...target)
    controls.update()
    state.current.gliding = false
    invalidate()
  }

  // A view picked: the first view, and every view under reduced motion, is a cut.
  useEffect(() => {
    if (!controls) {
      return
    }

    state.current.free = false

    if (first.current || prefersReducedMotion()) {
      first.current = false
      cut(goalRef.current)
    } else {
      state.current.gliding = true
      invalidate()
    }
    // `cut` and the goal are read fresh; only a press (or the controls arriving) starts this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls, turn])

  // A new shape, or the garment measured: frame it again.
  useEffect(() => {
    if (!controls || first.current || state.current.gliding) {
      return
    }

    if (!state.current.free || !bounds) {
      cut(goalRef.current)
      return
    }

    const { x, y, z } = controls.target
    const fitted = fitCameraToBox({
      box: bounds,
      direction: [camera.position.x - x, camera.position.y - y, camera.position.z - z],
      fov: captureFov({ aspect }),
      aspect,
    })
    cut({ seat: fitted.position, target: fitted.target })
    // Only a change of shape or measure reframes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aspect, bounds, controls])

  useFrame((_, delta) => {
    if (!state.current.gliding || !controls) {
      return
    }

    const { seat, target: aim } = goalRef.current
    const blend = Math.min(1, Math.min(delta, 1 / 30) * 6)
    const position = camera.position
    const target = controls.target
    position.set(
      position.x + (seat[0] - position.x) * blend,
      position.y + (seat[1] - position.y) * blend,
      position.z + (seat[2] - position.z) * blend,
    )
    target.set(target.x + (aim[0] - target.x) * blend, target.y + (aim[1] - target.y) * blend, target.z + (aim[2] - target.z) * blend)
    controls.update()

    const left =
      Math.hypot(seat[0] - position.x, seat[1] - position.y, seat[2] - position.z) +
      Math.hypot(aim[0] - target.x, aim[1] - target.y, aim[2] - target.z)

    if (left < 1e-3) {
      position.set(...seat)
      target.set(...aim)
      controls.update()
      state.current.gliding = false
    } else {
      invalidate()
    }
  })

  return null
}

/**
 * Runway: turns the camera slowly round the garment, as on a turntable, for
 * as long as `on`. It stops any glide, and leaves the camera where it is
 * when it stops. Frames are only drawn while it turns (`frameloop="demand"`).
 * As it starts it eases onto the garment's upright axis, at the distance
 * that keeps all of it in shot the whole way round (`turntableBox`), so a
 * wide sleeve or skirt never swings out of frame.
 */
function Turntable({ on, bounds, state }: { on: boolean; bounds: Box | null; state: { current: CameraState } }) {
  const camera = useThree((three) => three.camera) as PerspectiveCamera
  const controls = useThree((three) => three.controls) as Controls | null
  const invalidate = useThree((three) => three.invalidate)
  const aspect = useThree((three) => three.size.width / Math.max(1, three.size.height))
  const orbit = useRef<{ distance: number; target: Vec3 } | null>(null)

  useEffect(() => {
    // Worked out again from where the camera is when it starts, or when the stage changes shape.
    orbit.current = null

    if (on) {
      state.current.gliding = false
      state.current.free = true
      invalidate()
    }
  }, [aspect, bounds, invalidate, on, state])

  useFrame((_, delta) => {
    if (!on || !controls) {
      return
    }

    const target = controls.target

    if (!orbit.current && bounds) {
      const fitted = fitCameraToBox({
        box: turntableBox({ box: bounds }),
        direction: [camera.position.x - target.x, camera.position.y - target.y, camera.position.z - target.z],
        fov: captureFov({ aspect }),
        aspect,
        turntable: true,
      })
      orbit.current = { distance: fitted.distance, target: fitted.target }
    }

    const step = runwayStep({ delta })
    const { x: tx, z: tz } = target
    const dx = camera.position.x - tx
    const dz = camera.position.z - tz
    const cos = Math.cos(step)
    const sin = Math.sin(step)
    camera.position.x = tx + dx * cos + dz * sin
    camera.position.z = tz - dx * sin + dz * cos

    if (orbit.current) {
      // Ease onto the orbit: the aim to the axis, the camera to its distance.
      const blend = prefersReducedMotion() ? 1 : Math.min(1, Math.min(delta, 1 / 30) * 3)
      const goal = orbit.current.target
      const shift = [(goal[0] - target.x) * blend, (goal[1] - target.y) * blend, (goal[2] - target.z) * blend] as const
      target.set(target.x + shift[0], target.y + shift[1], target.z + shift[2])
      const offset = [camera.position.x + shift[0] - target.x, camera.position.y + shift[1] - target.y, camera.position.z + shift[2] - target.z] as const
      const length = Math.hypot(...offset) || 1
      const scale = (length + (orbit.current.distance - length) * blend) / length
      camera.position.set(target.x + offset[0] * scale, target.y + offset[1] * scale, target.z + offset[2] * scale)
    }

    controls.update()
    invalidate()
  })

  return null
}

/** Reports a lost context, and lets a phone scroll the page past the canvas. */
function CanvasWatch({ onLost }: { onLost: () => void }) {
  const gl = useThree((state) => state.gl)

  useEffect(() => {
    const canvas = gl.domElement
    // The orbit sets `touch-action: none`; a vertical swipe should still scroll the page.
    const frame = requestAnimationFrame(() => {
      canvas.style.touchAction = 'pan-y'
    })
    const lost = (event: Event) => {
      event.preventDefault()
      onLost()
    }

    canvas.addEventListener('webglcontextlost', lost)
    return () => {
      cancelAnimationFrame(frame)
      canvas.removeEventListener('webglcontextlost', lost)
    }
  }, [gl, onLost])

  return null
}

/**
 * Says when the garment has drawn: the first frame after its model loads.
 * It is measured then (`presentedBounds`), so the camera frames it before
 * the stage fades in.
 */
function Drawn({
  presented,
  onMeasured,
  onDrawn,
}: {
  presented: { current: Group | null }
  onMeasured: (measured: { bounds: Box | null; whole: Box | null }) => void
  onDrawn: () => void
}) {
  const done = useRef(false)

  useFrame(() => {
    if (!done.current) {
      done.current = true
      const root = presented.current
      onMeasured({ bounds: root ? presentedBounds({ root }) : null, whole: root ? presentedBounds({ root, wholeFigure: true }) : null })
      // After the framed frame is on screen.
      requestAnimationFrame(() => requestAnimationFrame(() => onDrawn()))
    }
  })

  return null
}

class ViewerBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onError()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

export default function ShareViewer({
  slug,
  seq,
  preset,
  turn,
  runway = false,
  onReady,
  onFail,
  onUnsupported,
  onHandTurn,
  colourwayId = null,
}: {
  slug: string
  seq: number
  /** A colourway after the first to draw the design in (2 Dec); null for the design as published. */
  colourwayId?: string | null
  preset: ShareViewPreset
  /** Bumped on every view button press, so the same view can glide back. */
  turn: number
  /** Runway: the garment turns slowly by itself (`Turntable`). */
  runway?: boolean
  onReady: (details: { sleeves: boolean }) => void
  onFail: () => void
  /** This design has no 3D view (a pattern design): keep the stills, say nothing. */
  onUnsupported: () => void
  /** A drag by hand: no view button is current any more. */
  onHandTurn: () => void
}) {
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  // What the camera frames, measured once the garment has drawn.
  const [bounds, setBounds] = useState<Box | null>(null)
  // Runway turns round the figure whole, head to feet (beta audit, 6 Dec): the views frame it to the knees.
  const [whole, setWhole] = useState<Box | null>(null)
  const presented = useRef<Group | null>(null)
  const cameraState = useRef<CameraState>({ gliding: false, free: false })
  // Callbacks change every render of the page; the effects only need the latest.
  const handlers = useRef({ onReady, onFail, onUnsupported, onHandTurn })
  handlers.current = { onReady, onFail, onUnsupported, onHandTurn }
  // A press on the canvas; only a press that turns it counts as a hand turn.
  const pressing = useRef(false)

  useEffect(() => {
    let live = true
    let sources: string[] = []

    prepare({ slug, seq })
      .then((result) => {
        if (!live) {
          if (result && result !== UNSUPPORTED) {
            result.sources.forEach((url) => URL.revokeObjectURL(url))
          }
          return
        }

        if (result === UNSUPPORTED) {
          handlers.current.onUnsupported()
          return
        }

        if (!result) {
          handlers.current.onFail()
          return
        }

        sources = result.sources
        setPrepared(result)
      })
      .catch(() => {
        if (live) {
          handlers.current.onFail()
        }
      })

    return () => {
      live = false
      sources.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [seq, slug])

  // Another colourway is the same design with its colours swapped: the
  // images are already loaded, so only the projection is redone.
  const document = useMemo(() => {
    if (!prepared || !colourwayId) {
      return prepared?.document ?? null
    }

    const shown = applyColourway({ document: prepared.canonical, colourwayId })
    return shown === prepared.canonical ? prepared.document : toRenderDocument({ document: shown, assetSources: prepared.assetSources }).document
  }, [colourwayId, prepared])

  if (!prepared || !document) {
    return null
  }

  // On the figure it was saved with, as the studio's try-on shows it: the tee, or a garment with a real model.
  const worn = prepared.avatar && (document.garmentId === 'tee' || document.modelFrame) ? prepared.avatar : null
  // As in the studio and the look page (#435): a real model stands at its true height; a figure is framed whole.
  const framing: StageFraming = !worn && resolveGarmentId({ garmentId: document.garmentId }) === 'tee' && !document.modelSrc ? 'garment' : 'figure'
  // Worn, the camera frames the figure, not the model's own fitted seats.
  const modelFrame = worn ? undefined : document.modelFrame
  const garment = <Garment garmentId={document.garmentId} document={document} overrides={document.overrides} picking={false} />
  const background = prepared.canonical.background?.id ?? null
  const sleeves = document.modelFrame ? Boolean(document.modelFrame.sleeves.left || document.modelFrame.sleeves.right) : true

  return (
    <ViewerBoundary onError={() => handlers.current.onFail()}>
      <Canvas
        shadows="percentage"
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ fov: 36, near: 0.1, far: 2000 }}
        gl={{ antialias: true }}
        className="h-full w-full"
        // The background the design was saved with (client clip 14, 11 Dec).
        style={{ background: backgroundCss({ id: background }) }}
        data-background={stageBackground({ id: background }).id}
        onCreated={({ gl }) => {
          gl.domElement.setAttribute('data-testid', 'share-3d-canvas')
          // Whether the design is shown on the figure it was saved with.
          gl.domElement.setAttribute('data-figure', worn ? 'worn' : 'none')
        }}
      >
        <CanvasWatch onLost={() => handlers.current.onFail()} />
        {/* The stage holds no camera of its own: the view buttons seat it here. */}
        <StudioStage background={background} framing={framing} modelFrame={modelFrame} cameraHeld>
          <Suspense fallback={null}>
            {/* What the camera frames (`presentedBounds`). */}
            <group ref={presented}>
              {worn ? (
                <AvatarBody
                  measurements={worn}
                  modelSrc={document.modelFrame ? (document.modelSrc ?? '') : null}
                  garmentId={document.garmentId}
                >
                  {garment}
                </AvatarBody>
              ) : (
                garment
              )}
            </group>
            <Drawn presented={presented} onMeasured={(measured) => {
                setBounds(measured.bounds)
                setWhole(measured.whole)
              }} onDrawn={() => handlers.current.onReady({ sleeves })} />
          </Suspense>
        </StudioStage>
        <OrbitControls
          makeDefault
          enablePan={false}
          // The wheel and a pinch scroll and zoom the page, not the garment.
          enableZoom={false}
          maxPolarAngle={Math.PI / 2.05}
          minPolarAngle={Math.PI / 4}
          onStart={() => {
            pressing.current = true
          }}
          onChange={() => {
            if (pressing.current) {
              cameraState.current.gliding = false
              cameraState.current.free = true
              handlers.current.onHandTurn()
            }
          }}
          onEnd={() => {
            pressing.current = false
          }}
        />
        <ViewSeat preset={preset} turn={turn} modelFrame={modelFrame} framing={framing} bounds={bounds} state={cameraState} />
        <Turntable on={runway} bounds={whole} state={cameraState} />
      </Canvas>
    </ViewerBoundary>
  )
}
