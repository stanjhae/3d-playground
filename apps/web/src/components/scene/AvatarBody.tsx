import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'
import { type Group, type Material, Mesh, type Object3D } from 'three'

import { proceduralFigureShown, styledBuild, useAvatarDisplay } from '../../lib/avatar-display'
import { bodyKeyOf } from '../../lib/avatar-body-key'
import { avatarBodyMesh } from '../../lib/avatar-body-mesh'
import {
  BASE_CHEST_CM,
  BASE_HEIGHT_CM,
  createProceduralAvatar,
  disposeAvatarGroup,
  modelArmPose,
  isFittedModel,
  modelLegPose,
  modelShoulderLift,
  realGarmentSeat,
  type ArmPose,
  type AvatarMeasurements,
  type LegPose,
} from '../../lib/avatar-geometry'
import { avatarModelPath } from '../../lib/avatars'
import type { BodyMesh } from '../../lib/cloth/body-field'
import { useEditorStore } from '../../lib/editor-store'
import { DEFAULT_FIT_SIZE, SLEEVED } from '../../lib/fit-estimate'
import { useFitViewStore } from '../../lib/fit-view-store'
import { clothTriangles, coverSkin, createStyledFigure, STYLED_ARM_GIRTH, type StyledFigure, uncoverSkin } from '../../lib/styled-figure'
import { FIGURE_DRAPE } from '../../lib/studio-flags'
import { ClothingPoseContext, FigureDrapeContext, GarmentFitContext } from './clothing-pose'

/** The group holding what the figure wears; the figure itself is `avatar-root`. */
export const AVATAR_GARMENT = 'avatar-garment'

/**
 * Set on that group's `userData`: true once the figure on stage is the one
 * that stays (the styled figure of this build, or the stand-in when that
 * can't load, or none in ghost mode). A still taken earlier would catch
 * the stand-in (the virtual shoot's `waitForFigure`).
 */
export const FIGURE_SETTLED = 'figureSettled'

// Measuring the fit loads with the first figure put on: it costs the studio's first load nothing.
const WornFitMap = retryableLazy(() => import('./WornFitMap'))

useGLTF.setDecoderPath('/draco/')

/** A styled figure that fails to load leaves the procedural one standing. */
class StyledFigureBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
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

/** The last few figures' bodies, so trying one on again doesn't measure it again. */
const bodies = new Map<string, BodyMesh>()

/** Hands over the figure's body for its drape, once its model has loaded. */
function FigureBody({ measurements, onBody }: { measurements: AvatarMeasurements; onBody: (body: BodyMesh) => void }) {
  const { scene } = useGLTF(avatarModelPath({ build: measurements.build }))

  useEffect(() => {
    const key = bodyKeyOf({ measurements })
    const body = bodies.get(key) ?? avatarBodyMesh({ scene, measurements })

    if (body) {
      bodies.set(key, body)
      onBody(body)
    }
  }, [measurements, onBody, scene])

  return null
}

/** Where a neckline lies on the base figure's neck, metres. */
const NECKLINE_Y = 1.46
/** The cloth hasn't moved for this long (ms): measure which skin it covers. */
const COVER_SETTLE_MS = 220
/** Cloth that keeps moving (a drape settling) is measured at least this often (ms). */
const COVER_REFRESH_MS = 600

/** What the garment's meshes are now: a change means the cover is measured again. */
function garmentSignature(garment: Object3D) {
  let signature = ''

  garment.traverseVisible((node) => {
    if (node instanceof Mesh) {
      const position = node.geometry.getAttribute('position')
      const e = node.matrixWorld.elements
      signature += [node.geometry.uuid, position?.version, ...[12, 13, 14, 0, 5].map((k) => e[k].toFixed(3))] + ';'
    }
  })

  return signature
}

function StyledFigureMount({
  build,
  armPose,
  legPose,
  garment,
  visible,
  bareAbove,
  onReady,
}: {
  build: 'male' | 'female'
  armPose: ArmPose
  legPose: LegPose
  garment: RefObject<Group | null>
  visible: boolean
  /** The height a drape's collar starts at, above which no skin is left out (`coverSkin`). */
  bareAbove?: number
  /** The build drawn once it is up, null once it's gone. */
  onReady: (build: 'male' | 'female' | null) => void
}) {
  const { scene } = useGLTF(avatarModelPath({ build }))
  const invalidate = useThree((state) => state.invalidate)
  const figure = useMemo<StyledFigure>(() => createStyledFigure({ scene, build, armPose, legPose }), [armPose, build, legPose, scene])
  const cover = useRef({ signature: '', changedAt: 0, measured: '', measuredAt: 0 })

  useEffect(() => {
    onReady(build)
    cover.current = { signature: '', changedAt: 0, measured: '', measuredAt: 0 }
    return () => {
      onReady(null)
      // The clone's own index and its dressed skin (createStyledFigure); the other materials are the loaded model's, shared.
      figure.body?.mesh.geometry.dispose()
      ;(figure.body?.mesh.material as Material | undefined)?.dispose()
    }
  }, [build, figure, onReady])

  // Leaves out the skin the garment wraps, once the cloth settles: it can't then show through.
  useFrame(() => {
    const worn = garment.current

    if (!worn || !visible) {
      return
    }

    const now = performance.now()
    const signature = garmentSignature(worn)
    const state = cover.current

    const moving = signature !== state.signature

    if (moving) {
      state.signature = signature
      state.changedAt = now
      // On demand, nothing draws once the cloth stops: ask for the frame that measures it.
      window.setTimeout(() => invalidate(), COVER_SETTLE_MS + 20)
    }

    const settled = !moving && state.measured !== signature && now - state.changedAt >= COVER_SETTLE_MS
    const overdue = moving && now - state.measuredAt >= COVER_REFRESH_MS

    if (!settled && !overdue) {
      return
    }

    state.measured = signature
    state.measuredAt = now
    const cloth = clothTriangles(worn)

    const hidden = cloth.length === 0 ? (uncoverSkin({ figure }), 0) : coverSkin({ figure, cloth, hideLimbs: armPose.covered, bareAbove })

    if (import.meta.env.DEV) {
      // For the stills script and e2e: how much skin the garment covers.
      ;(window as { __flvAvatarCover?: unknown }).__flvAvatarCover = { build, hidden, cloth: cloth.length / 9 }
    }

    invalidate()
  })

  return <primitive object={figure.root} visible={visible} />
}

/**
 * The mannequin wearing `children`. In the studio it follows the editor
 * (its measurements, the design's model); the share page passes the
 * published design's instead, since the store isn't that design's there.
 *
 * The figure drawn is the styled male or female one (`styled-figure.ts`),
 * posed and scaled as the procedural figure is, which stands in for it while
 * it loads (or if it can't). In ghost mode neither is drawn.
 */
export function AvatarBody({
  children,
  measurements: measurementsProp,
  modelSrc: modelSrcProp,
  garmentId: garmentIdProp,
}: {
  children?: ReactNode
  measurements?: AvatarMeasurements
  /** The real model worn (`document.modelSrc` when it has a `modelFrame`); null for the procedural tee. */
  modelSrc?: string | null
  garmentId?: string
}) {
  const storeMeasurements = useEditorStore((state) => state.avatarMeasurements)
  // A real model stands in the mannequin's scale; its seat drops it onto the shoulders.
  const storeModelSrc = useEditorStore((state) => (state.document.modelFrame ? (state.document.modelSrc ?? '') : null))
  const storeGarmentId = useEditorStore((state) => state.garmentId)
  // Ghost is the studio's viewing choice; the share page always shows the figure.
  const ghost = useAvatarDisplay((state) => state.display === 'ghost') && !measurementsProp
  const hasPattern = useEditorStore((state) => Boolean(state.document.pattern))
  // A Pattern design in the studio is draped on this figure itself, in its true size.
  const draped = FIGURE_DRAPE && hasPattern && !measurementsProp
  // Its arms and legs hang as the house figure's do, which its pieces are placed round.
  const modelSrc = draped ? null : modelSrcProp === undefined ? storeModelSrc : modelSrcProp
  const realSeat = useMemo(() => (modelSrc === null ? null : realGarmentSeat({ modelSrc })), [modelSrc])
  const avatarMeasurements = measurementsProp ?? storeMeasurements
  const garmentId = garmentIdProp ?? storeGarmentId
  // The arms hang at the angle of the model's sleeves, so they stay inside them.
  const armPose = useMemo(() => modelArmPose({ modelSrc }), [modelSrc])
  // And the legs stand as the model's trouser legs fall, so they stay inside them.
  const legPose = useMemo(() => modelLegPose({ modelSrc }), [modelSrc])
  const capturing = useEditorStore((state) => state.capturingAngles)
  const fitMap = useFitViewStore((state) => state.fitMap) && !capturing
  // The size picked under the figures is the studio's view: pictures, like the share page, show the one the models are drawn in.
  const viewSize = useFitViewStore((state) => state.size)
  const garmentSize = measurementsProp || capturing ? DEFAULT_FIT_SIZE : viewSize
  const pieces = useEditorStore((state) => state.document.pattern?.pattern.pieces)
  const sleeved = pieces ? pieces.some((piece) => piece.place.anchor.startsWith('arm-')) : SLEEVED.has(garmentId)
  const garmentRef = useRef<Group>(null)
  // Which styled figure is up: a new build keeps the old one's until it loads.
  const [readyBuild, setReadyBuild] = useState<'male' | 'female' | null>(null)
  const styledReady = readyBuild !== null
  const [styledFailed, setStyledFailed] = useState(false)
  const build = styledBuild(avatarMeasurements.build)
  // Every ready model is worn at its own size; the tee also eases out over each figure's bust and hips (garment-fit.ts).
  const fitsTee = garmentId === 'tee'
  const fit = useMemo(
    () =>
      realSeat
        ? {
            measurements: avatarMeasurements,
            lift: modelShoulderLift({ modelSrc }),
            // Round the styled figure's arm, thicker than the house one.
            armPose: { ...armPose, girth: armPose.girth * STYLED_ARM_GIRTH[build] },
            legPose,
            size: garmentSize,
            fitted: isFittedModel({ modelSrc }),
            ease: fitsTee,
          }
        : null,
    [armPose, avatarMeasurements, build, fitsTee, garmentSize, legPose, modelSrc, realSeat],
  )
  const [body, setBody] = useState<BodyMesh | null>(null)
  const bodyNow = draped && body?.key === bodyKeyOf({ measurements: avatarMeasurements }) ? body : null
  const figureDrape = useMemo(
    () =>
      draped
        ? {
            key: bodyKeyOf({ measurements: avatarMeasurements }),
            body: bodyNow,
            scale: [avatarMeasurements.chest / BASE_CHEST_CM, avatarMeasurements.height / BASE_HEIGHT_CM] as const,
            failed: styledFailed,
          }
        : null,
    [avatarMeasurements, bodyNow, draped, styledFailed],
  )
  const [mount, setMount] = useState<{
    root: Group
    garment: ReturnType<typeof createProceduralAvatar>['garment']
  } | null>(null)
  const mountRef = useRef(mount)
  mountRef.current = mount

  useEffect(() => {
    const built = createProceduralAvatar({ measurements: avatarMeasurements, armPose, legPose })
    setMount((previous) => {
      if (previous) {
        disposeAvatarGroup({ group: previous.root })
      }

      return {
        root: built.root,
        garment: built.garment,
      }
    })
  }, [armPose, avatarMeasurements, legPose])

  useEffect(() => {
    return () => {
      const current = mountRef.current

      if (current) {
        disposeAvatarGroup({ group: current.root })
      }
    }
  }, [])

  // The procedural figure's meshes stand in, or step aside; its root stays (stills frame by it).
  const proceduralShown = proceduralFigureShown({ styledReady: styledReady && !styledFailed, ghost })
  useEffect(() => {
    mount?.root.traverse((node) => {
      if (node instanceof Mesh) {
        // A covered arm (`ArmPose.covered`) is built undrawn: it stays so.
        node.userData.drawn ??= node.visible
        node.visible = proceduralShown && node.userData.drawn === true
      }
    })
  }, [mount, proceduralShown])

  const figureSettled = ghost || styledFailed || readyBuild === build
  useEffect(() => {
    if (garmentRef.current) {
      garmentRef.current.userData[FIGURE_SETTLED] = figureSettled
    }
  }, [figureSettled, mount])

  if (!mount) {
    return null
  }

  return (
    <group>
      <primitive object={mount.root} />
      {styledFailed ? null : (
        <StyledFigureBoundary onError={() => setStyledFailed(true)}>
          <Suspense fallback={null}>
            {draped ? <FigureBody measurements={avatarMeasurements} onBody={setBody} /> : null}
            {/* The procedural root's scale: the styled figure grows with each preset as the garment does. */}
            <group scale={mount.root.scale}>
              <StyledFigureMount
                build={build}
                armPose={armPose}
                legPose={legPose}
                garment={garmentRef}
                visible={!ghost}
                bareAbove={draped ? (NECKLINE_Y * avatarMeasurements.height) / BASE_HEIGHT_CM : undefined}
                onReady={setReadyBuild}
              />
            </group>
          </Suspense>
        </StyledFigureBoundary>
      )}
      {/* Named so a still of the figure can frame what it wears (`StudioCamera`). */}
      <group ref={garmentRef} name={AVATAR_GARMENT} position={draped ? [0, 0, 0] : mount.garment.position} scale={draped ? [1, 1, 1] : mount.garment.scale}>
        <ClothingPoseContext.Provider value="worn">
          {realSeat ? (
            <group position={realSeat.position} scale={realSeat.scale}>
              <GarmentFitContext.Provider value={fit}>{children}</GarmentFitContext.Provider>
            </group>
          ) : (
            <FigureDrapeContext.Provider value={figureDrape}>{children}</FigureDrapeContext.Provider>
          )}
        </ClothingPoseContext.Provider>
      </group>
      {/* The fit's words and map are the studio's: the share page passes its own figure and shows neither. */}
      {measurementsProp || styledFailed ? null : (
        <ToolSuspense quiet>
          <WornFitMap garment={garmentRef} measurements={avatarMeasurements} armPose={armPose} legPose={legPose} sleeved={sleeved} show={fitMap} />
        </ToolSuspense>
      )}
    </group>
  )
}
