import { ClothDropTarget } from './ClothDropTarget'
import { ClothTwoFinger } from './ClothTwoFinger'
import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'

import { listDesigns } from '../../lib/designs-api'
import { resolveGarmentId, type Design } from '../../lib/design-schema'
import { useEditorStore } from '../../lib/editor-store'
import { getGarment } from '../../lib/garments'
import { markStageMounted, stageLoading, useStageStatus } from '../../lib/stage-status'
import { HOUSE_COPY } from '../../lib/house-copy'
import { backgroundCss } from '../../lib/backgrounds'
import { lookRecipe } from '../../lib/look-recipe'
import { rankDesigns } from '../../lib/rank-designs'
import { isTryOn } from '../../lib/try-on'
import { lookRenderDocument } from '../../lib/render-projection'
import { AvatarBody } from './AvatarBody'
import { EditRenderProbe } from './EditRenderProbe'
import { Garment } from './Garment'
import { STUDIO_CAMERA, StudioOrbit, StudioStage } from './StudioStage'
import { AtlasStatusNote } from './AtlasStatusNote'
import { PatternDrapeChip } from './PatternDrapeChip'
import { GpuPacing } from './GpuPacing'
import { GarmentShownMarker, StageLoader } from './StageLoader'
import { useWebglStore } from './webgl-status'
import { WebglContextWatcher, WebglGuard } from './WebglGuard'

function HouseCaption({
  title,
  recipe,
}: {
  title: string
  recipe: string
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2 bg-gradient-to-t from-flv-paper via-flv-paper/60 to-transparent px-4 pt-16 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-16">
      <p className="font-display text-xs tracking-[0.22em] text-flv-accent uppercase">
        {HOUSE_COPY.leader}
      </p>
      <p className="font-display text-2xl text-flv-ink sm:text-3xl">{title}</p>
      {recipe ? (
        <p className="font-body text-sm text-flv-muted">{recipe}</p>
      ) : null}
    </div>
  )
}

function DesignGarment() {
  const garmentId = useEditorStore((state) => state.garmentId)
  const tryOn = useEditorStore(isTryOn)

  if (tryOn) {
    return (
      <AvatarBody>
        <Garment garmentId={garmentId} />
      </AvatarBody>
    )
  }

  return <Garment garmentId={garmentId} />
}

export function AtelierScene({ children }: { children?: ReactNode }) {
  const mode = useEditorStore((state) => state.mode)
  const [leader, setLeader] = useState<Design | null>(null)
  const isHouse = mode === 'atelier'
  const garmentId = useEditorStore((state) => state.garmentId)
  const tryOn = useEditorStore(isTryOn)
  // A real model (the @4 tee, template-built forms) stands at its true height.
  const realModel = useEditorStore((state) => Boolean(state.document.modelSrc))
  // Fits the camera to the garment alone; try-on frames the whole figure instead.
  const modelFrame = useEditorStore((state) => state.document.modelFrame)
  const background = useEditorStore((state) => state.background)
  // The house leader is a board look: drawn on the model it was made on.
  const leaderDocument = useMemo(() => (leader ? lookRenderDocument({ design: leader }) : null), [leader])
  const framing =
    !tryOn &&
    resolveGarmentId({ garmentId: isHouse ? leader?.garmentId : garmentId }) === 'tee' &&
    !(isHouse ? Boolean(leaderDocument?.modelSrc) : realModel)
      ? 'garment'
      : 'figure'

  // The loader over the stage until the garment has rendered (beta audit P1-3).
  useLayoutEffect(() => {
    markStageMounted({ mounted: true })
    return () => markStageMounted({ mounted: false })
  }, [])

  const waiting = useStageStatus(stageLoading)
  const webglStatus = useWebglStore((state) => state.status)
  // A notice covers the stage when the canvas can't draw or its model failed.
  const loaderShown = waiting && (webglStatus === 'checking' || webglStatus === 'ready')
  const loaderLabel = isHouse
    ? HOUSE_COPY.lookLoading
    : `Loading the ${getGarment({ garmentId }).label.toLowerCase()}…`

  useEffect(() => {
    if (!isHouse) {
      return
    }

    let cancelled = false

    void listDesigns()
      .then((designs) => {
        if (!cancelled) {
          setLeader(rankDesigns({ designs })[0] ?? null)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLeader(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [isHouse])

  // Below lg the stage can be shorter than 20rem; the scene class keeps it clear of the tools.
  return (
    <div className="relative h-full min-h-48 w-full lg:min-h-80" aria-busy={loaderShown}>
      {isHouse ? (
        <HouseCaption
          title={leader?.title ?? 'The Leader'}
          recipe={leader ? lookRecipe({ design: leader }) : ''}
        />
      ) : null}
      <WebglGuard>
        <Canvas
          // PCF, as StudioStage sets: plain `shadows` asks three for the deprecated soft map, which warns.
          shadows="percentage"
          frameloop="demand"
          camera={{
            position: [...STUDIO_CAMERA.position],
            fov: STUDIO_CAMERA.fov,
            near: STUDIO_CAMERA.near,
            far: STUDIO_CAMERA.far,
          }}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          className="h-full min-h-48 w-full touch-none lg:min-h-80"
          // What shows while the stage loads: the design's background (client clip 14, 11 Dec).
          style={{ background: backgroundCss({ id: isHouse ? null : background }) }}
          data-background={isHouse ? undefined : background}
        >
          <StudioStage background={isHouse ? null : background} picking={!isHouse} intro fit={!isHouse} framing={framing} modelFrame={isHouse ? leaderDocument?.modelFrame : tryOn ? undefined : modelFrame}>
            {/* The DOM loader over the stage stands in while this suspends. */}
            <Suspense fallback={null}>
              {isHouse ? (
                leader && leaderDocument ? (
                  <Garment
                    garmentId={leader.garmentId}
                    overrides={leader.overrides}
                    document={leaderDocument}
                    picking={false}
                  />
                ) : null
              ) : (
                <>
                  <DesignGarment />
                  {children}
                </>
              )}
              <GarmentShownMarker />
            </Suspense>
          </StudioStage>
          <StudioOrbit intro turntable={isHouse} />
          <WebglContextWatcher />
          <GpuPacing />
          {isHouse ? null : <EditRenderProbe />}
          {isHouse ? null : <ClothDropTarget />}
          {isHouse ? null : <ClothTwoFinger />}
        </Canvas>
      </WebglGuard>
      {loaderShown ? <StageLoader label={loaderLabel} /> : null}
      <AtlasStatusNote />
      <PatternDrapeChip />
    </div>
  )
}
