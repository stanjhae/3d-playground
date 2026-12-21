import {
  createRef,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { useTouchFirst } from '../../lib/viewport'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'
import { forgetFailedModel } from '../scene/forget-failed-model'

import { documentHasInk } from '../../lib/design-document'
import { trackAssumption } from '../../lib/assumption-events'
import type { DesignDocument, PanelId, Stroke } from '../../lib/design-document'
import { type DesignTool, groupMemberIds, liveStrokeLayerId, useEditorStore, useSelectionIds } from '../../lib/editor-store'
import { marqueeHits, shiftMoves, unionBounds } from '../../lib/multi-select'
import { isTapStroke, surfaceGesture } from '../../lib/surface-gesture'
import { pickTappedLayer } from '../../lib/tap-pick'
import { OFF_GARMENT, panelOutline, panelShapeMask } from '../../lib/panel-shape'
import { type SideShapeState, useLoadSideShapes, useSideShape } from '../../lib/side-shapes'
import { PanelShapeLoader } from './PanelShapeLoader'
import { GRAPHIC_DROP_EVENT, type GraphicDropDetail, carriesGraphic, carriesUpload, droppedGraphic, droppedUpload } from '../../lib/graphic-drag'
import { type PanelGuides, panelGuides } from '../../lib/panel-guides'
import { SNAP_PIXELS, type SnapGuide, snapMove, snapTargets } from '../../lib/panel-snap'
import {
  FRAME_CORNERS,
  FRAME_CORNER_DOT_PX,
  FRAME_EDGE_DOT_PX,
  FRAME_ROTATE_DOT_PX,
  FRAME_STALK_PX,
  type FrameHandle,
  type FramePoints,
  framePoints,
  hitFrame,
  snapTurn,
} from '../../lib/selection-frame'
import { acceptsPointer } from '../../lib/palm-rejection'
import { claimDrawingPointer, isOtherPointer } from '../../lib/pointer-owner'
import { type Point, pinchedPlacement, twoFingerChange } from '../../lib/two-finger'
import { garmentPanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { useLayerImages } from '../../lib/layer-images'
import {
  applyLayerEdit,
  canvasLayerFrame,
  panelTrueAspect,
  hitPlaceableLayer,
  isBaseFill,
  movableOnSurface,
  isEdgeHandle,
  ROTATE_CURSOR,
  dragReadout,
  layerCornerPoints,
  layerStretches,
  scaleCorner,
  stretchEdge,
  placedType,
  wordEditShouldCommit,
  wordEditorWidth,
  type LayerHandle,
  type PlaceableLayer,
} from '../../lib/layer-hit'
import { paintSurfacePanels } from '../../lib/paint-layout'
import { createLiveAtlas } from '../../lib/paint-atlas'
import { SELECTION_COLOR } from '../../lib/selection-chrome'
import { ACTIVE_OUTLINE_COLOR, OUTLINE_COLOR, OUTLINE_GROUND, outlineViewDocument } from '../../lib/outline-view'
import { useTextFacesVersion } from '../../lib/text-faces'
import { atlasSourceRect } from '../../lib/panel-uv'
import { clothColorOf } from '../../lib/cloth-color'
import { cn } from '../../lib/cn'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { LayoutGrid, Maximize2, Minus, Plus, Square } from 'lucide-react'
import { placementVoice } from '../../lib/placement-voice'
import { describeSide } from '../../lib/scene-description'
import { LOCKED_NOTICE, announce, flashNotice } from '../../lib/studio-announcer'
import { PanelShapeIcon } from './PanelShapeIcon'
import { SelectionToolbar } from './SelectionToolbar'
import { MultiSelectionToolbar } from './MultiSelectionToolbar'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { useStudioWide } from '../../lib/viewport'
import { useStudioMode } from '../../lib/studio-mode'
import { RadioGroup } from '../ui/RadioGroup'
import { CANONICAL_LIMITS } from '../../lib/canonical-document'
import { TEXT_MAX_LINES, tidyTextContent } from '../../lib/text-style'
import {
  type FramePoint,
  type PanelView,
  canvasResolution,
  panBy,
  panelViewOf,
  pinchView,
  spaceStartsPan,
  stepZoom,
  usePanelViews,
  wheelZoom,
  zoomAt,
  zoomLabel,
} from '../../lib/panel-zoom'

/** Older templates draw every panel at 6:7; `@3` at each region's own shape. */
// Trims anywhere on each side (`VITE_FLP_TRIMS` builds only; its chunk loads with the first side).
const TrimsOverlay = import.meta.env.VITE_FLP_TRIMS === 'true' ? retryableLazy(() => import('../trims/TrimsOverlay')) : null

const DEFAULT_PANEL_ASPECT = 6 / 7
/** The garment's outline on a 2D side, in canvas pixels. */
const OUTLINE_WIDTH = 2

/** The stroke on a panel began by letting go of a picked item (`isTapStroke`); one pointer draws at a time. */
let panelStrokeLetsGo = false
/** With Draw on, the item under the stroke's first press: a tap on it picks it (`tap-pick.ts`). */
let panelTapPick: string | null = null

function panelCanvasSize({ aspect }: { aspect: number }) {
  if (aspect === DEFAULT_PANEL_ASPECT) {
    return { width: 360, height: 420 }
  }

  return aspect < 1
    ? { width: Math.round(560 * aspect), height: 560 }
    : { width: 560, height: Math.round(560 / aspect) }
}
/** Centres each panel at the canvas's 6:7 aspect, however its cell is shaped. */
const PANEL_FRAME_CLASS = 'grid min-h-0 flex-1 place-items-center [container-type:size]'

/** Two fingers resizing and turning a mark, or a pinch over whose fingers are still down. */
type PinchState =
  | { kind: 'pinch'; start: [Point, Point]; layerId: string; x: number; y: number; scale: number; rotation: number }
  /** Two fingers on the panel with no mark of its selected: they zoom and pan the view. */
  | { kind: 'view'; start: [Point, Point]; view: PanelView }
  | { kind: 'spent' }

type DragState = {
  handle: LayerHandle
  /** The frame handle pressed (a corner tells which of the four), for the readout and the hover. */
  frameHandle?: FrameHandle
  originX: number
  originY: number
  startX: number
  startY: number
  startScale: number
  startRotation: number
  moved: boolean
  layerKind: PlaceableLayer['kind']
  panel: PanelId
  /** The layer as it was at pointer-down, which corner and edge drags measure from. */
  startLayer: PlaceableLayer
}

function panelFromEvent({
  event,
  node,
}: {
  event: Pick<PointerEvent, 'clientX' | 'clientY'>
  node: HTMLCanvasElement
}) {
  const rect = node.getBoundingClientRect()
  const x = (event.clientX - rect.left) / Math.max(1, rect.width)
  const y = 1 - (event.clientY - rect.top) / Math.max(1, rect.height)

  return {
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  }
}

/** A screen point as a share of a panel's frame (its unzoomed box), from the top-left. */
function frameShareOf({ node, clientX, clientY }: { node: HTMLElement | null; clientX: number; clientY: number }): FramePoint {
  const rect = node?.getBoundingClientRect()

  if (!rect) {
    return { x: 0.5, y: 0.5 }
  }

  return {
    x: (clientX - rect.left) / Math.max(1, rect.width),
    y: (clientY - rect.top) / Math.max(1, rect.height),
  }
}

/**
 * The panel under a screen point: a panel canvas (with the point on it) or
 * a panel's tab (no point), from their `data-panel-target`.
 */
function panelUnder({ clientX, clientY }: { clientX: number; clientY: number }) {
  const element = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-panel-target]')
  const panel = element?.dataset.panelTarget as PanelId | undefined

  if (!element || !panel) {
    return null
  }

  return {
    panel,
    point: element instanceof HTMLCanvasElement ? panelFromEvent({ event: { clientX, clientY }, node: element }) : null,
  }
}

function selectedPlaceable({
  document,
  selectedLayerId,
}: {
  document: ReturnType<typeof useEditorStore.getState>['document']
  selectedLayerId: string | null
}): PlaceableLayer | null {
  const layer = document.layers.find((entry) => entry.id === selectedLayerId)

  if (
    !layer ||
    (layer.kind !== 'graphic' &&
      layer.kind !== 'text' &&
      layer.kind !== 'pattern')
  ) {
    return null
  }

  return layer
}

function pointerMoved({
  originX,
  originY,
  x,
  y,
}: {
  originX: number
  originY: number
  x: number
  y: number
}) {
  return Math.hypot(x - originX, y - originY) > 0.012
}

const scratchCanvases: HTMLCanvasElement[] = []

/** A reusable offscreen canvas at this size, cleared by its user. */
function scratchCanvas({ index, width, height }: { index: number; width: number; height: number }) {
  if (typeof document === 'undefined') {
    return null
  }

  const canvas = (scratchCanvases[index] ??= document.createElement('canvas'))

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }

  return canvas
}

/**
 * The part of a stroke in progress that runs off the garment, drawn as a
 * faint grey shadow whatever the brush colour: drawing up to the edge still
 * shows where the brush went, but plainly not as print, and it goes when
 * the stroke ends (only the part on the garment prints).
 */
function drawStrokeGhost({
  context,
  stroke,
  mask,
  scale,
}: {
  context: CanvasRenderingContext2D
  stroke: Stroke
  mask: HTMLCanvasElement
  /** Canvas pixels per atlas width: a stroke's width is a share of the atlas's width (`drawStroke`). */
  scale: number
}) {
  const { width, height } = context.canvas
  const ghost = scratchCanvas({ index: 1, width, height })
  const ghostContext = ghost?.getContext('2d')

  if (!ghost || !ghostContext) {
    return
  }

  ghostContext.globalCompositeOperation = 'source-over'
  ghostContext.clearRect(0, 0, width, height)
  ghostContext.strokeStyle = '#1a1c22'
  ghostContext.lineCap = 'round'
  ghostContext.lineJoin = 'round'
  // As `drawStroke`: radius = width × (0.55 + pressure × 0.7), pressure 0.7 unless given.
  ghostContext.lineWidth = Math.max(1, stroke.width * 2 * (0.55 + (stroke.points.at(-1)?.p ?? 0.7) * 0.7) * scale)
  ghostContext.beginPath()

  for (const [index, point] of stroke.points.entries()) {
    const x = point.x * width
    const y = (1 - point.y) * height

    if (index === 0) {
      ghostContext.moveTo(x, y)
    } else {
      ghostContext.lineTo(x, y)
    }
  }

  if (stroke.points.length === 1) {
    ghostContext.lineTo(stroke.points[0]!.x * width + 0.01, (1 - stroke.points[0]!.y) * height)
  }

  ghostContext.stroke()
  ghostContext.globalCompositeOperation = 'destination-out'
  ghostContext.drawImage(mask, 0, 0, width, height)
  context.save()
  context.globalAlpha = 0.2
  context.drawImage(ghost, 0, 0)
  context.restore()
}

/**
 * The selection frame of a mark on a flat side, in the canvas's own
 * pixels (`scale` 1) or on screen (`scale` CSS px per canvas px): the same
 * frame the 3D garment draws (`selection-frame.ts`), four corners, four
 * sides where it stretches, and the rotate handle on its stalk, hung below
 * near the panel's top.
 */
function flatFramePoints({ layer, width, height, stalkPx = FRAME_STALK_PX }: { layer: PlaceableLayer; width: number; height: number; stalkPx?: number }): FramePoints {
  const corners = layerCornerPoints({ layer }).map((corner) => ({ x: corner.x * width, y: (1 - corner.y) * height })) as [Point, Point, Point, Point]
  return framePoints({ corners, stretches: layerStretches({ layer }), stalkPx, bounds: { left: 0, top: 0, right: width, bottom: height } })
}

/** What a pointer at a screen point takes on a mark's frame, with the frame on screen (CSS px from the canvas's corner). */
function frameHitAt({ layer, node, clientX, clientY }: { layer: PlaceableLayer; node: HTMLCanvasElement; clientX: number; clientY: number }) {
  const rect = node.getBoundingClientRect()
  const points = flatFramePoints({ layer, width: rect.width, height: rect.height })
  return { handle: hitFrame({ points, at: { x: clientX - rect.left, y: clientY - rect.top } }), points }
}

/** A frame handle as the drag knows it: any corner scales about the centre (`scaleCorner`). */
function dragHandleOf(handle: FrameHandle | 'move'): LayerHandle {
  return handle === 'move' || handle === 'rotate' ? handle : FRAME_CORNERS.includes(handle as (typeof FRAME_CORNERS)[number]) ? 'scale' : (handle as LayerHandle)
}

const RESIZE_CURSORS = ['ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'] as const

/** The pointer over a frame handle, as in Word: a two-way arrow along the line from the middle out to it, a turning arrow on the rotate handle. */
function frameCursor({ points, handle }: { points: FramePoints; handle: FrameHandle | 'move' }) {
  if (handle === 'move') {
    return 'move'
  }

  if (handle === 'rotate') {
    return ROTATE_CURSOR
  }

  const index = FRAME_CORNERS.indexOf(handle as (typeof FRAME_CORNERS)[number])
  const at = index >= 0 ? points.corners[index]! : points.edges?.[['top', 'right', 'bottom', 'left'].indexOf(handle)]

  if (!at) {
    return 'move'
  }

  const angle = (Math.atan2(-(at.y - points.centre.y), at.x - points.centre.x) * 180) / Math.PI
  return RESIZE_CURSORS[Math.round((((angle % 180) + 180) % 180) / 45) % 4]!
}

/** The turning arrow inside the rotate handle (lucide's rotate-cw, in its 24-unit box). */
const ROTATE_ICON_PATHS = typeof Path2D === 'undefined' ? [] : [new Path2D('M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8'), new Path2D('M21 3v5h-5')]

/**
 * The frame's handles drawn on a flat side, the same as on the 3D garment:
 * white round corners and square sides ringed in the accent, and a round
 * rotate button with a turning arrow on a stalk. `k` is canvas pixels per
 * CSS pixel, so handles keep their size on screen at any zoom. The handle
 * under the pointer fills with the accent.
 */
function drawFrameHandles({ context, points, k, hover }: { context: CanvasRenderingContext2D; points: FramePoints; k: number; hover: FrameHandle | null }) {
  context.save()
  context.strokeStyle = SELECTION_COLOR
  context.lineWidth = 1.5 * k
  context.beginPath()
  context.moveTo(points.stalk.from.x, points.stalk.from.y)
  context.lineTo(points.stalk.to.x, points.stalk.to.y)
  context.stroke()

  const ring = (lit: boolean) => {
    context.fillStyle = lit ? SELECTION_COLOR : '#ffffff'
    context.fill()
    context.lineWidth = 2 * k
    context.strokeStyle = SELECTION_COLOR
    context.stroke()
  }

  // Sides first, squares turned with the frame, so a corner sits over a short side's.
  if (points.edges) {
    const [tl, tr] = points.corners
    const turn = Math.atan2(tr.y - tl.y, tr.x - tl.x)
    points.edges.forEach((at, index) => {
      const edge = (['top', 'right', 'bottom', 'left'] as const)[index]!
      const half = ((hover === edge ? FRAME_EDGE_DOT_PX + 3 : FRAME_EDGE_DOT_PX) * k) / 2
      context.save()
      context.translate(at.x, at.y)
      context.rotate(turn)
      context.beginPath()
      context.roundRect(-half, -half, half * 2, half * 2, 2.5 * k)
      ring(hover === edge)
      context.restore()
    })
  }

  points.corners.forEach((at, index) => {
    const lit = hover === FRAME_CORNERS[index]
    context.beginPath()
    context.arc(at.x, at.y, ((lit ? FRAME_CORNER_DOT_PX + 4 : FRAME_CORNER_DOT_PX) * k) / 2, 0, Math.PI * 2)
    ring(lit)
  })

  const rotateLit = hover === 'rotate'
  const radius = (FRAME_ROTATE_DOT_PX * k) / 2
  context.beginPath()
  context.arc(points.stalk.to.x, points.stalk.to.y, rotateLit ? radius + 2 * k : radius, 0, Math.PI * 2)
  ring(rotateLit)
  const icon = 14 * k
  context.save()
  context.translate(points.stalk.to.x - icon / 2, points.stalk.to.y - icon / 2)
  context.scale(icon / 24, icon / 24)
  context.strokeStyle = rotateLit ? '#ffffff' : SELECTION_COLOR
  context.lineWidth = 2.5
  context.lineCap = 'round'
  context.lineJoin = 'round'
  ROTATE_ICON_PATHS.forEach((path) => context.stroke(path))
  context.restore()
  context.restore()
}

function paintPanelSurface({
  canvas,
  atlas,
  panel,
  selected,
  multi = [],
  rects,
  ground,
  mask = null,
  stroke = null,
  outline = null,
  hover = null,
}: {
  canvas: HTMLCanvasElement
  atlas: HTMLCanvasElement
  panel: PanelId
  selected: PlaceableLayer | null
  /** Several picked together: each is outlined, with a dashed box round them all and no handles. */
  multi?: readonly PlaceableLayer[]
  /** The bare cloth's colour, as the 3D garment draws it (`clothColorOf`). */
  ground: string
  /**
   * The garment's shape (`panelShapeMask`): cloth colour, pattern and prints
   * are clipped to it, with a plain neutral off the garment. Without one
   * (still loading, or it could not be loaded) the side is all neutral, with
   * no edge: never a rectangle that reads as cloth to design on.
   */
  mask?: HTMLCanvasElement | null
  /** The stroke being drawn on this side: where it runs off the garment it shows faintly, as not printed. */
  stroke?: Stroke | null
  /** The garment's silhouette line (`panelOutline`). */
  outline?: HTMLCanvasElement | null
  /** The document's panel rectangles (absent: the tee's). */
  rects?: DesignDocument['panelUv']
  /** The handle under the pointer: drawn larger, so it reads as grabbable. */
  hover?: FrameHandle | null
}) {
  const context = canvas.getContext('2d')

  if (!context) {
    return
  }

  context.clearRect(0, 0, canvas.width, canvas.height)

  const source = atlasSourceRect({
    panel,
    width: atlas.width,
    height: atlas.height,
    rects,
  })

  // Off the garment, a plain neutral; on it, the cloth and its prints,
  // clipped to the shape, so no colour lies outside it (client, red dress).
  context.fillStyle = OFF_GARMENT
  context.fillRect(0, 0, canvas.width, canvas.height)

  if (mask) {
    const piece = scratchCanvas({ index: 0, width: canvas.width, height: canvas.height })
    const pieceContext = piece?.getContext('2d')

    if (piece && pieceContext) {
      pieceContext.globalCompositeOperation = 'source-over'
      pieceContext.clearRect(0, 0, piece.width, piece.height)
      pieceContext.fillStyle = ground
      pieceContext.fillRect(0, 0, piece.width, piece.height)
      pieceContext.drawImage(atlas, source.sourceX, source.sourceY, source.sourceWidth, source.sourceHeight, 0, 0, piece.width, piece.height)
      pieceContext.globalCompositeOperation = 'destination-in'
      pieceContext.drawImage(mask, 0, 0, piece.width, piece.height)
      pieceContext.globalCompositeOperation = 'source-over'
      context.drawImage(piece, 0, 0)
    }

    if (stroke && stroke.panel === panel && stroke.tool === 'brush' && stroke.points.length > 0) {
      drawStrokeGhost({ context, stroke, mask, scale: (canvas.width / Math.max(1, source.sourceWidth)) * atlas.width })
    }
  }

  // The garment's shape stays readable over any print (tester, 22 Nov).
  if (outline) {
    context.drawImage(outline, 0, 0, canvas.width, canvas.height)
  }

  const together = multi.filter((layer) => layer.panel === panel && layer.visible)

  if (together.length > 1) {
    context.save()
    context.strokeStyle = SELECTION_COLOR
    context.lineWidth = 1.5

    for (const layer of together) {
      const frame = canvasLayerFrame({ layer, width: canvas.width, height: canvas.height })
      context.save()
      context.translate(frame.x, frame.y)
      context.rotate(layer.rotation)
      context.strokeRect(-frame.width / 2, -frame.height / 2, frame.width, frame.height)
      context.restore()
    }

    const all = unionBounds({ layers: together, aspect: canvas.height / canvas.width })

    if (all) {
      context.setLineDash([5, 4])
      context.lineWidth = 1
      context.strokeRect(
        all.left * canvas.width - 4,
        (1 - all.top) * canvas.height - 4,
        (all.right - all.left) * canvas.width + 8,
        (all.top - all.bottom) * canvas.height + 8,
      )
    }

    context.restore()
    return
  }

  // A hidden layer, or the garment's own base pattern, gets no frame to grab.
  if (selected && selected.panel === panel && selected.visible && !isBaseFill({ layer: selected })) {
    const frame = canvasLayerFrame({
      layer: selected,
      width: canvas.width,
      height: canvas.height,
    })

    context.save()
    context.translate(frame.x, frame.y)
    context.rotate(selected.rotation)
    context.strokeStyle = SELECTION_COLOR
    context.lineWidth = 1.5
    // A locked item is outlined, dashed, with no handles to drag (W3).
    const locked = selected.kind !== 'pattern' && selected.locked === true

    if (locked) {
      context.setLineDash([4, 4])
    }

    context.strokeRect(
      -frame.width / 2,
      -frame.height / 2,
      frame.width,
      frame.height,
    )

    if (locked) {
      context.restore()
      return
    }

    context.restore()

    // The handles, Word-style, the same as on the 3D garment (`drawFrameHandles`).
    const shown = canvas.getBoundingClientRect()
    const k = shown.width > 0 ? canvas.width / shown.width : 1
    drawFrameHandles({ context, points: flatFramePoints({ layer: selected, width: canvas.width, height: canvas.height, stalkPx: FRAME_STALK_PX * k }), k, hover })
  }
}

function WordOnCloth({
  layer,
  canvasWidth,
  canvasHeight,
  draftWord,
  setDraftWord,
  editStartContent,
  onClose,
  onCommit,
}: {
  layer: Extract<PlaceableLayer, { kind: 'text' }>
  canvasWidth: number
  canvasHeight: number
  draftWord: string
  setDraftWord: (word: string) => void
  editStartContent: string
  onClose: () => void
  onCommit: ({ content }: { content: string }) => void
}) {
  const frame = canvasLayerFrame({
    layer,
    width: canvasWidth,
    height: canvasHeight,
  })
  // A phone keyboard has no Shift + Enter: there Return breaks a line and leaving the box commits.
  const touch = useTouchFirst()

  return (
    <label
      className="absolute"
      style={{
        left: `${(frame.x / canvasWidth) * 100}%`,
        top: `${(frame.y / canvasHeight) * 100}%`,
        width: wordEditorWidth({ frameShare: frame.width / canvasWidth, length: Math.max(...draftWord.split('\n').map((line) => line.length)) }),
        transform: `translate(-50%, -50%) rotate(${layer.rotation}rad)`,
      }}
    >
      <span className="sr-only">{HOUSE_COPY.type}</span>
      <textarea
        autoFocus
        // The whole word is selected to start: typing replaces it, an arrow key keeps it.
        onFocus={(event) => event.currentTarget.select()}
        value={draftWord}
        // A word broken onto lines (Shift + Enter) keeps them here.
        rows={Math.min(TEXT_MAX_LINES, draftWord.split('\n').length)}
        maxLength={CANONICAL_LIMITS.textLength}
        onChange={(event) => {
          setDraftWord(event.target.value.split('\n').slice(0, TEXT_MAX_LINES).join('\n'))
        }}
        onBlur={() => {
          if (
            wordEditShouldCommit({
              layerContent: layer.content,
              editStartContent,
            })
          ) {
            // The whole word; the canonical limit is enforced (with a
            // message) by the command, never by silently cutting it (#155).
            onCommit({ content: draftWord })
          }

          onClose()
        }}
        onKeyDown={(event) => {
          // Leaving the box commits the word; Shift + Enter starts a new line.
          if (event.key === 'Enter' && !event.shiftKey && !touch && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.blur()
            return
          }

          if (event.key !== 'Escape') {
            return
          }

          event.preventDefault()
          onClose()
        }}
        className="block min-h-11 w-full resize-none border border-flv-accent bg-white px-3 py-2.5 leading-5 text-flv-ink"
      />
    </label>
  )
}

/** Chest line and collar band, faint and out of the pointer's way. */
function PanelGuideOverlay({ guides, zoom }: { guides: PanelGuides; zoom: number }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden font-body text-[0.6rem] text-flv-muted"
      // Zoomed in, the labels stay their size on screen.
      style={zoom === 1 ? undefined : { fontSize: `calc(0.6rem / ${zoom})` }}
    >
      <div
        className="absolute inset-x-0 top-0 border-b border-dashed border-flv-muted/40 bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(91_98_112/0.08)_4px_8px)]"
        style={{ height: `${guides.collarFromTop * 100}%` }}
      >
        <span className="absolute bottom-0.5 left-1">Collar · doesn't print</span>
      </div>
      <div className="absolute inset-y-0 left-1/2 border-l border-dashed border-flv-muted/25" />
      <div
        className="absolute inset-x-0 border-t border-dashed border-flv-muted/35"
        style={{ top: `${guides.chestFromTop * 100}%` }}
      >
        <span className="absolute top-0.5 left-1">{guides.chestLabel}</span>
      </div>
    </div>
  )
}

/** Where a dragged item has snapped: thin accent lines across the panel. */
function SnapGuideOverlay({ guides, zoom }: { guides: SnapGuide[]; zoom: number }) {
  // A hairline at any zoom.
  const line = `${1 / zoom}px`

  return (
    <div aria-hidden data-testid="snap-guides" className="pointer-events-none absolute inset-0 overflow-hidden">
      {guides.map((guide) =>
        guide.axis === 'x' ? (
          <div key="x" className="absolute inset-y-0 border-l border-flv-accent" style={{ left: `${guide.value * 100}%`, borderLeftWidth: line }} />
        ) : (
          <div key="y" className="absolute inset-x-0 border-t border-flv-accent" style={{ top: `${(1 - guide.value) * 100}%`, borderTopWidth: line }} />
        ),
      )}
    </div>
  )
}

/**
 * −, the zoom, + and Fit for one panel (`panel-zoom.ts`); keys: + − 0.
 * Beside the panel rather than over it: on the panel it hid the bottom of
 * the artwork (studio workspace audit, 2 Dec).
 */
function ZoomControl({ panel, label }: { panel: PanelId; label: string }) {
  const view = usePanelViews((state) => panelViewOf({ views: state.views, panel }))
  const setView = usePanelViews((state) => state.setView)
  const fit = usePanelViews((state) => state.fit)
  const button =
    'inline-flex size-8 items-center justify-center rounded-full text-flv-ink pointer-coarse:size-11 hover:bg-flv-soft hover:text-flv-accent disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-flv-ink'

  return (
    <div
      role="group"
      aria-label={`${label} zoom`}
      data-zoom-control
      className="flex shrink-0 items-center gap-0.5 rounded-full border border-flv-line bg-white p-0.5 font-body text-xs text-flv-ink"
      // A press here is for the control, not a stroke on the panel.
      onPointerDown={(event) => event.stopPropagation()}
      // A click leaves focus where it was, so Space still pans after it.
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        aria-label={`Zoom out ${label}`}
        data-tip="Zoom out"
        data-shortcut={STUDIO_SHORTCUT.zoomOut}
        className={button}
        disabled={view.zoom <= 1}
        onClick={() => setView({ panel, view: stepZoom({ view, direction: 'out' }) })}
      >
        <Minus aria-hidden className="size-3.5" />
      </button>
      {/* Zoomed in, the readout says how to get about: nothing else did (MVP pass, 8 Dec). */}
      <span
        data-testid="panel-zoom"
        aria-live="polite"
        data-tip={view.zoom > 1 ? 'Scroll, or hold Space and drag, to move around. Two fingers on touch.' : undefined}
        className="min-w-10 text-center tabular-nums"
      >
        {zoomLabel({ zoom: view.zoom })}
      </span>
      <button
        type="button"
        aria-label={`Zoom in ${label}`}
        data-tip="Zoom in"
        data-shortcut={STUDIO_SHORTCUT.zoomIn}
        className={button}
        disabled={view.zoom >= 8}
        onClick={() => setView({ panel, view: stepZoom({ view, direction: 'in' }) })}
      >
        <Plus aria-hidden className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={`Fit ${label}`}
        data-tip="Fit"
        data-shortcut={STUDIO_SHORTCUT.fit}
        className="inline-flex h-8 items-center rounded-full px-2 pointer-coarse:h-11 pointer-coarse:px-3 hover:bg-flv-soft hover:text-flv-accent"
        onClick={() => fit({ panel })}
      >
        Fit
      </button>
    </div>
  )
}

function PaintSurface({
  panel,
  label,
  active,
  canvasRef,
  atlas,
  liveDocument,
  documentState,
  activeStroke,
  selected,
  paintTool,
  designTool,
  typeDraft,
  textFace,
  textScale,
  dragRef,
  editStartContentRef,
  editingWord,
  draftWord,
  setDraftWord,
  setEditingWord,
  onActivate,
}: {
  panel: PanelId
  label: string
  active: boolean
  canvasRef: RefObject<HTMLCanvasElement | null>
  atlas: HTMLCanvasElement | null
  liveDocument: ReturnType<typeof useEditorStore.getState>['document']
  documentState: ReturnType<typeof useEditorStore.getState>['document']
  activeStroke: ReturnType<typeof useEditorStore.getState>['activeStroke']
  selected: PlaceableLayer | null
  paintTool: ReturnType<typeof useEditorStore.getState>['paintTool']
  designTool: DesignTool
  typeDraft: string
  textFace: ReturnType<typeof useEditorStore.getState>['textFace']
  textScale: number
  dragRef: RefObject<DragState | null>
  editStartContentRef: RefObject<string>
  editingWord: boolean
  draftWord: string
  setDraftWord: (word: string) => void
  setEditingWord: (editing: boolean) => void
  onActivate: () => void
}) {
  // Guides are measured on the tee; concept garments have none.
  // Chest and collar guides are measured on the procedural tee (@1–@3).
  const teeGuides = useEditorStore((state) => state.garmentId === 'tee' && !state.document.modelSrc)
  const guides = teeGuides ? panelGuides({ panel }) : null
  const startStroke = useEditorStore((state) => state.startStroke)
  const appendStroke = useEditorStore((state) => state.appendStroke)
  const endStroke = useEditorStore((state) => state.endStroke)
  const cancelStroke = useEditorStore((state) => state.cancelStroke)
  const addText = useEditorStore((state) => state.addText)
  const selectLayer = useEditorStore((state) => state.selectLayer)
  const startLayerEdit = useEditorStore((state) => state.startLayerEdit)
  const moveLayerEdit = useEditorStore((state) => state.moveLayerEdit)
  const endLayerEdit = useEditorStore((state) => state.endLayerEdit)
  const updateLayer = useEditorStore((state) => state.updateLayer)
  const panelAspect = documentState.panelAspects?.[panel] ?? DEFAULT_PANEL_ASPECT
  const canvasSize = panelCanvasSize({ aspect: panelAspect })
  // The side's text alternative: what is on it, read after its name.
  const sideDescriptionId = useId()
  const sideDescription = useMemo(() => describeSide({ document: documentState, panel, label }), [documentState, panel, label])
  // Several picked together (multi-select, 1 Dec): Shift-click adds or takes
  // one out, a drag-box on bare cloth picks those it touches, and a drag on
  // any of them moves them all, as one undo step.
  const selection = useSelectionIds()
  const multiLayers = useMemo(
    () =>
      selection.length > 1
        ? selection.flatMap((id) => {
            const layer = liveDocument.layers.find((entry) => entry.id === id)
            return layer && (layer.kind === 'graphic' || layer.kind === 'text' || layer.kind === 'pattern') ? [layer] : []
          })
        : [],
    [liveDocument, selection],
  )
  const multiHere = multiLayers.length > 1 && multiLayers[0]!.panel === panel
  const groupDragRef = useRef<{
    originX: number
    originY: number
    starts: { layerId: string; x: number; y: number }[]
    session: string
    moved: boolean
    hitId: string
    /** A tap goes inside the picked group to this word and opens it for typing. */
    openWord?: boolean
  } | null>(null)
  const marqueeRef = useRef<{ originX: number; originY: number; base: string[] } | null>(null)
  const [marquee, setMarquee] = useState<{ left: number; right: number; bottom: number; top: number } | null>(null)
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([])
  // The handle under a resting pointer (lit on the panel) and, while a
  // handle is dragged, where the size or angle readout sits in the frame.
  const [hoverHandle, setHoverHandle] = useState<FrameHandle | null>(null)
  const hoverHandleRef = useRef<FrameHandle | null>(null)
  const [readoutAt, setReadoutAt] = useState<{ x: number; y: number } | null>(null)
  // A turn by the rotate handle holds a snap (0, 45, 90…): the readout fills, as the guide.
  const [turnSnapped, setTurnSnapped] = useState(false)
  // The garment's shape (`side-shapes.ts`): cloth and prints are clipped to it.
  const { state: shapeState, triangles, key: shapeKey } = useSideShape({ document: documentState, panel })
  const liveStroke = useEditorStore((state) => (state.activeStroke?.panel === panel ? state.activeStroke : null))
  const outlineOnly = useEditorStore((state) => state.outlineOnly)
  const ground = outlineOnly ? OUTLINE_GROUND : clothColorOf({ document: documentState })
  const outlineColor = active ? ACTIVE_OUTLINE_COLOR : OUTLINE_COLOR
  // Zoom and pan (`panel-zoom.ts`): the stage inside the frame scales and
  // shifts, so the canvas's own rect (and so every panel point) follows.
  const frameRef = useRef<HTMLDivElement | null>(null)
  const view = usePanelViews((state) => panelViewOf({ views: state.views, panel }))
  const setView = usePanelViews((state) => state.setView)
  const spaceHeld = usePanelViews((state) => state.spaceHeld)
  const resolution = canvasResolution({ zoom: view.zoom })
  const panRef = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  /** Fingers down on this panel, so a trackpad's gesture events never double a touch pinch. */
  const touchCountRef = useRef(0)

  // Ctrl/⌘ + wheel (and a trackpad pinch, which the browser sends as one)
  // zooms about the pointer; zoomed in, a plain scroll pans.
  useEffect(() => {
    const frame = frameRef.current

    if (!frame) {
      return
    }

    const node: HTMLDivElement = frame
    const viewNow = () => panelViewOf({ views: usePanelViews.getState().views, panel })
    const shareOf = (event: { clientX: number; clientY: number }) =>
      frameShareOf({ node, clientX: event.clientX, clientY: event.clientY })

    function onWheel(event: WheelEvent) {
      const current = viewNow()

      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        usePanelViews.getState().setView({
          panel,
          view: zoomAt({
            view: current,
            zoom: wheelZoom({ zoom: current.zoom, deltaY: event.deltaY, deltaMode: event.deltaMode }),
            at: shareOf(event),
          }),
        })
        return
      }

      // At fit the page scrolls as it always did.
      if (current.zoom <= 1) {
        return
      }

      event.preventDefault()
      const rect = node.getBoundingClientRect()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
      usePanelViews.getState().setView({
        panel,
        view: panBy({
          view: current,
          dx: (-event.deltaX * unit) / Math.max(1, rect.width),
          dy: (-event.deltaY * unit) / Math.max(1, rect.height),
        }),
      })
    }

    // Safari's trackpad pinch comes as gesture events, not a Ctrl + wheel.
    let gestureStart: PanelView | null = null
    type GestureEvent = Event & { scale: number; clientX: number; clientY: number }

    function onGestureStart(event: Event) {
      if (touchCountRef.current > 0) {
        return
      }

      event.preventDefault()
      gestureStart = viewNow()
    }

    function onGestureChange(event: Event) {
      if (!gestureStart || touchCountRef.current > 0) {
        return
      }

      event.preventDefault()
      const gesture = event as GestureEvent
      usePanelViews.getState().setView({
        panel,
        view: zoomAt({ view: viewNow(), zoom: gestureStart.zoom * gesture.scale, at: shareOf(gesture) }),
      })
    }

    function onGestureEnd() {
      gestureStart = null
    }

    node.addEventListener('wheel', onWheel, { passive: false })
    node.addEventListener('gesturestart', onGestureStart)
    node.addEventListener('gesturechange', onGestureChange)
    node.addEventListener('gestureend', onGestureEnd)

    return () => {
      node.removeEventListener('wheel', onWheel)
      node.removeEventListener('gesturestart', onGestureStart)
      node.removeEventListener('gesturechange', onGestureChange)
      node.removeEventListener('gestureend', onGestureEnd)
    }
  }, [panel])

  useEffect(() => {
    const canvas = canvasRef.current

    if (!canvas || !atlas) {
      return
    }

    paintPanelSurface({
      canvas,
      atlas,
      panel,
      selected,
      multi: multiLayers,
      rects: documentState.panelUv,
      ground,
      mask:
        triangles
          ? panelShapeMask({ src: shapeKey, panel, triangles, width: canvas.width, height: canvas.height })
          : null,
      stroke: liveStroke,
      outline:
        triangles
          ? panelOutline({
              src: shapeKey,
              panel,
              triangles,
              width: canvas.width,
              height: canvas.height,
              color: outlineColor,
              lineWidth: OUTLINE_WIDTH,
            })
          : null,
      hover: hoverHandle,
    })

    // Where the frame's handles are on screen, from the canvas's corner (CSS px): drawn on the
    // canvas they have no element of their own, so specs and tools read them here.
    const framed = !multiHere && selected && selected.panel === panel && selected.visible && !isBaseFill({ layer: selected }) && !(selected.kind !== 'pattern' && selected.locked)

    if (framed) {
      const shown = canvas.getBoundingClientRect()
      const points = flatFramePoints({ layer: selected, width: shown.width, height: shown.height })
      const round = (p: Point) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]
      canvas.dataset.selectionFrame = JSON.stringify({ centre: round(points.centre), corners: points.corners.map(round), edges: points.edges?.map(round) ?? null, rotate: round(points.stalk.to) })
    } else {
      delete canvas.dataset.selectionFrame
    }
  }, [multiHere, atlas, canvasRef, canvasSize.height, canvasSize.width, documentState.panelUv, ground, hoverHandle, liveStroke, multiLayers, outlineColor, panel, resolution, selected, shapeKey, triangles])

  // Two fingers on a selected mark resize and turn it, as on the cloth
  // (`ClothTwoFinger`). Whatever the first finger began (a stroke, a drag)
  // is dropped, and the pinch is one undo step. Until every finger lifts,
  // the panel's own handlers ignore the fingers, so no stray line or drag
  // follows the pinch.
  const pinchRef = useRef<PinchState | null>(null)

  useEffect(() => {
    const node = canvasRef.current

    if (!node) {
      return
    }

    const touches = new Map<number, Point>()
    // The mark selected when the first finger landed: that finger's press may
    // have cleared it (a stroke starts on bare cloth) before the second came.
    let selectedAtFirstTouch: string | null = null
    const pair = (): [Point, Point] => {
      const [a, b] = [...touches.values()]
      return [a!, b!]
    }

    function begin() {
      const state = useEditorStore.getState()
      const layer =
        selectedPlaceable({ document: state.document, selectedLayerId: state.selectedLayerId }) ??
        selectedPlaceable({ document: state.document, selectedLayerId: selectedAtFirstTouch })

      // The first finger's stroke goes, unrecorded; its drag goes back to where it began.
      if (state.activeStroke) {
        state.discardStroke()
      }

      setSnapGuides([])

      // No mark of this panel's to pinch: two fingers zoom and pan the panel.
      if (!layer || layer.panel !== panel || !movableOnSurface({ layer })) {
        pinchRef.current = {
          kind: 'view',
          start: pair(),
          view: panelViewOf({ views: usePanelViews.getState().views, panel }),
        }
        return
      }

      if (state.selectedLayerId !== layer.id) {
        state.selectLayer({ selectedLayerId: layer.id })
      }

      dragRef.current = null
      const start = { layerId: layer.id, x: layer.x, y: layer.y, scale: layer.scale, rotation: layer.rotation }

      if (useEditorStore.getState().activeLayerEdit) {
        state.moveLayerEdit({ edit: start })
      } else {
        state.startLayerEdit({ edit: start })
      }

      pinchRef.current = { kind: 'pinch', start: pair(), ...start }
    }

    function onPointerDown(event: PointerEvent) {
      // A touch while the pen is in use is a palm: it never pinches.
      if (event.pointerType !== 'touch' || !acceptsPointer({ pointerType: event.pointerType })) {
        return
      }

      if (touches.size === 0) {
        selectedAtFirstTouch = useEditorStore.getState().selectedLayerId
      }

      touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      touchCountRef.current = touches.size

      if (touches.size === 2 && !pinchRef.current) {
        begin()
      }
    }

    function onPointerMove(event: PointerEvent) {
      if (!touches.has(event.pointerId)) {
        return
      }

      touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      const pinch = pinchRef.current

      if (pinch?.kind === 'view' && touches.size === 2) {
        const now = pair()
        const change = twoFingerChange({ start: pinch.start, now })
        const mid = (pair: [Point, Point]) =>
          frameShareOf({ node: frameRef.current, clientX: (pair[0].x + pair[1].x) / 2, clientY: (pair[0].y + pair[1].y) / 2 })
        usePanelViews.getState().setView({
          panel,
          view: pinchView({ view: pinch.view, start: mid(pinch.start), now: mid(now), scale: change.scale }),
        })
        return
      }

      if (pinch?.kind !== 'pinch' || touches.size !== 2) {
        return
      }

      const placed = pinchedPlacement({
        scale: pinch.scale,
        rotation: pinch.rotation,
        change: twoFingerChange({ start: pinch.start, now: pair() }),
        kind: useEditorStore.getState().document.layers.find((item) => item.id === pinch.layerId)?.kind,
      })
      useEditorStore.getState().moveLayerEdit({ edit: { layerId: pinch.layerId, x: pinch.x, y: pinch.y, ...placed } })
    }

    function onPointerUp(event: PointerEvent) {
      if (!touches.delete(event.pointerId)) {
        return
      }

      touchCountRef.current = touches.size

      if (pinchRef.current?.kind === 'view') {
        pinchRef.current = { kind: 'spent' }
      }

      // The first finger up ends the pinch (one undo step); the rest of the
      // hand is ignored until it's all off the panel.
      if (pinchRef.current?.kind === 'pinch') {
        const state = useEditorStore.getState()

        if (state.activeLayerEdit?.layerId === pinchRef.current.layerId) {
          state.endLayerEdit()
        }

        pinchRef.current = { kind: 'spent' }
      }

      if (touches.size === 0) {
        pinchRef.current = null
      }
    }

    node.addEventListener('pointerdown', onPointerDown, { capture: true })
    window.addEventListener('pointermove', onPointerMove, { capture: true })
    window.addEventListener('pointerup', onPointerUp, { capture: true })
    window.addEventListener('pointercancel', onPointerUp, { capture: true })

    return () => {
      node.removeEventListener('pointerdown', onPointerDown, { capture: true })
      window.removeEventListener('pointermove', onPointerMove, { capture: true })
      window.removeEventListener('pointerup', onPointerUp, { capture: true })
      window.removeEventListener('pointercancel', onPointerUp, { capture: true })

      if (pinchRef.current?.kind === 'pinch') {
        useEditorStore.getState().endLayerEdit()
      }

      pinchRef.current = null
    }
  }, [canvasRef, dragRef, panel])

  // Space, another mark or another tool: the last hover no longer holds.
  useEffect(() => {
    const node = canvasRef.current

    if (node) {
      node.style.cursor = ''
    }

    hoverHandleRef.current = null
    setHoverHandle(null)
  }, [canvasRef, designTool, selected?.id, spaceHeld])

  function showHoverHandle({ handle }: { handle: FrameHandle | null }) {
    if (hoverHandleRef.current !== handle) {
      hoverHandleRef.current = handle
      setHoverHandle(handle)
    }
  }

  /** Back to the canvas's own cursor (crosshair, or grab with Space held). */
  function clearHover() {
    const node = canvasRef.current

    if (node) {
      node.style.cursor = ''
    }

    showHoverHandle({ handle: null })
  }

  /**
   * A resting pointer says what a press would do, as in Word: a two-way
   * arrow on a side or corner, a turning arrow on the rotate handle, a
   * four-way move over a mark that a press would drag (collaborator, 5 Dec).
   * Set on the node itself, so a mouse move never re-renders the panel.
   */
  function updateHover({ event, node }: { event: ReactPointerEvent<HTMLCanvasElement>; node: HTMLCanvasElement }) {
    if (spaceHeld || event.pointerType === 'touch') {
      clearHover()
      return
    }

    const point = panelFromEvent({ event: event.nativeEvent, node })
    let cursor: string | null = null
    let handle: FrameHandle | null = null

    if (!multiHere && selected && selected.panel === panel && selected.visible && !isBaseFill({ layer: selected })) {
      const locked = selected.kind !== 'pattern' && selected.locked === true
      const { handle: reached, points } = frameHitAt({ layer: selected, node, clientX: event.clientX, clientY: event.clientY })
      // With Draw on, a press on the item's body draws (`surface-gesture.ts`); its handles still work.
      const hit = designTool === 'draw' && reached === 'move' ? null : reached
      cursor = hit ? (locked ? 'not-allowed' : frameCursor({ points, handle: hit })) : null
      handle = !locked && hit && hit !== 'move' ? hit : null
    }

    if (!cursor) {
      const top = hitPlaceableLayer({ document: liveDocument, panel, x: point.x, y: point.y, withLocked: true })
      const unlocked = top && (top.kind === 'pattern' || !top.locked)

      if (top && unlocked && multiHere && selection.includes(top.id)) {
        cursor = 'move'
      } else if (top && unlocked) {
        const word = paintTool === 'type' && designTool === 'text' ? placedType({ typeDraft }) : null
        const gesture = surfaceGesture({
          designTool,
          wordArmed: Boolean(word),
          hitsLayer: true,
          rotatingView: false,
        })
        cursor = gesture === 'drag-layer' ? 'move' : null
      }
    }

    node.style.cursor = cursor ?? ''
    showHoverHandle({ handle })
  }

  function handlePointerDown({
    event,
  }: {
    event: ReactPointerEvent<HTMLCanvasElement>
  }) {
    const node = canvasRef.current

    if (
      !node ||
      pinchRef.current ||
      !acceptsPointer({ pointerType: event.pointerType }) ||
      !claimDrawingPointer({ pointerId: event.pointerId, pointerType: event.pointerType })
    ) {
      return
    }

    onActivate()
    node.setPointerCapture(event.pointerId)
    event.preventDefault()
    const point = panelFromEvent({ event: event.nativeEvent, node })
    const pressure =
      event.pressure > 0 && event.pointerType !== 'mouse'
        ? event.pressure
        : undefined

    // Shift-click adds an item to what is picked, or takes it out.
    if (event.shiftKey) {
      const picked = hitPlaceableLayer({ document: liveDocument, panel, x: point.x, y: point.y })

      if (picked) {
        useEditorStore.getState().toggleInSelection({ layerId: picked.id })
        return
      }
    }

    // A press on any of several picked together takes hold of them all, but
    // with Draw on it draws (`surface-gesture.ts`).
    if (multiHere && designTool !== 'draw') {
      const picked = hitPlaceableLayer({ document: liveDocument, panel, x: point.x, y: point.y })

      if (picked && selection.includes(picked.id)) {
        // With its group already picked, a second tap (or a double-click)
        // goes inside the group to the one item, as in other design tools;
        // a word opens for typing. Any other tap on a group keeps it picked.
        const members = groupMemberIds({ document: liveDocument, layerId: picked.id })
        const groupPicked = members.length > 1 && members.length === selection.length && members.every((id) => selection.includes(id))
        groupDragRef.current = {
          originX: point.x,
          originY: point.y,
          starts: multiLayers
            .filter((layer) => layer.kind === 'pattern' || !layer.locked)
            .map((layer) => ({ layerId: layer.id, x: layer.x, y: layer.y })),
          session: `drag:${Date.now()}:${Math.random()}`,
          moved: false,
          hitId: members.length > 1 && !groupPicked ? '' : picked.id,
          openWord: groupPicked && picked.kind === 'text',
        }
        return
      }
    }

    if (!multiHere && selected && selected.panel === panel && movableOnSurface({ layer: selected })) {
      // Every handle takes a 44 px finger or pointer, however small it is drawn (WCAG 2.5.8).
      const { handle: frameHandle } = frameHitAt({ layer: selected, node, clientX: event.clientX, clientY: event.clientY })
      const handle = frameHandle ? dragHandleOf(frameHandle) : null

      // With Draw on, the body of the picked item takes ink; only its handles move it.
      if (handle && !(handle === 'move' && designTool === 'draw')) {
        dragRef.current = {
          handle,
          frameHandle: frameHandle && frameHandle !== 'move' ? frameHandle : undefined,
          originX: point.x,
          originY: point.y,
          startX: selected.x,
          startY: selected.y,
          startScale: selected.scale,
          startRotation: selected.rotation,
          moved: false,
          layerKind: selected.kind,
          panel,
          startLayer: selected,
        }
        startLayerEdit({
          edit: {
            layerId: selected.id,
            x: selected.x,
            y: selected.y,
            scale: selected.scale,
            rotation: selected.rotation,
          },
        })
        return
      }
    }

    const top = hitPlaceableLayer({
      document: liveDocument,
      panel,
      x: point.x,
      y: point.y,
      withLocked: true,
    })

    // A locked item is selected and says why it stays put; the press never
    // becomes a stroke or clears the selection (W3).
    if (top && top.kind !== 'pattern' && top.locked) {
      selectLayer({ selectedLayerId: top.id })
      flashNotice({ message: LOCKED_NOTICE })
      return
    }

    const hit = top
    // One rule for the panels and the cloth (`surface-gesture.ts`).
    const word = paintTool === 'type' && designTool === 'text' ? placedType({ typeDraft }) : null
    const gesture = surfaceGesture({
      designTool,
      wordArmed: Boolean(word),
      hitsLayer: Boolean(hit),
      rotatingView: false,
    })

    // A grouped item is picked, and moved, with its whole group.
    const members = hit ? groupMemberIds({ document: liveDocument, layerId: hit.id }) : []

    if (gesture === 'drag-layer' && hit && members.length > 1) {
      useEditorStore.getState().selectLayers({ layerIds: [...members.filter((id) => id !== hit.id), hit.id] })
      groupDragRef.current = {
        originX: point.x,
        originY: point.y,
        starts: members.flatMap((id) => {
          const layer = liveDocument.layers.find((entry) => entry.id === id)
          return layer && (layer.kind === 'graphic' || layer.kind === 'text') && !layer.locked ? [{ layerId: id, x: layer.x, y: layer.y }] : []
        }),
        session: `drag:${Date.now()}:${Math.random()}`,
        moved: false,
        // A tap keeps the group picked; the layer list picks one of it on its own.
        hitId: '',
      }
      return
    }

    if (gesture === 'drag-layer' && hit) {
      selectLayer({ selectedLayerId: hit.id })
      dragRef.current = {
        handle: 'move',
        originX: point.x,
        originY: point.y,
        startX: hit.x,
        startY: hit.y,
        startScale: hit.scale,
        startRotation: hit.rotation,
        moved: false,
        layerKind: hit.kind,
        panel,
        startLayer: hit,
      }
      startLayerEdit({
        edit: {
          layerId: hit.id,
          x: hit.x,
          y: hit.y,
          scale: hit.scale,
          rotation: hit.rotation,
        },
      })
      return
    }

    if (gesture === 'place-text' && word) {
      addText({
        content: word,
        x: point.x,
        y: point.y,
        face: textFace,
        scale: textScale,
        panel,
      })
      editStartContentRef.current = word
      setDraftWord(word)
      setEditingWord(true)
      return
    }

    // Drawing lets go of what was picked and still draws; a tap that only
    // lets go leaves no dot (`isTapStroke`, on lifting).
    panelStrokeLetsGo = gesture === 'stroke' && selection.length > 0
    panelTapPick = gesture === 'stroke' && designTool === 'draw' && hit ? hit.id : null

    // Shift keeps what is picked, for a drag-box to add to.
    if (gesture === 'stroke' || !event.shiftKey) {
      selectLayer({ selectedLayerId: null })
    }

    // Graphics, Upload and Text place by tapping their tiles or dropping on
    // the panel: a press on bare cloth clears the selection, and a drag from
    // there draws a box that picks what it touches.
    if (gesture !== 'stroke') {
      if (gesture === 'none') {
        marqueeRef.current = { originX: point.x, originY: point.y, base: event.shiftKey ? selection : [] }
      }
      return
    }

    if (!documentHasInk({ document: documentState }) && !activeStroke) {
      void trackAssumption({ name: 'started_drawing' })
    }

    startStroke({
      panel,
      point,
      pressure,
    })
  }

  function handlePointerMove({
    event,
  }: {
    event: ReactPointerEvent<HTMLCanvasElement>
  }) {
    const node = canvasRef.current
    const drag = dragRef.current

    // A resting palm moving while the pen draws must not add to the stroke,
    // and a pinch's fingers move the mark, not the stroke or the drag.
    if (
      !node ||
      pinchRef.current ||
      !acceptsPointer({ pointerType: event.pointerType }) ||
      isOtherPointer({ pointerId: event.pointerId })
    ) {
      return
    }

    // No button down: nothing is being dragged, so the pointer only says
    // what a press would do here.
    if (event.buttons === 0 && !groupDragRef.current && !marqueeRef.current && !dragRef.current) {
      updateHover({ event, node })
    }

    const group = groupDragRef.current

    if (group) {
      event.preventDefault()
      const point = panelFromEvent({ event: event.nativeEvent, node })

      if (!group.moved && !pointerMoved({ originX: group.originX, originY: group.originY, x: point.x, y: point.y })) {
        return
      }

      group.moved = true
      // Each move replaces the last in one undo step (`placeLayers`).
      useEditorStore.getState().placeLayers({
        moves: shiftMoves({ starts: group.starts, dx: point.x - group.originX, dy: point.y - group.originY }),
        session: group.session,
      })
      return
    }

    const box = marqueeRef.current

    if (box) {
      event.preventDefault()
      const point = panelFromEvent({ event: event.nativeEvent, node })
      setMarquee({
        left: Math.min(box.originX, point.x),
        right: Math.max(box.originX, point.x),
        bottom: Math.min(box.originY, point.y),
        top: Math.max(box.originY, point.y),
      })
      return
    }

    // An undo or redo mid-drag ended the edit: the drag ends with it and
    // nothing it held is put back on release.
    if (drag && useEditorStore.getState().activeLayerEdit === null) {
      dragRef.current = null
      setSnapGuides([])
      return
    }

    if (drag && drag.panel === panel && selected) {
      event.preventDefault()
      const point = panelFromEvent({ event: event.nativeEvent, node })

      // A resize or turn reads its numbers beside the pointer (in the
      // unzoomed frame, so the label keeps its size at any zoom).
      const frame = frameRef.current?.getBoundingClientRect()

      if (frame && drag.handle !== 'move') {
        setReadoutAt({ x: event.clientX - frame.left, y: event.clientY - frame.top })
      }

      if (
        pointerMoved({
          originX: drag.originX,
          originY: drag.originY,
          x: point.x,
          y: point.y,
        })
      ) {
        drag.moved = true
      }

      if (drag.handle === 'move') {
        const x = Math.min(1, Math.max(0, drag.startX + (point.x - drag.originX)))
        const y = Math.min(1, Math.max(0, drag.startY + (point.y - drag.originY)))
        const rect = node.getBoundingClientRect()
        // Alt (Option) places freely.
        const snapped = event.altKey
          ? { x, y, guides: [] }
          : snapMove({
              x,
              y,
              targets: snapTargets({ document: liveDocument, panel, layerId: selected.id, withChest: teeGuides }),
              withinX: SNAP_PIXELS / Math.max(1, rect.width),
              withinY: SNAP_PIXELS / Math.max(1, rect.height),
            })
        setSnapGuides(snapped.guides)
        moveLayerEdit({
          edit: {
            layerId: selected.id,
            x: snapped.x,
            y: snapped.y,
            scale: drag.startScale,
            rotation: drag.startRotation,
          },
        })
        return
      }

      if (drag.handle === 'scale') {
        // Uniform about the centre; Shift lets width and height go their own ways.
        moveLayerEdit({
          edit: {
            layerId: selected.id,
            ...scaleCorner({
              layer: drag.startLayer,
              from: { x: drag.originX, y: drag.originY },
              to: point,
              free: event.shiftKey,
            }),
          },
        })
        return
      }

      if (isEdgeHandle(drag.handle)) {
        // One side only: the opposite edge stays put.
        moveLayerEdit({
          edit: {
            layerId: selected.id,
            ...stretchEdge({
              layer: drag.startLayer,
              edge: drag.handle,
              from: { x: drag.originX, y: drag.originY },
              to: point,
            }),
          },
        })
        return
      }

      const trueAspect = panelTrueAspect({ layer: selected })
      moveLayerEdit({
        edit: {
          layerId: selected.id,
          x: drag.startX,
          y: drag.startY,
          scale: drag.startScale,
          rotation: (() => {
            const rotation =
              // Panel angles run anticlockwise, the layer's rotation clockwise.
              drag.startRotation +
              Math.atan2(drag.originY - drag.startY, (drag.originX - drag.startX) * trueAspect) -
              Math.atan2(point.y - drag.startY, (point.x - drag.startX) * trueAspect)
            // Gently at every 45° (0, 45, 90…), as on the 3D garment; Alt turns freely.
            const turned = event.altKey ? { rotation, snapped: null } : snapTurn({ rotation })
            setTurnSnapped(turned.snapped !== null)
            return turned.rotation
          })(),
        },
      })
      return
    }

    if (event.buttons === 0) {
      return
    }

    event.preventDefault()
    appendStroke({
      point: panelFromEvent({ event: event.nativeEvent, node }),
      pressure:
        event.pressure > 0 && event.pointerType !== 'mouse'
          ? event.pressure
          : undefined,
    })
  }

  function handlePointerUp({
    event,
  }: {
    event: ReactPointerEvent<HTMLCanvasElement>
  }) {
    if (isOtherPointer({ pointerId: event.pointerId }) || pinchRef.current) {
      return
    }

    setReadoutAt(null)
    setTurnSnapped(false)

    const group = groupDragRef.current

    if (group) {
      groupDragRef.current = null

      // A tap on one of several picked, without a drag, picks just that one
      // (a group's tap keeps the group).
      if (!group.moved && group.hitId) {
        selectLayer({ selectedLayerId: group.hitId })
        const word = group.openWord ? useEditorStore.getState().document.layers.find((layer) => layer.id === group.hitId) : null

        if (word?.kind === 'text' && !word.locked) {
          editStartContentRef.current = word.content
          setDraftWord(word.content)
          setEditingWord(true)
        }
      }
      return
    }

    const box = marqueeRef.current
    const node = canvasRef.current

    if (box && node) {
      marqueeRef.current = null
      setMarquee(null)
      const point = panelFromEvent({ event: event.nativeEvent, node })

      // A tap, not a drag: the press already let go of the selection.
      if (!pointerMoved({ originX: box.originX, originY: box.originY, x: point.x, y: point.y })) {
        return
      }

      const candidates = liveDocument.layers.filter(
        (layer): layer is PlaceableLayer =>
          (layer.kind === 'graphic' || layer.kind === 'text' || layer.kind === 'pattern') &&
          layer.panel === panel &&
          layer.visible &&
          !isBaseFill({ layer }) &&
          (layer.kind === 'pattern' || !layer.locked),
      )
      const hits = marqueeHits({
        layers: candidates,
        rect: {
          left: Math.min(box.originX, point.x),
          right: Math.max(box.originX, point.x),
          bottom: Math.min(box.originY, point.y),
          top: Math.max(box.originY, point.y),
        },
        aspect: canvasSize.height / canvasSize.width,
      }).flatMap((layer) => groupMemberIds({ document: liveDocument, layerId: layer.id }))
      const touched = [...new Set(hits)]
      const ids = [...box.base.filter((id) => !touched.includes(id)), ...touched]

      if (ids.length > 0) {
        useEditorStore.getState().selectLayers({ layerIds: ids })
        announce({ message: ids.length === 1 ? '1 item selected.' : `${ids.length} items selected.` })
      }
      return
    }

    const drag = dragRef.current

    if (drag && drag.panel === panel) {
      setSnapGuides([])
      const openWord =
        drag.handle === 'move' && !drag.moved && drag.layerKind === 'text'
      dragRef.current = null
      const onto = drag.handle === 'move' && drag.moved ? panelUnder({ clientX: event.clientX, clientY: event.clientY }) : null
      const edit = useEditorStore.getState().activeLayerEdit

      // Let go over another panel, or its tab: the item moves there.
      if (onto && onto.panel !== panel && edit) {
        // The view follows the item to its new panel.
        useEditorStore.getState().showPanel({ panel: onto.panel })
        useEditorStore.getState().moveLayerToPanel({
          layerId: edit.layerId,
          panel: onto.panel,
          x: onto.point?.x ?? edit.x,
          y: onto.point?.y ?? edit.y,
        })
        return
      }

      endLayerEdit()

      // The readout beside the pointer is hidden from screen readers (it
      // changes every frame); where the item landed is said once, here.
      const landed = useEditorStore.getState().document.layers.find((layer) => layer.id === drag.startLayer.id)

      if (landed && (landed.kind === 'graphic' || landed.kind === 'text' || landed.kind === 'pattern')) {
        const said = placementVoice({ layer: landed, before: drag.startLayer })

        if (said) {
          announce({ message: said })
        }
      }

      if (openWord) {
        const word = selectedPlaceable({
          document: useEditorStore.getState().document,
          selectedLayerId: useEditorStore.getState().selectedLayerId,
        })

        if (word?.kind === 'text') {
          editStartContentRef.current = word.content
          setDraftWord(word.content)
          setEditingWord(true)
        }
      }

      return
    }

    const letGo = panelStrokeLetsGo
    const tapPick = panelTapPick
    panelStrokeLetsGo = false
    panelTapPick = null
    const tap = isTapStroke({ points: useEditorStore.getState().activeStroke?.points ?? [] })

    // A tap on a placed item picks it, as with any other tool; a word opens for typing.
    if (tap && tapPick) {
      const picked = pickTappedLayer({ layerId: tapPick })

      if (picked?.kind === 'text') {
        editStartContentRef.current = picked.content
        setDraftWord(picked.content)
        setEditingWord(true)
      }
      return
    }

    if (letGo && tap) {
      useEditorStore.getState().discardStroke()
      return
    }

    endStroke()
  }

  // A graphic carried by a finger from the library (`graphic-drag.ts`).
  useEffect(() => {
    const node = canvasRef.current

    if (!node) {
      return
    }

    function onTouchDrop(event: Event) {
      const detail = (event as CustomEvent<GraphicDropDetail>).detail
      const target = canvasRef.current

      if (!target) {
        return
      }

      detail.handled = true
      const point = panelFromEvent({ event: detail, node: target })
      onActivate()
      useEditorStore.getState().addGraphic({ src: detail.src, panel, x: point.x, y: point.y })
    }

    node.addEventListener(GRAPHIC_DROP_EVENT, onTouchDrop)
    return () => {
      node.removeEventListener(GRAPHIC_DROP_EVENT, onTouchDrop)
    }
  })

  function endPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (panRef.current?.pointerId === event.pointerId) {
      panRef.current = null
    }
  }

  return (
    <div
      ref={frameRef}
      data-panel-frame={panel}
      // The side being edited is marked by its own outline, in the accent; a red
      // box round it read as the area to design on (client, zip jacket).
      className={cn('relative touch-none overflow-hidden border border-flv-line bg-flv-soft', {
        'cursor-grab': spaceHeld,
      })}
      style={{ aspectRatio: panelAspect, width: `min(100cqw, calc(100cqh * ${panelAspect}))` }}
      // Space + drag, or the middle button, pans a zoomed panel (as in most
      // editors); it never reaches the canvas, so it draws nothing.
      onPointerDownCapture={(event) => {
        if ((event.target as HTMLElement).closest('[data-zoom-control]')) {
          return
        }

        const middle = event.pointerType === 'mouse' && event.button === 1
        const space = spaceHeld && event.pointerType !== 'touch'

        if (!middle && !space) {
          return
        }

        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
      }}
      // No autoscroll on a middle press.
      onMouseDown={(event) => {
        if (event.button === 1) {
          event.preventDefault()
        }
      }}
      onPointerMove={(event) => {
        const pan = panRef.current

        if (!pan || pan.pointerId !== event.pointerId) {
          return
        }

        const rect = event.currentTarget.getBoundingClientRect()
        setView({
          panel,
          view: panBy({
            view,
            dx: (event.clientX - pan.x) / Math.max(1, rect.width),
            dy: (event.clientY - pan.y) / Math.max(1, rect.height),
          }),
        })
        pan.x = event.clientX
        pan.y = event.clientY
      }}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onLostPointerCapture={endPan}
    >
      <div
        data-testid="panel-stage"
        className="absolute inset-0"
        style={
          view.zoom === 1
            ? undefined
            : {
                transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.zoom})`,
                transformOrigin: '0 0',
              }
        }
      >
        <span id={sideDescriptionId} className="sr-only">
          {sideDescription}
        </span>
        <canvas
          ref={canvasRef}
          width={canvasSize.width * resolution}
          height={canvasSize.height * resolution}
          role="img"
          data-panel-target={panel}
          data-garment-shape={shapeState}
          aria-label={`${HOUSE_COPY.designPanel} ${label}${active ? ', active' : ''}`}
          aria-describedby={sideDescriptionId}
          // A tab stop per panel (#163): focusing one makes it the panel a
          // typed word lands on, with no pointer needed.
          tabIndex={0}
          onFocus={() => {
            if (!active) {
              onActivate()
            }
          }}
          className={cn('block h-full w-full touch-none bg-ivory', spaceHeld ? 'cursor-grab' : 'cursor-crosshair')}
          onPointerDown={(event) => {
            handlePointerDown({ event })
          }}
          onDragOver={(event) => {
            if (carriesGraphic({ dataTransfer: event.dataTransfer }) || carriesUpload({ dataTransfer: event.dataTransfer })) {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={(event) => {
            const upload = droppedUpload({ dataTransfer: event.dataTransfer })
            const src = upload ? null : droppedGraphic({ dataTransfer: event.dataTransfer })
            const node = canvasRef.current

            if ((!upload && !src) || !node) {
              return
            }

            // A graphic dragged from the library, or an image from the mood board, lands where it was let go.
            event.preventDefault()
            const point = panelFromEvent({ event: event.nativeEvent, node })
            onActivate()

            if (upload) {
              useEditorStore.getState().addUploadedImage({ ...upload, panel, x: point.x, y: point.y })
            } else if (src) {
              useEditorStore.getState().addGraphic({ src, panel, x: point.x, y: point.y })
            }
          }}
          onPointerMove={(event) => {
            handlePointerMove({ event })
          }}
          onPointerLeave={() => {
            if (!dragRef.current) {
              clearHover()
            }
          }}
          onPointerUp={(event) => {
            handlePointerUp({ event })
          }}
          onPointerCancel={(event) => {
            if (isOtherPointer({ pointerId: event.pointerId }) || pinchRef.current) {
              return
            }

            setReadoutAt(null)

            if (dragRef.current?.panel === panel) {
              dragRef.current = null
            }
            groupDragRef.current = null
            marqueeRef.current = null
            setMarquee(null)
            setSnapGuides([])
            endLayerEdit()
            cancelStroke({ pointerType: event.pointerType })
          }}
        />
        {guides ? <PanelGuideOverlay guides={guides} zoom={view.zoom} /> : null}
        {TrimsOverlay ? (
          <ToolSuspense quiet>
            <TrimsOverlay panel={panel} />
          </ToolSuspense>
        ) : null}
        {snapGuides.length ? <SnapGuideOverlay guides={snapGuides} zoom={view.zoom} /> : null}
        {marquee ? (
          <div
            aria-hidden
            className="pointer-events-none absolute border border-dashed border-flv-accent bg-flv-accent/10"
            style={{
              left: `${marquee.left * 100}%`,
              width: `${(marquee.right - marquee.left) * 100}%`,
              top: `${(1 - marquee.top) * 100}%`,
              height: `${(marquee.top - marquee.bottom) * 100}%`,
            }}
          />
        ) : null}
        {multiHere && !editingWord ? (
          <MultiSelectionToolbar layers={multiLayers} canvasWidth={canvasSize.width} canvasHeight={canvasSize.height} />
        ) : null}
        {!multiHere && selected && selected.panel === panel && selected.visible && !isBaseFill({ layer: selected }) && !editingWord ? (
          <SelectionToolbar
            layer={selected}
            canvasWidth={canvasSize.width}
            canvasHeight={canvasSize.height}
            onEditText={() => {
              if (selected.kind === 'text') {
                editStartContentRef.current = selected.content
                setDraftWord(selected.content)
                setEditingWord(true)
              }
            }}
          />
        ) : null}
        {editingWord && selected?.kind === 'text' && selected.panel === panel ? (
          <WordOnCloth
            layer={selected}
            canvasWidth={canvasSize.width}
            canvasHeight={canvasSize.height}
            draftWord={draftWord}
            setDraftWord={setDraftWord}
            editStartContent={editStartContentRef.current}
            onClose={() => {
              setEditingWord(false)
            }}
            onCommit={({ content }: { content: string }) => {
              updateLayer({
                layerId: selected.id,
                // Blank lines and spaces round the lines go; one line is left as typed.
                patch: { content: content.includes('\n') ? tidyTextContent(content) : content },
              })
            }}
          />
        ) : null}
      </div>
      <SideShapeNote state={shapeState} />
      {readoutAt && selected && dragRef.current?.panel === panel ? (
        <DragReadout at={readoutAt} snapped={turnSnapped && dragRef.current.handle === 'rotate'} text={dragReadout({ layer: selected, handle: dragRef.current.handle })} />
      ) : null}
    </div>
  )
}

/** How long a side's shape may take before its placeholder says so: most land well inside it. */
const SHAPE_NOTE_AFTER_MS = 500

const SHAPE_NOTES: Record<Exclude<SideShapeState, 'shaped'>, string> = {
  pending: 'Loading this side…',
  empty: 'No part of this garment prints on this side.',
  missing: 'This side’s shape didn’t load. Check your connection.',
}

/** What a side with no shape to draw says in its place; it never takes a press. */
function SideShapeNote({ state }: { state: SideShapeState }) {
  const [waited, setWaited] = useState(false)
  const pending = state === 'pending'

  useEffect(() => {
    if (!pending) {
      return
    }

    const timer = setTimeout(() => setWaited(true), SHAPE_NOTE_AFTER_MS)
    return () => {
      clearTimeout(timer)
      setWaited(false)
    }
  }, [pending])

  if (state === 'shaped' || (pending && !waited)) {
    return null
  }

  return (
    <p data-testid="side-shape-note" className={cn('pointer-events-none absolute inset-0 grid place-items-center p-4 text-center', chromeMutedClass())}>
      {SHAPE_NOTES[state]}
    </p>
  )
}

/** The size or angle of the mark being dragged, beside the pointer. */
function DragReadout({ at, text, snapped = false }: { at: { x: number; y: number }; text: string | null; snapped?: boolean }) {
  if (!text) {
    return null
  }

  return (
    <span
      aria-hidden
      data-testid="drag-readout"
      data-snapped={snapped}
      className={cn(
        'pointer-events-none absolute z-10 rounded-full px-2 py-0.5 font-body text-[11px] whitespace-nowrap text-white tabular-nums',
        snapped ? 'bg-flv-accent' : 'bg-flv-ink/85',
      )}
      style={{ left: at.x + 14, top: at.y + 14 }}
    >
      {text}
    </span>
  )
}

export function PaintCanvas({
  layout = 'single',
}: {
  layout?: 'single' | 'quad'
}) {
  const phoneCanvasRef = useRef<HTMLCanvasElement | null>(null)
  // One canvas per panel; template-built garments have their own panels.
  const canvasRefMap = useRef(new Map<PanelId, RefObject<HTMLCanvasElement | null>>())
  const dragRef = useRef<DragState | null>(null)
  const editStartContentRef = useRef('')
  const documentState = useEditorStore((state) => state.document)
  const activeStroke = useEditorStore((state) => state.activeStroke)
  const activeLayerEdit = useEditorStore((state) => state.activeLayerEdit)
  const selectedLayerId = useEditorStore((state) => state.selectedLayerId)
  useLoadSideShapes({ document: documentState })
  const garmentId = useEditorStore((state) => state.garmentId)
  const paintPanel = useEditorStore((state) => state.paintPanel)
  const panels = garmentPanels({ garmentId })
  const paintTool = useEditorStore((state) => state.paintTool)
  const designTool = useEditorStore((state) => state.designTool)
  const textFace = useEditorStore((state) => state.textFace)
  const textScale = useEditorStore((state) => state.textScale)
  const typeDraft = useEditorStore((state) => state.typeDraft)
  const showPanel = useEditorStore((state) => state.showPanel)
  const flashPanel = useEditorStore((state) => state.flashPanel)
  const layerImages = useLayerImages({ document: documentState })
  // Words draw in a fallback until their face loads, then redraw (#155).
  const textFaces = useTextFacesVersion()
  // Its own cache: the 2D panel draws pending words in a stand-in face.
  const [liveAtlas] = useState(() => createLiveAtlas())
  const [draftWord, setDraftWord] = useState('')
  const [editingWord, setEditingWord] = useState(false)
  const lgUp = useStudioWide()
  const liveDocument = applyLayerEdit({
    document: documentState,
    edit: activeLayerEdit,
  })
  const selected = selectedPlaceable({
    document: liveDocument,
    selectedLayerId,
  })
  const quad = layout === 'quad'
  const mountedPanels = paintSurfacePanels({
    layout,
    paintPanel,
    panels,
    lgUp,
  })
  const canvasRefFor = (panel: PanelId) => {
    let ref = canvasRefMap.current.get(panel)

    if (!ref) {
      ref = createRef<HTMLCanvasElement>()
      canvasRefMap.current.set(panel, ref)
    }

    return ref
  }
  const outlineOnly = useEditorStore((state) => state.outlineOnly)
  const setOutlineOnly = useEditorStore((state) => state.setOutlineOnly)
  const viewDocument = useMemo(
    () => (outlineOnly ? outlineViewDocument({ document: liveDocument }) : liveDocument),
    [liveDocument, outlineOnly],
  )
  const atlas = useMemo(() => {
    if (typeof document === 'undefined') {
      return null
    }

    const buffer = liveAtlas({
      document: viewDocument,
      extraStroke: activeStroke,
      extraStrokeLayerId: liveStrokeLayerId({ stroke: activeStroke }),
      width: 512,
      height: 512,
      images: layerImages,
      fontVersion: textFaces,
    })
    const scratch = document.createElement('canvas')
    scratch.width = buffer.width
    scratch.height = buffer.height
    const image = new ImageData(
      new Uint8ClampedArray(buffer.pixels),
      buffer.width,
      buffer.height,
    )
    scratch.getContext('2d')?.putImageData(image, 0, 0)
    return scratch
  }, [activeStroke, layerImages, liveAtlas, textFaces, viewDocument])

  useEffect(() => {
    if (!selected || selected.kind !== 'text') {
      setEditingWord(false)
    }
  }, [selected])

  // Space held: the hand that pans a zoomed panel (Space + drag).
  useEffect(() => {
    const views = usePanelViews.getState

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey || !spaceStartsPan({ target: event.target })) {
        return
      }

      // No page scroll while the hand is held.
      event.preventDefault()

      if (!views().spaceHeld) {
        views().setSpaceHeld({ spaceHeld: true })
      }
    }

    function release(event?: KeyboardEvent) {
      if ((!event || event.key === ' ') && views().spaceHeld) {
        views().setSpaceHeld({ spaceHeld: false })
      }
    }

    function onBlur() {
      release()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', onBlur)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', onBlur)
      release()
    }
  }, [])

  function surfaceProps({
    panel,
    canvasRef,
  }: {
    panel: PanelId
    canvasRef: RefObject<HTMLCanvasElement | null>
  }) {
    return {
      panel,
      label: panels.find((entry) => entry.id === panel)?.label ?? panel,
      active: paintPanel === panel,
      canvasRef,
      atlas,
      liveDocument,
      documentState,
      activeStroke,
      selected,
      paintTool,
      designTool,
      typeDraft,
      textFace,
      textScale,
      dragRef,
      editStartContentRef,
      editingWord,
      draftWord,
      setDraftWord,
      setEditingWord,
      onActivate: () => {
        // Moving to another side lights it on the garment; working on the
        // same side doesn't flash on every stroke.
        if (useEditorStore.getState().paintPanel !== panel) {
          flashPanel({ panel })
        }

        // A new side also turns the 3D view to it.
        showPanel({ panel })
      },
    }
  }

  const labelOf = (panel: PanelId) => panels.find((entry) => entry.id === panel)?.label ?? panel
  // At lg the sides show one at a time (large, with thumbnails of the rest) or all at once.
  const sideView = useStudioMode((state) => state.sideView)
  const setSideView = useStudioMode((state) => state.setSideView)
  const panelViews = usePanelViews((state) => state.views)
  const wide = quad && lgUp
  const allSides = wide && sideView === 'all'
  const focusSide = (panel: PanelId) => {
    showPanel({ panel })
    // Show which piece of the garment that is.
    flashPanel({ panel })
  }

  return (
    // The selection toolbars stay inside this box (`useFollowAnchor`), off the tools beside it.
    <aside className="flv-panel flex h-full min-h-80 flex-col gap-3 p-3" data-toolbar-bounds>
      {/* The sides' shapes as traced from the model, even when no 3D view is mounted to read them from. */}
      {documentState.modelSrc && documentState.panelUv && !documentState.pattern ? (
        <ToolSuspense quiet onRetry={forgetFailedModel}>
          <PanelShapeLoader modelSrc={documentState.modelSrc} panelUv={documentState.panelUv} />
        </ToolSuspense>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          {/* One side large: its name heads it, as each side's does in the grid. */}
          <p className={chromeKickerClass()}>{wide && !allSides ? labelOf(paintPanel) : 'Every side'}</p>
          {/* A busy print can hide the garment's shape while drawing (tester, 22 Nov). */}
          <button
            type="button"
            aria-pressed={outlineOnly}
            onClick={() => setOutlineOnly({ outlineOnly: !outlineOnly })}
            className={cn('inline-flex min-h-11 items-center', chromeTextClass(), {
              'text-flv-accent': outlineOnly,
              'text-flv-muted hover:text-flv-accent': !outlineOnly,
            })}
          >
            Hide print
          </button>
        </div>
        {wide ? (
          <RadioGroup aria-label="Sides shown" className="flex shrink-0 rounded-full border border-flv-line p-0.5">
            {(['one', 'all'] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                role="radio"
                aria-checked={sideView === choice}
                data-tip={choice === 'one' ? 'Work on one side, large' : 'See every side at once'}
                onClick={() => setSideView({ sideView: choice })}
                className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-body text-sm', {
                  'bg-flv-soft font-medium text-flv-ink': sideView === choice,
                  'text-flv-muted hover:text-flv-accent': sideView !== choice,
                })}
              >
                {choice === 'one' ? <Square aria-hidden className="size-3.5" /> : <LayoutGrid aria-hidden className="size-3.5" />}
                {choice === 'one' ? 'One side' : 'All sides'}
              </button>
            ))}
          </RadioGroup>
        ) : (
          <SideTabs panels={panels} paintPanel={paintPanel} onPick={focusSide} />
        )}
      </div>
      {allSides ? (
        <div
          className="grid min-h-0 flex-1 grid-cols-2 gap-2"
          // Two per row: the tee's four panels, or a template's own (a hood, a skirt).
          style={{ gridTemplateRows: `repeat(${Math.ceil(mountedPanels.length / 2)}, minmax(0, 1fr))` }}
        >
          {mountedPanels.map((panelId) => {
            const zoomed = panelViewOf({ views: panelViews, panel: panelId }).zoom > 1

            return (
              <div key={panelId} className="flex min-h-0 flex-col gap-1">
                <div className="flex min-h-9 items-center justify-between gap-2">
                  {/* Its name opens it large, the one side to work on. */}
                  <button
                    type="button"
                    aria-label={`Show ${labelOf(panelId)} large`}
                    data-tip="Show this side large"
                    onClick={() => {
                      focusSide(panelId)
                      setSideView({ sideView: 'one' })
                    }}
                    className={cn('group inline-flex min-h-9 items-center gap-1.5', chromeTextClass(), {
                      'text-flv-accent': paintPanel === panelId,
                      'text-flv-muted hover:text-flv-accent': paintPanel !== panelId,
                    })}
                  >
                    {labelOf(panelId)}
                    <Maximize2 aria-hidden className="size-3.5 opacity-60 group-hover:opacity-100" />
                  </button>
                  {/* The active panel's zoom; another panel's too while it is zoomed, to Fit it. */}
                  {paintPanel === panelId || zoomed ? <ZoomControl panel={panelId} label={labelOf(panelId)} /> : null}
                </div>
                <div className={PANEL_FRAME_CLASS}>
                  <PaintSurface
                    {...surfaceProps({
                      panel: panelId,
                      canvasRef: canvasRefFor(panelId),
                    })}
                  />
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <>
          <div className={PANEL_FRAME_CLASS}>
            <PaintSurface
              {...surfaceProps({
                panel: paintPanel,
                canvasRef: phoneCanvasRef,
              })}
            />
          </div>
          {/* Below the side, never on it: the other sides to switch to, and the zoom.
              Short of room the zoom drops to its own line rather than cut the
              last side off (beta pass, 2 Dec). */}
          {/* On a phone the picked item's toolbar, wider than the side, docks in this row rather than on the cloth (`dockToolbar`). */}
          <div className="group/dock flex flex-wrap items-end justify-between gap-3" data-toolbar-dock>
            {wide ? (
              <SideStrip panels={panels} paintPanel={paintPanel} atlas={atlas} document={documentState} onPick={focusSide} />
            ) : (
              <span />
            )}
            <div className="ml-auto group-data-docked/dock:invisible">
              <ZoomControl panel={paintPanel} label={labelOf(paintPanel)} />
            </div>
          </div>
        </>
      )}
    </aside>
  )
}

type SidePicker = {
  panels: readonly { id: PanelId; label: string }[]
  paintPanel: PanelId
  onPick: (panel: PanelId) => void
}

/** The sides by name, to switch between them: one at a time below lg. */
function SideTabs({ panels, paintPanel, onPick }: SidePicker) {
  return (
    <nav aria-label={HOUSE_COPY.draw} className="flex flex-wrap justify-end gap-x-3">
      {panels.map((panel) => (
        <button
          key={panel.id}
          type="button"
          // An item dragged onto a tab moves to that panel.
          data-panel-target={panel.id}
          aria-pressed={paintPanel === panel.id}
          onClick={() => onPick(panel.id)}
          className={cn('inline-flex min-h-11 items-center gap-1.5', chromeTextClass(), {
            'text-flv-accent': paintPanel === panel.id,
            'text-flv-muted hover:text-flv-accent': paintPanel !== panel.id,
          })}
        >
          <PanelShapeIcon panel={panel.id} />
          {panel.label}
        </button>
      ))}
    </nav>
  )
}

/** A thumbnail's height on screen, in CSS pixels. */
const THUMB_HEIGHT = 56

/**
 * Every side as a small picture under the one being worked on (studio
 * workspace, 2 Dec), as page thumbnails are in Canva: press one to work on
 * it. Named and pressed like the tabs, and an item dragged onto one moves
 * to that side.
 */
function SideStrip({
  panels,
  paintPanel,
  atlas,
  document: designDocument,
  onPick,
}: SidePicker & { atlas: HTMLCanvasElement | null; document: DesignDocument }) {
  return (
    <nav aria-label={HOUSE_COPY.draw} className="-mb-1 flex min-w-0 gap-2 overflow-x-auto pb-1">
      {panels.map((panel) => (
        <button
          key={panel.id}
          type="button"
          data-panel-target={panel.id}
          aria-pressed={paintPanel === panel.id}
          // "Back side", not just "Back": only the camera's view is called Back (tester pass 3).
          aria-label={`${panel.label} side`}
          onClick={() => onPick(panel.id)}
          className={cn('flex shrink-0 flex-col items-center gap-1 rounded-lg border p-1 font-body text-xs', {
            'border-flv-accent text-flv-accent': paintPanel === panel.id,
            'border-flv-line text-flv-muted hover:border-flv-accent hover:text-flv-accent': paintPanel !== panel.id,
          })}
        >
          <SideThumb panel={panel.id} atlas={atlas} document={designDocument} />
          {panel.label}
        </button>
      ))}
    </nav>
  )
}

/** One side's print on its cloth, small, in the garment's shape; a picture only, so the button is named by its label. */
function SideThumb({ panel, atlas, document: designDocument }: { panel: PanelId; atlas: HTMLCanvasElement | null; document: DesignDocument }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const aspect = designDocument.panelAspects?.[panel] ?? DEFAULT_PANEL_ASPECT
  const height = THUMB_HEIGHT * 2
  const width = Math.round(height * aspect)
  const ground = clothColorOf({ document: designDocument })
  const { state: shapeState, triangles, key: shapeKey } = useSideShape({ document: designDocument, panel })

  useEffect(() => {
    const canvas = ref.current

    if (!canvas || !atlas) {
      return
    }

    paintPanelSurface({
      canvas,
      atlas,
      panel,
      selected: null,
      rects: designDocument.panelUv,
      ground,
      mask: triangles ? panelShapeMask({ src: shapeKey, panel, triangles, width, height }) : null,
      outline: triangles ? panelOutline({ src: shapeKey, panel, triangles, width, height, color: OUTLINE_COLOR, lineWidth: 1 }) : null,
    })
  }, [atlas, designDocument.panelUv, ground, height, panel, shapeKey, triangles, width])

  return (
    <canvas
      ref={ref}
      aria-hidden
      data-garment-shape={shapeState}
      width={width}
      height={height}
      className="block rounded-sm bg-ivory"
      style={{ height: THUMB_HEIGHT, width: THUMB_HEIGHT * aspect }}
    />
  )
}
