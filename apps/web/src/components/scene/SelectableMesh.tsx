import { Html, Outlines, useCursor } from '@react-three/drei'
import { type ThreeEvent, useThree } from '@react-three/fiber'
import { useEffect, useState, type ReactNode } from 'react'
import type { Mesh } from 'three'

import {
  clothDrag,
  clothPaintActive,
  endClothDrag,
  endClothPaint,
  startClothDrag,
  clothGestureActive,
  startClothPaint,
} from '../../lib/cloth-pointer'
import { followClothDrag } from '../../lib/cloth-drag-follow'
import { snapToCentreLine } from '../../lib/selection-frame'
import { clearSurfaceGuides, showSurfaceGuides } from '../../lib/selection-frame-store'
import { LOCKED_NOTICE, flashNotice } from '../../lib/studio-announcer'
import { useEditorStore } from '../../lib/editor-store'
import { PLACE_TAP_PX, isTapStroke, placementMiss, surfaceGesture } from '../../lib/surface-gesture'
import { clearPlacementMiss, notePlacementMiss } from '../../lib/place-miss'
import { pickTappedLayer } from '../../lib/tap-pick'
import { acceptsPointer } from '../../lib/palm-rejection'
import { claimDrawingPointer, isOtherPointer } from '../../lib/pointer-owner'
import { showsPaintPane } from '../../lib/create-steps'
import { garmentCanPaint, partLabel } from '../../lib/garment-parts'
import {
  type LayerEdit,
  applyLayerEdit,
  hitPlaceableLayer,
  placedType,
} from '../../lib/layer-hit'
import { DEFAULT_PANEL_UV, uvToPanelPoint } from '../../lib/panel-uv'
import type { PanelId } from '../../lib/design-document'
import { SELECTION_COLOR, isOpenClothMesh, meshOutlineVisible } from '../../lib/selection-chrome'

function pointerUv({
  event,
  printUv = false,
}: {
  event: ThreeEvent<PointerEvent | MouseEvent>
  /** Template-built garments print through their own UV set (`uv1`). */
  printUv?: boolean
}) {
  const uv = printUv ? event.uv1 : event.uv

  if (!uv || uv.x < 0 || uv.y < 0) {
    return null
  }

  return { u: uv.x, v: uv.y }
}

/** The cloth a drag follows: every printable mesh in the scene now. */
const clothMeshes = new Set<Mesh>()

/** The stroke on the cloth began by letting go of a picked item (`isTapStroke`). */
let strokeLetsGo = false
/** With Draw on, the item under the stroke's first press: a tap on it picks it (`tap-pick.ts`). */
let strokeTapPick: string | null = null

/**
 * A word waiting to be placed by a tap on the cloth: it goes on when the
 * press lets go without moving (`isPlacementTap`), so a finger that drags
 * turns the garment instead (client clip 3, 11 Dec). The word stays armed.
 */
let pendingPlace: { pointerId: number; x: number; y: number; /** The press's `timeStamp`. */ at: number; panel: PanelId; px: number; py: number } | null = null

/** Places the waiting word if this release was a tap on the spot it was pressed. */
/** Alt (Option) held on the last pointer move: a mark dragged on the cloth places freely, unsnapped. */
let altHeld = false

/**
 * A mark dragged on the cloth, its centre pulled onto the centre front (or
 * centre back) line when near it, with the line drawn on the garment while
 * it holds (`CornerHandles`), as its flat side's drag snaps.
 */
function snapClothEdit(edit: LayerEdit): LayerEdit {
  const layer = useEditorStore.getState().document.layers.find((entry) => entry.id === edit.layerId)
  const panel = edit.panel ?? (layer && 'panel' in layer ? (layer.panel as string) : null)
  const centred = !altHeld && (panel === 'front' || panel === 'back') ? snapToCentreLine({ x: edit.x }) : { x: edit.x, snapped: false }
  showSurfaceGuides(centred.snapped ? { panel, xs: [0.5] } : {})
  return centred.snapped ? { ...edit, x: centred.x } : edit
}

function finishPlacement(event: PointerEvent) {
  const pending = pendingPlace

  if (!pending || pending.pointerId !== event.pointerId) {
    return
  }

  pendingPlace = null

  if (event.type !== 'pointerup' || clothGestureActive()) {
    return
  }

  const state = useEditorStore.getState()
  const word = state.paintTool === 'type' && state.designTool === 'text' ? placedType({ typeDraft: state.typeDraft }) : null

  if (!word) {
    return
  }

  // Timed by the events themselves, when the finger landed and lifted: a
  // slow frame between the two handlers is not a long press (CI's iPad run, 11 Dec).
  const miss = placementMiss({ from: pending, to: { x: event.clientX, y: event.clientY }, elapsedMs: event.timeStamp - pending.at, pointerType: event.pointerType })

  // The word stays armed, and the prompt says why nothing went on (review of #556).
  if (miss) {
    notePlacementMiss({ miss, pointerType: event.pointerType })
    return
  }

  clearPlacementMiss()

  state.setPaintPanel({ paintPanel: pending.panel })
  state.addText({ content: word, panel: pending.panel, x: pending.px, y: pending.py, face: state.textFace, scale: state.textScale })
}

/** Ends the cloth's stroke: a tap on an item picks it, a tap that only let go leaves no dot. */
function finishClothStroke({ cancel, pointerType }: { cancel: boolean; pointerType: string }) {
  const state = useEditorStore.getState()
  const letGo = strokeLetsGo
  const tapPick = strokeTapPick
  strokeLetsGo = false
  strokeTapPick = null
  const tap = isTapStroke({ points: state.activeStroke?.points ?? [] })

  if (cancel) {
    state.cancelStroke({ pointerType })
  } else if (tap && tapPick) {
    pickTappedLayer({ layerId: tapPick })
  } else if (letGo && tap) {
    state.discardStroke()
  } else {
    state.endStroke()
  }
}

export function SelectableMesh({
  name,
  mesh,
  children,
  picking = true,
}: {
  name: string
  mesh: Mesh
  children?: ReactNode
  picking?: boolean
}) {
  const mode = useEditorStore((state) => state.mode)
  const selectedMeshName = useEditorStore((state) => state.selectedMeshName)
  const garmentId = useEditorStore((state) => state.garmentId)
  const createStep = useEditorStore((state) => state.createStep)
  const documentState = useEditorStore((state) => state.document)
  const activeLayerEdit = useEditorStore((state) => state.activeLayerEdit)
  const paintTool = useEditorStore((state) => state.paintTool)
  const designTool = useEditorStore((state) => state.designTool)
  const rotateView = useEditorStore((state) => state.rotateView)
  const orbiting = useEditorStore((state) => state.cameraPreset === 'orbit')
  const typeDraft = useEditorStore((state) => state.typeDraft)
  // Template-built garments carry their own panel rectangles (absent: the tee's).
  const panelUv = useEditorStore((state) => state.document.panelUv)
  const startStroke = useEditorStore((state) => state.startStroke)
  const appendStroke = useEditorStore((state) => state.appendStroke)
  const endStroke = useEditorStore((state) => state.endStroke)
  const cancelStroke = useEditorStore((state) => state.cancelStroke)
  const discardStroke = useEditorStore((state) => state.discardStroke)
  const selectLayer = useEditorStore((state) => state.selectLayer)
  const startLayerEdit = useEditorStore((state) => state.startLayerEdit)
  const endLayerEdit = useEditorStore((state) => state.endLayerEdit)
  const setPaintPanel = useEditorStore((state) => state.setPaintPanel)
  const getThree = useThree((state) => state.get)
  const isSelected = Boolean(
    selectedMeshName &&
      (selectedMeshName === name || name.startsWith(`${selectedMeshName}-`)),
  )
  const selectMesh = useEditorStore((state) => state.selectMesh)
  const capturingAngles = useEditorStore((state) => state.capturingAngles)
  const [hovered, setHovered] = useState(false)
  const paintable = garmentCanPaint({ garmentId })
  // A paintable garment is edited only on the Design step; on the others a
  // drag on it turns the view instead of adding ink.
  const canPick = picking && mode === 'design' && (!paintable || showsPaintPane({ step: createStep }))
  const canPaint = canPick && paintable
  const showCaption = canPick && hovered && !name.includes('-') && !canPaint
  const liveDocument = applyLayerEdit({
    document: documentState,
    edit: activeLayerEdit,
  })

  /**
   * A tap on the garment brings its side forward in the flat view, whatever
   * tool is up. The camera stays, since the side is already in view, and the
   * press is left alone: a drag or a two-finger turn never counts, and
   * drawing, placing and dragging pick their side on the press itself.
   */
  function bringSideForward(event: ThreeEvent<MouseEvent>) {
    const nearest = event.intersections.find((hit) => clothMeshes.has(hit.object as Mesh))

    // The ray goes on through the garment: only the cloth in front was tapped.
    if (event.delta > PLACE_TAP_PX || clothGestureActive() || nearest?.object !== mesh) {
      return
    }

    const uv = pointerUv({ event, printUv: Boolean(panelUv) })
    const point = uv ? uvToPanelPoint({ u: uv.u, v: uv.v, rects: panelUv }) : null

    if (point && useEditorStore.getState().paintPanel !== point.panel) {
      setPaintPanel({ paintPanel: point.panel })
    }
  }

  useCursor(canPick && hovered)

  useEffect(() => {
    if (!canPaint) {
      return
    }

    clothMeshes.add(mesh)

    return () => {
      clothMeshes.delete(mesh)
    }
  }, [canPaint, mesh])

  useEffect(() => {
    if (!canPaint) {
      return
    }

    function finishClothPointer(event: PointerEvent) {
      finishPlacement(event)

      if (isOtherPointer({ pointerId: event.pointerId })) {
        return
      }

      if (endClothDrag()) {
        clearSurfaceGuides()
        endLayerEdit()
      }

      if (endClothPaint()) {
        // A tap that only let go of what was picked leaves no dot (`surface-gesture.ts`).
        finishClothStroke({ cancel: event.type === 'pointercancel', pointerType: event.pointerType })
      }
    }

    // R3F hears pointers passively, so its handlers can't hold the page
    // still ("Unable to preventDefault inside passive event listener"):
    // this listener does, while the cloth is being drawn on or a mark dragged.
    function holdPage(event: PointerEvent) {
      altHeld = event.altKey

      if (!isOtherPointer({ pointerId: event.pointerId }) && (clothPaintActive() || clothDrag())) {
        event.preventDefault()
      }
    }

    const element = getThree().gl.domElement
    // Losing capture ends the drag as a lift does (the canvas went away).
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const

    for (const type of ends) {
      window.addEventListener(type, finishClothPointer)
    }

    element.addEventListener('pointerdown', holdPage, { passive: false })
    element.addEventListener('pointermove', holdPage, { passive: false })

    return () => {
      for (const type of ends) {
        window.removeEventListener(type, finishClothPointer)
      }

      element.removeEventListener('pointerdown', holdPage)
      element.removeEventListener('pointermove', holdPage)
    }
  }, [canPaint, cancelStroke, discardStroke, endLayerEdit, endStroke, getThree])

  return (
    <primitive
      object={mesh}
      name={name}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        if (!canPick) {
          return
        }

        if (canPaint) {
          bringSideForward(event)
          return
        }

        event.stopPropagation()
        selectMesh({ selectedMeshName: name.split('-')[0] ?? name })
      }}
      onPointerDown={(event: ThreeEvent<PointerEvent>) => {
        // A resting palm never paints the cloth once a pen has drawn.
        if (!canPaint || !acceptsPointer({ pointerType: event.nativeEvent.pointerType })) {
          return
        }

        const uv = pointerUv({ event, printUv: Boolean(panelUv) })

        if (!uv) {
          return
        }

        const point = uvToPanelPoint({ u: uv.u, v: uv.v, rects: panelUv })

        if (!point) {
          return
        }

        const word = paintTool === 'type' && designTool === 'text' ? placedType({ typeDraft }) : null
        const top = hitPlaceableLayer({
          document: liveDocument,
          panel: point.panel,
          x: point.x,
          y: point.y,
          withLocked: true,
        })
        const locked = top && top.kind !== 'pattern' && top.locked ? top : null
        const hit = locked ? null : top
        const gesture = surfaceGesture({
          designTool,
          wordArmed: Boolean(word),
          hitsLayer: Boolean(top),
          rotatingView: rotateView,
          orbiting,
          pointerType: event.nativeEvent.pointerType,
        })

        // Not inking, placing or dragging: leave the press to the orbit so
        // the garment turns instead of collecting stray ink.
        if (gesture === 'none') {
          return
        }

        // The second finger of a pinch or two-finger turn lands here too:
        // the gesture already dropped the first finger's line, so this press
        // must not start another one (a turn left a stroke behind on phones).
        if (clothGestureActive()) {
          return
        }

        // A locked item is selected, says why it stays put, and never takes
        // ink; the press is left to the orbit (W3).
        if (locked) {
          selectLayer({ selectedLayerId: locked.id })
          flashNotice({ message: LOCKED_NOTICE })
          return
        }

        if (gesture === 'place-text' && word) {
          // Placed on release, if this press turns out to be a tap; a drag
          // turns the garment. Only the nearest cloth takes it, not one behind.
          event.stopPropagation()
          clearPlacementMiss()
          pendingPlace = {
            pointerId: event.nativeEvent.pointerId,
            x: event.nativeEvent.clientX,
            y: event.nativeEvent.clientY,
            at: event.nativeEvent.timeStamp,
            panel: point.panel,
            px: point.x,
            py: point.y,
          }
          return
        }

        // The page is held still by `holdPage`: R3F's own listener is passive.
        event.stopPropagation()

        if (
          !claimDrawingPointer({
            pointerId: event.nativeEvent.pointerId,
            pointerType: event.nativeEvent.pointerType,
          })
        ) {
          return
        }

        setPaintPanel({ paintPanel: point.panel })

        if (gesture === 'drag-layer' && hit) {
          selectLayer({ selectedLayerId: hit.id })
          startClothDrag({
            drag: {
              layerId: hit.id,
              panel: hit.panel,
              originX: point.x,
              originY: point.y,
              startX: hit.x,
              startY: hit.y,
              startScale: hit.scale,
              startRotation: hit.rotation,
            },
          })
          startLayerEdit({
            edit: {
              layerId: hit.id,
              x: hit.x,
              y: hit.y,
              scale: hit.scale,
              rotation: hit.rotation,
            },
          })
          followClothDrag({
            pointerId: event.nativeEvent.pointerId,
            element: getThree().gl.domElement,
            camera: () => getThree().camera,
            meshes: () => [...clothMeshes],
            rects: () => useEditorStore.getState().document.panelUv ?? DEFAULT_PANEL_UV,
            printUv: Boolean(panelUv),
            start: event,
            // An undo or redo mid-drag ended the edit: the drag ends with it.
            alive: (drag) => useEditorStore.getState().activeLayerEdit?.layerId === drag.layerId,
            onEdit: (edit) => useEditorStore.getState().moveLayerEdit({ edit: snapClothEdit(edit) }),
          })
          return
        }

        // Drawing lets go of what was picked, as clicking away does, and
        // still draws: the first stroke after placing something used to only
        // let go of it (audit, 10 Dec). A tap that only lets go leaves no dot.
        strokeLetsGo = Boolean(useEditorStore.getState().selectedLayerId)
        strokeTapPick = designTool === 'draw' && hit ? hit.id : null

        if (strokeLetsGo) {
          selectLayer({ selectedLayerId: null })
        }

        startClothPaint()
        startStroke({
          panel: point.panel,
          point: { x: point.x, y: point.y },
          pressure:
            event.nativeEvent.pressure > 0 &&
            event.nativeEvent.pointerType !== 'mouse'
              ? event.nativeEvent.pressure
              : undefined,
        })
      }}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        if (
          !canPaint ||
          !acceptsPointer({ pointerType: event.nativeEvent.pointerType }) ||
          isOtherPointer({ pointerId: event.nativeEvent.pointerId })
        ) {
          return
        }

        // A drag is followed from the window (`followClothDrag`), on the cloth or off it.
        if (clothDrag()) {
          event.stopPropagation()
          return
        }

        const uv = pointerUv({ event, printUv: Boolean(panelUv) })

        if (!uv) {
          return
        }

        if (!clothPaintActive() || event.buttons === 0) {
          return
        }

        const point = uvToPanelPoint({ u: uv.u, v: uv.v, rects: panelUv })

        if (!point) {
          return
        }

        event.stopPropagation()
        appendStroke({
          point: { x: point.x, y: point.y },
          pressure:
            event.nativeEvent.pressure > 0 &&
            event.nativeEvent.pointerType !== 'mouse'
              ? event.nativeEvent.pressure
              : undefined,
        })
      }}
      onPointerUp={(event: ThreeEvent<PointerEvent>) => {
        if (!canPaint || isOtherPointer({ pointerId: event.nativeEvent.pointerId })) {
          return
        }

        if (endClothDrag()) {
          clearSurfaceGuides()
          endLayerEdit()
          return
        }

        if (endClothPaint()) {
          finishClothStroke({ cancel: false, pointerType: event.nativeEvent.pointerType })
        }
      }}
      onPointerCancel={(event: ThreeEvent<PointerEvent>) => {
        if (!canPaint || isOtherPointer({ pointerId: event.nativeEvent.pointerId })) {
          return
        }

        if (endClothDrag()) {
          clearSurfaceGuides()
          endLayerEdit()
        }

        if (endClothPaint()) {
          cancelStroke({ pointerType: event.nativeEvent.pointerType })
        }
      }}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        if (!canPick) {
          return
        }

        event.stopPropagation()
        setHovered(true)
      }}
      onPointerOut={() => {
        setHovered(false)
      }}
    >
      {meshOutlineVisible({ canPick, isSelected, hovered, capturingAngles, openCloth: isOpenClothMesh({ name, printUv: Boolean(mesh.geometry.getAttribute('uv1')) }) }) ? (
        <Outlines color={SELECTION_COLOR} thickness={isSelected ? 0.006 : 0.003} />
      ) : null}
      {showCaption ? (
        <Html center distanceFactor={4} style={{ pointerEvents: 'none' }}>
          <p className="-translate-y-10 font-body text-xs tracking-[0.08em] text-brass uppercase">
            {partLabel({ meshName: name })}
          </p>
        </Html>
      ) : null}
      {children}
    </primitive>
  )
}
