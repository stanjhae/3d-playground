import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'
import type { ThreeEvent } from '@react-three/fiber'
import type { Group } from 'three'

import { DrapeCancelled } from '../../lib/cloth/cloth-client'
import { sharedDrapeClient } from '../../lib/cloth/shared-drape'
import type { DrapedMesh } from '../../lib/cloth/drape-job'
import type { DesignDocument } from '../../lib/design-document'
import type { MaterialOverride } from '../../lib/design-schema'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { shapesFromScene, usePanelShapes } from '../../lib/panel-shape'
import { buildPatternScene, disposePatternScene, patternSeat } from '../../lib/pattern/pattern-scene'
import { withoutBands, withoutTrims } from '../../lib/pattern/trims'
import { STRAIN_MAP, TRIMS } from '../../lib/studio-flags'
import { usePatternDrape } from '../../lib/pattern-drape-status'
import { DRAPE_ENGINE_VERSION, SOLVER_VERSION } from '../../lib/cloth/solver'
import { useEditorStore } from '../../lib/editor-store'
import { fetchStoredMesh, storeMesh } from '../../lib/pattern/mesh-sync'
import { resolveTemplate } from '../../lib/template-manifest'
import { SeatedForm } from './Garment'
import { PatternOverlays } from './PatternOverlays'
import { PatternTrims, TrimWarmup } from './PatternTrims'
import { usePatternLink } from '../../lib/pattern/pattern-link'
import { usePatternTrimPick } from '../../lib/pattern/trim-resize-3d'
import { usePatternTrimTools } from '../../lib/pattern/trim-tools-store'
import { pieceAtVertex } from '../../lib/pattern/pattern-link-mesh'

// Where a piece being placed starts its drape (pattern build); only with its flag on.
// Reads the env var directly so a build with the flag off drops the chunk.
const PlacementGhost = import.meta.env.VITE_FLP_PATTERN_BUILD === 'true' ? retryableLazy(() => import('./PlacementGhost')) : null
// Corner handles on the drape for the Pattern editor's picked pocket or button.
const PatternResizeHandles = retryableLazy(() => import('./PatternResizeHandles'))

/** A drape left alone this long is stored, so the next visit loads it instead of draping. */
const STORE_AFTER_MS = 30_000

/**
 * A garment in Pattern mode: its pieces draped in the cloth worker, then
 * dressed like any model (base colour, fabric, prints through `uv1`). Until
 * the first drape lands, `fallback` (the template's own model) stands in;
 * after that the last drape stays up while a new one runs.
 */
export default function PatternGarment({
  inkDocument,
  overrides,
  picking,
  fallback,
}: {
  inkDocument: DesignDocument & { pattern: NonNullable<DesignDocument['pattern']> }
  overrides: MaterialOverride[]
  picking: boolean
  fallback: ReactNode
}) {
  const render = inkDocument.pattern
  // Without the trims flag a pattern drapes as if it had none (they stay stored).
  // Ribbed cuffs and hem band are swept onto the drape afterwards: they never drape again.
  const draped = useMemo(() => (TRIMS ? withoutBands(render.pattern) : withoutTrims(render.pattern)), [render.pattern])
  // The render document is rebuilt on every edit; only a pattern change re-drapes.
  const patternKey = useMemo(() => JSON.stringify(draped), [draped])
  const [shown, setShown] = useState<{ mesh: DrapedMesh; pattern: CanonicalPattern } | null>(null)
  const mesh = shown?.mesh ?? null

  // A saved design's stored drape comes first; the studio drapes only what
  // it hasn't seen, and stores a drape that's been left alone a while.
  const cloudDesign = useEditorStore((state) => (picking ? state.cloud?.designId ?? null : null))

  useEffect(() => {
    let live = true
    let storeTimer: ReturnType<typeof setTimeout> | null = null
    const pattern = JSON.parse(patternKey) as CanonicalPattern
    const drapes = sharedDrapeClient()

    const show = (draped: DrapedMesh) => {
      // The pattern it was draped from, so its trims are dressed on the right cloth.
      setShown({ mesh: draped, pattern })
      usePatternDrape.setState({ state: 'ready', progress: 1 })
    }

    void (async () => {
      const hit = await drapes.cached({ pattern })

      if (!live) {
        return
      }

      if (hit) {
        show(hit)
        return
      }

      if (cloudDesign) {
        usePatternDrape.setState({ state: 'draping', progress: 0 })
        const stored = await fetchStoredMesh({ pattern, solverVersion: SOLVER_VERSION, engineVersion: DRAPE_ENGINE_VERSION })

        if (!live) {
          return
        }

        if (stored) {
          // Its folds' shading is baked again on load, off the main thread (it isn't stored).
          const baked = await drapes.withOcclusion({ mesh: stored })

          if (!live) {
            return
          }

          await drapes.remember({ pattern, mesh: baked })
          show(baked)
          return
        }
      }

      usePatternDrape.setState((state) => ({ state: 'draping', progress: 0, runs: state.runs + 1 }))

      try {
        const draped = await drapes.drape({ pattern, onProgress: (progress) => live && usePatternDrape.setState({ progress }) })

        if (!live) {
          return
        }

        show(draped)

        if (cloudDesign) {
          storeTimer = setTimeout(() => void storeMesh({ pattern, mesh: draped }), STORE_AFTER_MS)
        }
      } catch (error) {
        if (live && !(error instanceof DrapeCancelled)) {
          usePatternDrape.setState({ state: 'failed', progress: 0 })
        }
      }
    })()

    return () => {
      live = false

      if (storeTimer) {
        clearTimeout(storeTimer)
      }
    }
  }, [cloudDesign, patternKey])

  useEffect(() => () => usePatternDrape.setState({ state: 'idle', progress: 0 }), [])

  const panelUv = inkDocument.panelUv
  const scene = useMemo(() => {
    if (!mesh || !panelUv) {
      return null
    }

    const { pattern } = render
    const resolved = resolveTemplate({ id: pattern.basis.templateId, version: pattern.basis.templateVersion })
    const color = resolved.ok ? resolved.manifest.material.color : '#ffffff'
    return buildPatternScene({ mesh, render, panelUv, color })
  }, [mesh, panelUv, render])

  // Each drape builds a new cloth; free the last one once it's off screen.
  // `SeatedForm` clones the scene but shares its geometry, and disposes only
  // its own cloned materials.
  useEffect(() => {
    if (!scene) {
      return
    }

    return () => disposePatternScene({ scene })
  }, [scene])

  // The flat sides shade what falls off each piece: the draped pattern's own shapes.
  useEffect(() => {
    if (!picking || !scene || !panelUv) {
      return
    }

    usePanelShapes.getState().setShapes({ src: `pattern:${patternKey.length}:${hashString(patternKey)}`, shapes: shapesFromScene({ scene, panelUv }) })
  }, [panelUv, patternKey, picking, scene])

  // Trims dress the drape they were draped with: a newer pattern's wait for its own drape.
  const bandsKey = JSON.stringify({ cuffs: render.pattern.trims?.cuffs, hem: render.pattern.trims?.hem })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- by value: the render document is new at every edit
  const bands = useMemo(() => (render.pattern.trims?.cuffs || render.pattern.trims?.hem ? { cuffs: render.pattern.trims.cuffs, hem: render.pattern.trims.hem } : null), [bandsKey])
  const trimmed = TRIMS && shown && (shown.pattern.trims || bands) ? shown : null
  const seat = useMemo(() => patternSeat({ pattern: render.pattern }), [render.pattern])
  // Trims are cut from the garment's cloth: its base colour, as `SeatedForm` paints the body.
  const trimColor = useMemo(() => {
    const body = overrides.findLast((override) => override.meshName === 'body')?.color
    const resolved = resolveTemplate({ id: render.pattern.basis.templateId, version: render.pattern.basis.templateVersion })
    return body ?? (resolved.ok ? resolved.manifest.material.color : '#ffffff')
  }, [overrides, render.pattern])

  // Pattern mode's own views (strain map, the editor's link), in the studio only and never in a still.
  const clothRef = useRef<Group>(null)
  const capturing = useEditorStore((state) => state.capturingAngles)
  // Sewing pattern & pockets is open (its tool is `trims`): a picked pocket takes handles; with the pieces open, a tap picks a piece.
  const sewing = useEditorStore((state) => picking && !capturing && state.createStep === 'design' && state.designTool === 'trims')
  const sheetOpen = usePatternTrimTools((state) => state.sheet !== 'closed')
  const editing = sewing && sheetOpen
  const studioView = picking && !capturing
  // A pocket or button picked in the Pattern editor takes corner handles on the drape, as on a ready-made garment.
  const trimPicked = usePatternTrimPick((state) => state.id !== null)

  // A tap on the cloth while the pattern editor is up picks its piece there.
  const onTap = (event: ThreeEvent<MouseEvent>) => {
    // A drag that orbits the camera isn't a tap.
    if (!editing || !shown || event.delta > 6 || event.object.name !== 'body-pattern' || !event.face) {
      return
    }

    const pieceId = pieceAtVertex({ mesh: shown.mesh, pattern: shown.pattern, vertex: event.face.a })

    if (pieceId) {
      event.stopPropagation()
      usePatternLink.getState().tap(pieceId)
    }
  }

  if (!scene) {
    return <>{fallback}</>
  }

  return (
    <>
      <group ref={clothRef} onClick={editing ? onTap : undefined}>
        <SeatedForm scene={scene} inkDocument={inkDocument} overrides={overrides} picking={picking} />
      </group>
      {shown && studioView ? <PatternOverlays root={clothRef} mesh={shown.mesh} pattern={shown.pattern} strain={STRAIN_MAP} linked={editing} /> : null}
      {trimmed ? <PatternTrims mesh={trimmed.mesh} pattern={trimmed.pattern} seat={seat} color={trimColor} studio={picking} bands={bands} /> : null}
      {TRIMS && picking ? <TrimWarmup color={trimColor} /> : null}
      {TRIMS && trimmed && sewing && trimPicked ? (
        <ToolSuspense quiet>
          <PatternResizeHandles mesh={trimmed.mesh} pattern={trimmed.pattern} seat={seat} />
        </ToolSuspense>
      ) : null}
      {PlacementGhost && picking ? (
        <ToolSuspense quiet>
          <PlacementGhost pattern={render.pattern} seat={seat} />
        </ToolSuspense>
      ) : null}
    </>
  )
}

/** A short, stable tag for a string (FNV-1a), for cache keys. */
function hashString(text: string) {
  let hash = 0x811c9dc5

  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(36)
}
