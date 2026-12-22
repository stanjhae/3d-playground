import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, useState } from 'react'
import type { Matrix4, Mesh, Object3D } from 'three'

import type { DesignDocument } from '../../lib/design-document'
import { activeTemplate, useEditorStore } from '../../lib/editor-store'
import { type PlaceableLayer, applyLayerEdit, layerCornerPoints, layerStretches, scaleLayerByRatio } from '../../lib/layer-hit'
import { DEFAULT_PANEL_UV } from '../../lib/panel-uv'
import { usePrintUnit } from '../../lib/print-units'
import { legibilityNote, letterHeightCm, panelPrintSize, smallestLegibleTextScale } from '../../lib/print-resolution'
import { scaleLayerFree, stretchLayerByRatio } from '../../lib/resize-3d'
import { announce } from '../../lib/studio-announcer'
import { type GarmentTrims, type PlacedTrim, editTrims, fallbackPanelScale, fittingWords, isFitting, isPocket, placedTrims, resizeTrimFromCorner, trimCornerPoints, trimName, type TrimEdit } from '../../lib/trims/garment-trims'
import { useGarmentTrimView, useTrimPlacing, useTrimPreview } from '../../lib/trims/trim-view'
import { snapTurn, turnDegrees } from '../../lib/selection-frame'
import { clearSurfaceGuides, showSurfaceGuides } from '../../lib/selection-frame-store'
import { CornerHandles, type CornerDrag, type HandleTarget, ROTATE_HANDLE } from './CornerHandles'
import { buildSurface } from './garment-surface'

/** The selected image, word or upload a corner can resize, if any. */
function resizableLayer({ document, layerId }: { document: DesignDocument; layerId: string | null }) {
  const layer = layerId ? document.layers.find((entry) => entry.id === layerId) : undefined

  if (!layer || !layer.visible || (layer.kind !== 'graphic' && layer.kind !== 'text') || layer.locked) {
    return null
  }

  return layer as PlaceableLayer
}

/** The trim picked in the Trims tool, if it is a pocket or a button. */
function pickedTrim({ trims, id }: { trims: GarmentTrims | undefined; id: string | null }) {
  return id ? (placedTrims(trims).find((entry) => entry.id === id) ?? null) : null
}

/**
 * The studio's corner handles on the 3D garment (`CornerHandles`): on the
 * selected image, word or upload, or in the Trims tool on the picked
 * pocket or button. A corner drag is the flat side's own edit: an item
 * scales about its centre with its proportions (`scaleLayerByRatio`, the
 * maths of `scaleCorner`), a trim about its opposite corner
 * (`resizeTrimFromCorner`, shared with `TrimsOverlay`). It shows live and
 * lands as one undo step when the finger lifts. A word stops at its
 * smallest legible size, as the Size slider does.
 */
export default function StudioResizeHandles({
  root,
  meshes,
  toGarment,
  inkDocument,
}: {
  root: Object3D
  meshes: readonly Mesh[]
  toGarment: readonly Matrix4[]
  inkDocument: DesignDocument
}) {
  const document = useEditorStore((state) => state.document)
  const activeLayerEdit = useEditorStore((state) => state.activeLayerEdit)
  const selectedLayerId = useEditorStore((state) => state.selectedLayerId)
  const selectedTrimId = useEditorStore((state) => state.selectedTrimId)
  const trimsTool = useEditorStore((state) => state.designTool === 'trims')
  const capturing = useEditorStore((state) => state.capturingAngles)
  // With a trim waiting to be placed, a tap on the garment places it: no handle stands in its way.
  const placingTrim = useTrimPlacing((state) => state.kind !== null)
  const preview = useTrimPreview((state) => state.trims)
  const scales = useGarmentTrimView((state) => state.scales)

  // The shape and the try-on fit swap the cloth's geometry: the surface follows, as the trims' does.
  const [geometryKey, setGeometryKey] = useState(() => meshes.map((mesh) => mesh.geometry.uuid).join())
  useFrame(() => {
    const key = meshes.map((mesh) => mesh.geometry.uuid).join()

    if (key !== geometryKey) {
      setGeometryKey(key)
    }
  })
  const rectsKey = JSON.stringify(inkDocument.panelUv ?? null)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `rectsKey` stands for the rects' values
  const rects = useMemo(() => inkDocument.panelUv ?? DEFAULT_PANEL_UV, [rectsKey])
  const printUv = inkDocument.panelUv ? 'uv1' : 'uv'
  const surface = useMemo(
    () => buildSurface({ meshes, toGarment, rects, printUv, bare: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `geometryKey` stands for the meshes' geometry
    [geometryKey, meshes, printUv, rects, toGarment],
  )

  const scaleOf = (panel: string) => scales[panel] ?? surface.map.scale(panel) ?? fallbackPanelScale({ aspect: 6 / 7 })
  const trim = trimsTool ? pickedTrim({ trims: preview ?? document.trims, id: selectedTrimId }) : null
  const layer = trimsTool ? null : resizableLayer({ document: applyLayerEdit({ document, edit: activeLayerEdit }), layerId: selectedLayerId })

  let target: HandleTarget | null = null

  if (capturing || placingTrim) {
    target = null
  } else if (trim) {
    // Shift frees a pocket's corner, as on its flat side (`TrimsOverlay`); a button stays round.
    target = { key: `trim:${trim.id}`, panel: trim.panel, centre: { x: trim.x, y: trim.y }, corners: trimCornerPoints({ entry: trim, scale: scaleOf(trim.panel) }), pivot: 'opposite', free: isPocket(trim) }
  } else if (layer) {
    // A word or an image stretches: side handles and Shift on a corner, as on its flat side (`PaintCanvas`).
    const stretches = layerStretches({ layer })
    // …and turns by the handle on its stalk, as on its flat side.
    target = { key: `layer:${layer.id}`, panel: layer.panel, centre: { x: layer.x, y: layer.y }, corners: layerCornerPoints({ layer }), pivot: 'centre', edges: stretches, free: stretches, rotates: true }
  }

  // What the drag started from, and its last edit.
  const held = useRef<
    | { kind: 'layer'; layer: PlaceableLayer; least?: number }
    | { kind: 'trim'; entry: PlacedTrim; trims: GarmentTrims | undefined; corner: number; last: TrimEdit | null }
    | null
  >(null)

  function onBegin(corner: number) {
    const state = useEditorStore.getState()

    if (trim) {
      const stored = pickedTrim({ trims: state.document.trims, id: trim.id })
      held.current = stored ? { kind: 'trim', entry: stored, trims: state.document.trims, corner, last: null } : null
      return
    }

    const stored = resizableLayer({ document: state.document, layerId: state.selectedLayerId })

    if (!stored) {
      held.current = null
      return
    }

    const least =
      stored.kind === 'text'
        ? smallestLegibleTextScale({ layer: stored, panelSize: panelPrintSize({ template: activeTemplate(), panel: stored.panel, panelAspect: stored.surface?.panelAspect }) })
        : undefined
    held.current = { kind: 'layer', layer: stored, least }
    state.startLayerEdit({ edit: { layerId: stored.id, x: stored.x, y: stored.y, scale: stored.scale, rotation: stored.rotation, ...(stored.kind !== 'pattern' && stored.scaleY !== undefined ? { scaleY: stored.scaleY } : {}) } })
  }

  function onDrag({ corner, ratio, free, edge, turn, snap = true }: CornerDrag) {
    const drag = held.current

    // The rotate handle: the flat side's turn, snapping gently at every 45° unless Alt is held.
    if (drag?.kind === 'layer' && corner === ROTATE_HANDLE && turn !== undefined) {
      const loose = drag.layer.rotation + turn
      const snapped = snap ? snapTurn({ rotation: loose }) : { rotation: loose, snapped: null }
      showSurfaceGuides({ panel: drag.layer.panel, turn: turnDegrees(snapped.rotation), turnSnapped: snapped.snapped !== null })
      const { layer: start } = drag
      useEditorStore.getState().moveLayerEdit({
        edit: { layerId: start.id, x: start.x, y: start.y, scale: start.scale, rotation: snapped.rotation, ...(start.kind !== 'pattern' && start.scaleY !== undefined ? { scaleY: start.scaleY } : {}) },
      })
      return
    }

    if (drag?.kind === 'layer') {
      const edit = edge
        ? stretchLayerByRatio({ layer: drag.layer, edge, ratio })
        : free
          ? scaleLayerFree({ layer: drag.layer, ratioX: free.x, ratioY: free.y, least: drag.least })
          : scaleLayerByRatio({ layer: drag.layer, ratio, least: drag.least })
      useEditorStore.getState().moveLayerEdit({ edit: { layerId: drag.layer.id, ...edit } })
    } else if (drag?.kind === 'trim') {
      const edit = resizeTrimFromCorner({ entry: drag.entry, corner: drag.corner, ...(free && isPocket(drag.entry) ? { ratio: free.x, ratioY: free.y } : { ratio }), scale: scaleOf(drag.entry.panel) })
      const result = editTrims({ trims: drag.trims, edit })

      if (result.ok) {
        drag.last = edit
        useTrimPreview.setState({ trims: result.trims ?? null })
      }
    }
  }

  function onEnd({ cancelled }: { cancelled: boolean }) {
    const drag = held.current
    held.current = null
    clearSurfaceGuides()
    const state = useEditorStore.getState()

    if (drag?.kind === 'layer') {
      if (cancelled && state.activeLayerEdit?.layerId === drag.layer.id) {
        const { layer: start } = drag
        state.moveLayerEdit({ edit: { layerId: start.id, x: start.x, y: start.y, scale: start.scale, rotation: start.rotation, ...(start.kind !== 'pattern' && start.scaleY !== undefined ? { scaleY: start.scaleY } : {}) } })
      }

      state.endLayerEdit()
      const now = useEditorStore.getState().document.layers.find((entry) => entry.id === drag.layer.id)

      if (!cancelled && now && now.kind === 'text') {
        const panelSize = panelPrintSize({ template: activeTemplate(), panel: now.panel, panelAspect: now.surface?.panelAspect })
        const note = legibilityNote({ letterCm: letterHeightCm({ layer: now as PlaceableLayer, panelSize }), unit: usePrintUnit.getState().unit })

        if (note) {
          announce({ message: note })
        }
      }

      return
    }

    if (drag?.kind === 'trim') {
      useTrimPreview.setState({ trims: null })

      if (cancelled || !drag.last) {
        return
      }

      const result = state.editGarmentTrims({ edit: drag.last })
      const name = trimName({ trims: state.document.trims, id: drag.entry.id })
      const after = pickedTrim({ trims: useEditorStore.getState().document.trims, id: drag.entry.id })
      const size = after ? (isFitting(after) ? fittingWords(after) : 'w' in after ? `${(after.w / 10).toFixed(1)} by ${(after.h / 10).toFixed(1)} cm` : `${(after.size / 10).toFixed(1)} cm across`) : ''
      announce({ message: result.ok ? `${name} ${size}.` : result.reason })
    }
  }

  return <CornerHandles map={surface.map} frame={root} target={target} onBegin={onBegin} onDrag={onDrag} onEnd={onEnd} />
}

// Colour blend areas' 3D handles load with these: one lazy chunk for the studio's handles, not two.
export { default as BlendPointHandles } from './BlendPointHandles'
