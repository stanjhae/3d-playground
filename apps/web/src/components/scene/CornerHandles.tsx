import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { type Camera, type Mesh, type Object3D, Raycaster, Vector3 } from 'three'

import type { LayerEdge } from '../../lib/layer-hit'
import { axisRatios } from '../../lib/resize-3d'
import { resizePivot, type ResizeAnchors } from '../../lib/resize-pivot'
import {
  FRAME_CORNER_DOT_PX,
  FRAME_EDGE_DOT_PX,
  FRAME_HANDLE_NAMES,
  FRAME_ROTATE_DOT_PX,
  FRAME_CORNERS,
  frameMirrored,
  framePoints,
  turnFromDrag,
} from '../../lib/selection-frame'
import { activateFrameSource, reportFrame, useSurfaceGuides } from '../../lib/selection-frame-store'
import { reachOnSurface, type SurfaceMap } from '../../lib/trims/surface-map'

/** What the handles sit on: the selected item's corners and centre, as panel points. */
export type HandleTarget = {
  /** Who it is; a drag ends if it changes. */
  key: string
  panel: string
  centre: Point
  /** Top-left, top-right, bottom-right, bottom-left. */
  corners: readonly [Point, Point, Point, Point]
  /**
   * What stays put while a corner is dragged: the centre (an image or
   * word, as on its flat side) or the opposite corner (a pocket or button).
   */
  pivot: 'centre' | 'opposite'
  /**
   * Mid-side handles that stretch one side, the opposite one staying put
   * (a word or an image, as its flat side's square handles).
   */
  edges?: boolean
  /**
   * Whether a corner lets width and height go their own ways, as on its
   * flat side: with Shift (`true`), or always (`'always'`, a drawn
   * garment's pocket, as the Pattern editor's sheet resizes it).
   */
  free?: boolean | 'always'
  /**
   * A rotate handle on a stalk above the top edge (a word or an image, as
   * on its flat side); a pocket or button doesn't turn.
   */
  rotates?: boolean
}

/**
 * A drag's progress. `ratio`: the pointer's distance on screen from the
 * fixed point over its distance at the press. `free`: with Shift on a
 * corner that allows it, the same along the item's width and its height
 * apart. `edge`: an edge handle's drag, `ratio` then being along that
 * side's axis only.
 */
export type CornerDrag = {
  corner: number
  ratio: number
  free?: { x: number; y: number }
  edge?: LayerEdge
  /** The rotate handle's drag: the turn on the cloth since the press (radians, clockwise as it faces out). `snap` false with Alt held. */
  turn?: number
  snap?: boolean
}

/** What `onBegin` is told the rotate handle is, in place of a corner's index. */
export const ROTATE_HANDLE = -1

/** The mid-side handles, in order after the four corners: each sits between two corners. */
export const HANDLE_EDGES: readonly { edge: LayerEdge; between: readonly [number, number]; opposite: number }[] = [
  { edge: 'top', between: [0, 1], opposite: 2 },
  { edge: 'right', between: [1, 2], opposite: 3 },
  { edge: 'bottom', between: [2, 3], opposite: 0 },
  { edge: 'left', between: [3, 0], opposite: 1 },
]

/** A finger's width: the least a handle answers to (WCAG 2.5.8 asks 24; the studio keeps 44). */
export const HANDLE_TARGET_PX = 44
/** The dot drawn at the corner (the flat side's own size, `selection-frame.ts`). */
const HANDLE_DOT_PX = FRAME_CORNER_DOT_PX
/** The square drawn at a side's middle (squares, as the flat side's, told apart from the round corners). */
const EDGE_DOT_PX = FRAME_EDGE_DOT_PX
const SVG_NS = 'http://www.w3.org/2000/svg'
/** The turning-arrow icon inside the rotate handle (as lucide's rotate-cw). */
const ROTATE_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>'
/**
 * Handles of a small item are kept at least this far from its centre on
 * screen, so they don't sit on each other and a pinch started on the item's
 * middle lands on the item, not on a handle (about 40 px each way on a diagonal).
 */
const HANDLE_SPREAD_PX = 56
/** How far past side-on (cosine) the cloth under a handle may turn before it hides. */
export const FACING_SLACK = 0.2
/** How much nearer than a handle's corner other cloth may be before it hides the handle (the scene's units, metres). */
const OCCLUSION_SLACK = 0.03
/** A ratio is never measured against less than this many pixels from the fixed point. */
const MIN_REACH_PX = 6

const CURSORS = ['nwse-resize', 'nesw-resize', 'nwse-resize', 'nesw-resize'] as const
const EDGE_CURSORS: Record<LayerEdge, string> = { top: 'ns-resize', bottom: 'ns-resize', left: 'ew-resize', right: 'ew-resize' }

type Point = { x: number; y: number }
/** Where an item's corners, side middles and centre fall on screen (`ResizeAnchors` with its sides). */
type Placed = ResizeAnchors & {
  edges: readonly (Point | null)[]
  /** The middle the rotate handle turns round, on screen, and whether the frame is seen mirrored there. */
  turn: { centre: Point; mirrored: boolean } | null
}
const NOTHING_PLACED: Placed = { corners: [null, null, null, null], centre: null, edges: [null, null, null, null], turn: null }

/** The item's width and height as they fall on screen: top-left to top-right, bottom-left to top-left (or the other pair). */
function screenAxes(corners: readonly (Point | null)[]) {
  const [a, b, c, d] = corners
  const pick = (p: Point | null | undefined, q: Point | null | undefined, r: Point | null | undefined, s: Point | null | undefined) =>
    p && q ? { x: q.x - p.x, y: q.y - p.y } : r && s ? { x: s.x - r.x, y: s.y - r.y } : null
  const across = pick(a, b, d, c)
  const up = pick(d, a, c, b)
  return across && up ? { across, up } : null
}

/**
 * Corner handles on the 3D garment for the selected item (client clips 8
 * and 13: "drag the corner, like in Word or Excel"). Each corner is the
 * item's panel point laid on the garment's surface (`surface-map.ts`, the
 * mapping prints and trims use), projected to the screen each frame, and
 * drawn as a page element over the canvas: a constant 44 px target
 * whatever the zoom. A handle on cloth turned away from the camera, or
 * hidden behind another part, hides.
 *
 * A drag never reaches the canvas, so it never starts an orbit, a stroke
 * or a cloth drag. It reports a ratio: the pointer's distance on screen
 * from the fixed point (`HandleTarget.pivot`) over its distance at the
 * press. The caller turns that into the same edit as the flat side's
 * corner and commits once at the end, one undo step.
 */
export function CornerHandles({
  map,
  frame,
  target,
  onBegin,
  onDrag,
  onEnd,
}: {
  map: SurfaceMap | null
  /** The object whose local frame the map is in (the garment's root). */
  frame: Object3D
  target: HandleTarget | null
  onBegin: (corner: number) => void
  onDrag: (drag: CornerDrag) => void
  onEnd: (result: { cancelled: boolean }) => void
}) {
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)
  const getThree = useThree((state) => state.get)
  // Each set of handles reports its own frame (the studio's, a Pattern garment's), so one never clears another's.
  const source = `scene:${useId()}`
  const layer = useRef<HTMLDivElement | null>(null)
  const handles = useRef<HTMLDivElement[]>([])
  // The last screen place of each corner and of the centre, in canvas pixels,
  // seen or not (a drag's fixed point may be round the side); null off the cloth.
  const placed = useRef<Placed>(NOTHING_PLACED)
  const drag = useRef<{
    pointerId: number
    corner: number
    edge: LayerEdge | null
    pivot: Point
    from: Point
    key: string
    element: HTMLElement
    /** The item's axes on screen at the press, for a drag that doesn't keep proportions. */
    axes: { across: Point; up: Point } | null
    free: boolean | 'always'
    /** The rotate handle's drag: turning round `pivot`, seen mirrored or not. */
    rotate: { mirrored: boolean } | null
  } | null>(null)
  const latest = useRef({ target, map, onBegin, onDrag, onEnd })
  latest.current = { target, map, onBegin, onDrag, onEnd }

  // The handles' layer, over the canvas, built once.
  useLayoutEffect(() => {
    const host = gl.domElement.parentElement

    if (!host) {
      return
    }

    const root = document.createElement('div')
    root.dataset.resizeHandles = ''
    // Each handle is named; a drag is by pointer, and the keys do the same
    // without one (arrows nudge, ⌘/Ctrl + arrows resize, Alt + ← → turn).
    root.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1'
    const made: HTMLDivElement[] = []
    const name = (handle: HTMLElement, label: string, keys: string) => {
      handle.setAttribute('role', 'button')
      handle.setAttribute('aria-label', label)
      handle.setAttribute('aria-keyshortcuts', keys)
      handle.tabIndex = -1
    }
    // The stalk and any snap guides, drawn under the handles.
    const lines = document.createElementNS(SVG_NS, 'svg')
    lines.dataset.frameLines = ''
    lines.setAttribute('aria-hidden', 'true')
    lines.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible'
    root.appendChild(lines)

    for (let corner = 0; corner < 4; corner += 1) {
      const handle = document.createElement('div')
      handle.dataset.resizeHandle = String(corner)
      name(handle, FRAME_HANDLE_NAMES[FRAME_CORNERS[corner]!], 'Control+ArrowUp Control+ArrowDown Meta+ArrowUp Meta+ArrowDown')
      handle.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        `width:${HANDLE_TARGET_PX}px`,
        `height:${HANDLE_TARGET_PX}px`,
        `margin:${-HANDLE_TARGET_PX / 2}px 0 0 ${-HANDLE_TARGET_PX / 2}px`,
        'display:none',
        'pointer-events:auto',
        'touch-action:none',
        `cursor:${CURSORS[corner]}`,
        '-webkit-tap-highlight-color:transparent',
      ].join(';')
      const dot = document.createElement('span')
      dot.style.cssText = [
        'position:absolute',
        `left:${(HANDLE_TARGET_PX - HANDLE_DOT_PX) / 2}px`,
        `top:${(HANDLE_TARGET_PX - HANDLE_DOT_PX) / 2}px`,
        `width:${HANDLE_DOT_PX}px`,
        `height:${HANDLE_DOT_PX}px`,
        'box-sizing:border-box',
        'border-radius:9999px',
        'background:#fff',
        'border:2px solid var(--color-flv-accent, #e8572a)',
        'box-shadow:0 1px 3px rgb(0 0 0 / 0.35)',
      ].join(';')
      handle.appendChild(dot)
      root.appendChild(handle)
      made.push(handle)
    }

    for (const { edge } of HANDLE_EDGES) {
      const handle = document.createElement('div')
      handle.dataset.resizeEdge = edge
      name(handle, FRAME_HANDLE_NAMES[edge], 'Control+ArrowUp Control+ArrowDown Meta+ArrowUp Meta+ArrowDown')
      handle.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        `width:${HANDLE_TARGET_PX}px`,
        `height:${HANDLE_TARGET_PX}px`,
        `margin:${-HANDLE_TARGET_PX / 2}px 0 0 ${-HANDLE_TARGET_PX / 2}px`,
        'display:none',
        'pointer-events:auto',
        'touch-action:none',
        `cursor:${EDGE_CURSORS[edge]}`,
        '-webkit-tap-highlight-color:transparent',
      ].join(';')
      const dot = document.createElement('span')
      dot.style.cssText = [
        'position:absolute',
        `left:${(HANDLE_TARGET_PX - EDGE_DOT_PX) / 2}px`,
        `top:${(HANDLE_TARGET_PX - EDGE_DOT_PX) / 2}px`,
        `width:${EDGE_DOT_PX}px`,
        `height:${EDGE_DOT_PX}px`,
        'box-sizing:border-box',
        'border-radius:3px',
        'background:#fff',
        'border:2px solid var(--color-flv-accent, #e8572a)',
        'box-shadow:0 1px 3px rgb(0 0 0 / 0.35)',
      ].join(';')
      handle.appendChild(dot)
      root.appendChild(handle)
      made.push(handle)
    }

    // The rotate handle: a round button with a turning arrow, on a stalk above the frame.
    {
      const handle = document.createElement('div')
      handle.dataset.rotateHandle = ''
      name(handle, FRAME_HANDLE_NAMES.rotate, 'Alt+ArrowLeft Alt+ArrowRight')
      handle.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        `width:${HANDLE_TARGET_PX}px`,
        `height:${HANDLE_TARGET_PX}px`,
        `margin:${-HANDLE_TARGET_PX / 2}px 0 0 ${-HANDLE_TARGET_PX / 2}px`,
        'display:none',
        'pointer-events:auto',
        'touch-action:none',
        'cursor:grab',
        '-webkit-tap-highlight-color:transparent',
      ].join(';')
      const dot = document.createElement('span')
      dot.innerHTML = ROTATE_ICON
      dot.style.cssText = [
        'position:absolute',
        `left:${(HANDLE_TARGET_PX - FRAME_ROTATE_DOT_PX) / 2}px`,
        `top:${(HANDLE_TARGET_PX - FRAME_ROTATE_DOT_PX) / 2}px`,
        `width:${FRAME_ROTATE_DOT_PX}px`,
        `height:${FRAME_ROTATE_DOT_PX}px`,
        'box-sizing:border-box',
        'display:grid',
        'place-items:center',
        'border-radius:9999px',
        'background:#fff',
        'color:var(--color-flv-accent, #e8572a)',
        'border:2px solid var(--color-flv-accent, #e8572a)',
        'box-shadow:0 1px 3px rgb(0 0 0 / 0.35)',
      ].join(';')
      handle.appendChild(dot)
      // The angle while turning, filled when it holds a snap.
      const readout = document.createElement('span')
      readout.dataset.turnReadout = ''
      readout.style.cssText = 'position:absolute;left:50%;bottom:100%;transform:translate(-50%,-2px);display:none;padding:1px 6px;border-radius:9999px;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;background:#fff;color:#0b0d12;box-shadow:0 1px 3px rgb(0 0 0 / 0.3)'
      handle.appendChild(readout)
      root.appendChild(handle)
      made.push(handle)
    }

    host.appendChild(root)
    layer.current = root
    handles.current = made

    return () => {
      root.remove()
      layer.current = null
      handles.current = []
    }
  }, [gl])

  // The pointer: down on a handle, followed until it lifts. Every event
  // stops here, so the canvas (orbit, cloth, pointer-missed) never hears it.
  useEffect(() => {
    const made = handles.current
    // Fingers down anywhere, seen first (window, capture).
    const fingers = new Set<number>()
    const stop = (event: Event) => {
      event.stopPropagation()
    }

    function onDown(event: PointerEvent) {
      const element = event.currentTarget as HTMLElement
      activateFrameSource({ source: 'scene' })

      if (element.dataset.rotateHandle !== undefined) {
        const turn = placed.current.turn
        event.stopPropagation()
        event.preventDefault()

        if (!turn || event.button > 0 || drag.current || !latest.current.target || (event.pointerType === 'touch' && fingers.size > 1)) {
          return
        }

        const rect = gl.domElement.getBoundingClientRect()

        try {
          element.setPointerCapture(event.pointerId)
        } catch {
          // Not tracked any more; the drag still follows its moves here.
        }

        drag.current = {
          pointerId: event.pointerId,
          corner: ROTATE_HANDLE,
          edge: null,
          pivot: turn.centre,
          from: { x: event.clientX - rect.left, y: event.clientY - rect.top },
          key: latest.current.target.key,
          element,
          axes: null,
          free: false,
          rotate: { mirrored: turn.mirrored },
        }
        element.style.cursor = 'grabbing'
        latest.current.onBegin(ROTATE_HANDLE)
        return
      }

      const side = HANDLE_EDGES.findIndex((entry) => entry.edge === element.dataset.resizeEdge)
      const edge = side >= 0 ? HANDLE_EDGES[side]! : null
      // An edge's drag is told to the caller as the corner it moves away from the middle of (its first).
      const corner = edge ? edge.between[0] : Number(element.dataset.resizeHandle)
      const { target: current } = latest.current
      // An edge measures from the opposite side's middle, else the centre.
      const pivot = !current
        ? null
        : edge
          ? (placed.current.edges[edge.opposite] ?? resizePivot({ pivot: 'centre', corner, anchors: placed.current }))
          : resizePivot({ pivot: current.pivot, corner, anchors: placed.current })

      // A handle is drawn only with a fixed point to measure from, so this is
      // a frame's race: the press is not taken, rather than taken and dropped.
      if (!pivot) {
        return
      }

      event.stopPropagation()
      event.preventDefault()

      // A finger landing while another is down is half of a pinch (ClothTwoFinger's), not a resize.
      if (event.button > 0 || drag.current || !current || (event.pointerType === 'touch' && fingers.size > 1)) {
        return
      }

      const rect = gl.domElement.getBoundingClientRect()
      const from = { x: event.clientX - rect.left, y: event.clientY - rect.top }

      try {
        element.setPointerCapture(event.pointerId)
      } catch {
        // Not tracked any more; the drag still follows its moves here.
      }

      drag.current = { pointerId: event.pointerId, corner, edge: edge?.edge ?? null, pivot, from, key: current.key, element, axes: screenAxes(placed.current.corners), free: current.free ?? false, rotate: null }
      latest.current.onBegin(corner)
    }

    function onMove(event: PointerEvent) {
      const held = drag.current
      event.stopPropagation()

      if (!held || held.pointerId !== event.pointerId) {
        return
      }

      event.preventDefault()

      if (latest.current.target?.key !== held.key) {
        finish(event, true)
        return
      }

      const rect = gl.domElement.getBoundingClientRect()
      const to = { x: event.clientX - rect.left, y: event.clientY - rect.top }

      if (held.rotate) {
        const turn = turnFromDrag({ centre: held.pivot, from: held.from, to, start: 0, mirrored: held.rotate.mirrored })
        latest.current.onDrag({ corner: ROTATE_HANDLE, ratio: 1, turn, snap: !event.altKey })
        invalidate()
        return
      }

      const ratio = Math.hypot(to.x - held.pivot.x, to.y - held.pivot.y) / Math.max(MIN_REACH_PX, Math.hypot(held.from.x - held.pivot.x, held.from.y - held.pivot.y))
      // An edge, or a corner with Shift where its flat side allows it: along the item's own axes.
      const apart = (held.edge || held.free === 'always' || (held.free && event.shiftKey)) && held.axes ? axisRatios({ pivot: held.pivot, from: held.from, to, ...held.axes }) : null

      if (held.edge) {
        const horizontal = held.edge === 'left' || held.edge === 'right'
        latest.current.onDrag({ corner: held.corner, ratio: apart ? (horizontal ? apart.x : apart.y) : ratio, edge: held.edge })
      } else {
        latest.current.onDrag({ corner: held.corner, ratio, ...(apart ? { free: apart } : {}) })
      }

      invalidate()
    }

    function finish(event: PointerEvent, cancelled: boolean) {
      const held = drag.current
      event.stopPropagation()

      if (!held || held.pointerId !== event.pointerId) {
        return
      }

      drag.current = null

      if (held.rotate) {
        held.element.style.cursor = 'grab'
      }

      try {
        held.element.releasePointerCapture(event.pointerId)
      } catch {
        // Already let go.
      }

      latest.current.onEnd({ cancelled })
      invalidate()
    }

    const onUp = (event: PointerEvent) => finish(event, false)
    const onCancel = (event: PointerEvent) => finish(event, true)

    // A second finger while a handle is held lets the handle go, so the pinch takes over.

    function onFingerDown(event: PointerEvent) {
      // A press on the garment makes it the surface the action bar follows.
      if (event.target instanceof Node && gl.domElement.parentElement?.contains(event.target)) {
        activateFrameSource({ source: 'scene' })
      }

      if (event.pointerType !== 'touch') {
        return
      }

      fingers.add(event.pointerId)
      const held = drag.current

      if (held && held.pointerId !== event.pointerId) {
        drag.current = null

        if (held.rotate) {
          held.element.style.cursor = 'grab'
        }

        try {
          held.element.releasePointerCapture(held.pointerId)
        } catch {
          // Already let go.
        }

        latest.current.onEnd({ cancelled: true })
        invalidate()
      }
    }

    function onFingerUp(event: PointerEvent) {
      fingers.delete(event.pointerId)
    }

    window.addEventListener('pointerdown', onFingerDown, { capture: true })
    window.addEventListener('pointerup', onFingerUp, { capture: true })
    window.addEventListener('pointercancel', onFingerUp, { capture: true })

    for (const handle of made) {
      handle.addEventListener('pointerdown', onDown)
      handle.addEventListener('pointermove', onMove)
      handle.addEventListener('pointerup', onUp)
      handle.addEventListener('pointercancel', onCancel)
      handle.addEventListener('lostpointercapture', onUp)
      handle.addEventListener('click', stop)
      handle.addEventListener('dblclick', stop)
      handle.addEventListener('contextmenu', (event) => event.preventDefault())
    }

    return () => {
      window.removeEventListener('pointerdown', onFingerDown, { capture: true })
      window.removeEventListener('pointerup', onFingerUp, { capture: true })
      window.removeEventListener('pointercancel', onFingerUp, { capture: true })

      for (const handle of made) {
        handle.removeEventListener('pointerdown', onDown)
        handle.removeEventListener('pointermove', onMove)
        handle.removeEventListener('pointerup', onUp)
        handle.removeEventListener('pointercancel', onCancel)
        handle.removeEventListener('lostpointercapture', onUp)
        handle.removeEventListener('click', stop)
        handle.removeEventListener('dblclick', stop)
      }

      reportFrame({ source, frame: null })

      // Unmounted mid-drag (the item went, the tool closed): nothing is kept.
      if (drag.current) {
        drag.current = null
        latest.current.onEnd({ cancelled: true })
      }
    }
  }, [gl, invalidate, source])

  // A new target or map asks for a frame, so the handles move to it.
  useEffect(() => {
    invalidate()
  }, [invalidate, map, target])

  const scratch = useRef({ world: new Vector3(), normal: new Vector3(), toCamera: new Vector3(), raycaster: new Raycaster() })

  useFrame(() => {
    const made = handles.current
    const { camera, size, scene } = getThree()
    const lines = layer.current?.querySelector('[data-frame-lines]') as SVGSVGElement | null
    const hideAll = () => {
      made.forEach((handle) => {
        handle.style.display = 'none'
      })
      placed.current = NOTHING_PLACED
      reportFrame({ source, frame: null })
    }

    if (!target || !map || made.length !== 4 + HANDLE_EDGES.length + 1) {
      hideAll()

      if (lines) {
        lines.replaceChildren()
      }

      return
    }

    frame.updateWorldMatrix(true, false)
    const { world, normal, toCamera, raycaster } = scratch.current
    // Where a point falls on screen, seen or not.
    const project = (point: readonly number[]) => {
      world.set(point[0]!, point[1]!, point[2]!).applyMatrix4(frame.matrixWorld)
      const ndc = world.clone().project(camera)

      if (ndc.z > 1 || ndc.z < -1) {
        return null
      }

      return { x: ((ndc.x + 1) / 2) * size.width, y: ((1 - ndc.y) / 2) * size.height }
    }
    // Whether the cloth at a point can be seen: only for drawing a handle,
    // never for the fixed point a drag measures from (review of #556).
    const seen = (point: readonly number[], facing: readonly number[]) => {
      world.set(point[0]!, point[1]!, point[2]!).applyMatrix4(frame.matrixWorld)
      normal.set(facing[0]!, facing[1]!, facing[2]!).transformDirection(frame.matrixWorld)
      toCamera.copy(camera.position).sub(world)

      // The cloth there faces away: the handle is round the back. A
      // corner on a side seam seen side-on still shows.
      if (normal.dot(toCamera.normalize()) < -FACING_SLACK) {
        return false
      }

      return !occluded({ world, camera, scene, raycaster })
    }

    const middle = map.locate(target.panel, target.centre.x, target.centre.y)
    const centre = middle ? project(middle.point) : null
    const reaches = target.corners.map((corner) => {
      const reach = reachOnSurface({ map, panel: target.panel, from: target.centre, to: corner })
      return reach && Number.isFinite(reach.past) ? reach : null
    })
    const corners = reaches.map((reach) => {
      const edge = reach ? project(reach.point) : null

      if (!edge || !reach) {
        return null
      }

      // A corner past the cloth (a large print) is carried on from its edge on screen, as a frame drawn over the view.
      return centre && reach.past > 1 ? { x: centre.x + (edge.x - centre.x) * reach.past, y: centre.y + (edge.y - centre.y) * reach.past } : edge
    })
    // The sides' middles, laid on the cloth as the corners are; only for an item that stretches.
    const sides = HANDLE_EDGES.map(({ between: [a, b] }) => {
      if (!target.edges) {
        return null
      }

      const [p, q] = [target.corners[a]!, target.corners[b]!]
      const reach = reachOnSurface({ map, panel: target.panel, from: target.centre, to: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } })
      const edge = reach && Number.isFinite(reach.past) ? project(reach.point) : null
      return reach && edge ? { reach, at: centre && reach.past > 1 ? { x: centre.x + (edge.x - centre.x) * reach.past, y: centre.y + (edge.y - centre.y) * reach.past } : edge } : null
    })
    const anchors: Placed = { corners, centre, edges: sides.map((side) => side?.at ?? null), turn: null }
    // An item whose centre is off the cloth still spreads its handles from its middle on screen.
    const spreadFrom = centre ?? resizePivot({ pivot: 'centre', corner: 0, anchors })

    // The fixed points of a drag stay where they were at its press.
    if (!drag.current) {
      placed.current = anchors
    }
    // Where each corner handle is drawn, for keeping the side handles clear of them.
    const drawn: (Point | null)[] = [null, null, null, null]
    corners.forEach((at, index) => {
      const handle = made[index]!
      const reach = reaches[index]

      // Drawn only where it can be seen and a press on it can resize.
      if (!at || !reach || !seen(reach.point, reach.normal) || !resizePivot({ pivot: target.pivot, corner: index, anchors })) {
        handle.style.display = 'none'
        return
      }

      let { x, y } = at

      // A small item's handles keep apart, out from its centre.
      if (spreadFrom) {
        const centre = spreadFrom
        const dx = x - centre.x
        const dy = y - centre.y
        const length = Math.hypot(dx, dy)

        if (length < HANDLE_SPREAD_PX) {
          const turn = (Math.PI / 4) * (index * 2 - 1) - Math.PI / 2
          const [ux, uy] = length > 1 ? [dx / length, dy / length] : [Math.cos(turn), Math.sin(turn)]
          x = centre.x + ux * HANDLE_SPREAD_PX
          y = centre.y + uy * HANDLE_SPREAD_PX
        }
      }

      handle.style.display = 'block'
      handle.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
      drawn[index] = { x, y }
    })
    sides.forEach((side, index) => {
      const handle = made[4 + index]!
      const { between, opposite } = HANDLE_EDGES[index]!
      const at = side?.at
      // A side handle shows where it can be seen and a press on it has a side across to measure from, a
      // finger's width clear of the corner handles beside it and of the item's middle (where a pinch
      // starts): on an item too small for that, the corners and the size fields resize it.
      const clear =
        at &&
        between.every((corner) => !drawn[corner] || Math.hypot(drawn[corner]!.x - at.x, drawn[corner]!.y - at.y) >= HANDLE_TARGET_PX) &&
        (!spreadFrom || Math.hypot(spreadFrom.x - at.x, spreadFrom.y - at.y) >= HANDLE_TARGET_PX)

      if (!side || !at || !clear || !seen(side.reach.point, side.reach.normal) || !(anchors.edges[opposite] ?? anchors.centre)) {
        handle.style.display = 'none'
        return
      }

      handle.style.display = 'block'
      handle.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`
    })

    // The rotate handle, on a stalk out from the top edge's middle (below, near the stage's top), turning round the frame's middle.
    const rotateHandle = made[4 + HANDLE_EDGES.length]!
    const frameCorners = drawn.every((point) => point !== null) ? (drawn as Point[]) : corners.every((point) => point !== null) ? (corners as Point[]) : null
    const points = frameCorners ? framePoints({ corners: frameCorners as [Point, Point, Point, Point], stretches: false, bounds: { left: 0, top: 0, right: size.width, bottom: size.height } }) : null
    const turnAbout = spreadFrom ?? points?.centre ?? null
    const middleSeen = middle ? seen(middle.point, middle.normal) : false
    const svg: string[] = []

    // The frame's outline between its corners, as Word draws it, where all four show.
    if (drawn.every((point) => point !== null) && corners.every((point) => point !== null)) {
      const ring = (corners as Point[]).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
      svg.push(`<polygon data-frame-outline points="${ring}" fill="none" stroke="var(--color-flv-accent, #e8572a)" stroke-width="1.25" stroke-opacity="0.85" />`)
    }

    if (target.rotates && points && turnAbout && middleSeen) {
      if (!drag.current) {
        placed.current = { ...placed.current, turn: { centre: turnAbout, mirrored: frameMirrored(points.corners) } }
      }

      const { from, to } = points.stalk
      svg.push(`<line x1="${from.x.toFixed(1)}" y1="${from.y.toFixed(1)}" x2="${to.x.toFixed(1)}" y2="${to.y.toFixed(1)}" stroke="var(--color-flv-accent, #e8572a)" stroke-width="1.5" />`)
      rotateHandle.style.display = 'block'
      rotateHandle.style.transform = `translate(${to.x.toFixed(1)}px, ${to.y.toFixed(1)}px)`
    } else {
      rotateHandle.style.display = 'none'
    }

    // While a drag holds a snap: the centre line or an anchor's line laid on the cloth, and the angle held.
    const guides = useSurfaceGuides.getState()
    const readout = rotateHandle.querySelector('[data-turn-readout]') as HTMLElement | null

    if (readout) {
      const turning = drag.current?.rotate !== null && drag.current !== null
      readout.style.display = turning && guides.turn !== null ? 'block' : 'none'
      readout.textContent = guides.turn !== null ? `${guides.turn}°` : ''
      readout.dataset.snapped = String(guides.turnSnapped)
      readout.style.background = guides.turnSnapped ? 'var(--color-flv-accent, #e8572a)' : '#fff'
      readout.style.color = guides.turnSnapped ? '#fff' : '#0b0d12'
    }

    if (guides.panel) {
      const along = (at: (t: number) => { x: number; y: number }) => {
        const runs: string[] = []
        let run: string[] = []

        for (let step = 0; step <= 40; step += 1) {
          const p = at(step / 40)
          const hit = map.locate(guides.panel!, p.x, p.y)
          const on = hit && seen(hit.point, hit.normal) ? project(hit.point) : null

          if (on) {
            run.push(`${on.x.toFixed(1)},${on.y.toFixed(1)}`)
          } else if (run.length) {
            runs.push(run.join(' '))
            run = []
          }
        }

        if (run.length) {
          runs.push(run.join(' '))
        }

        return runs
      }
      const polylines = [...guides.xs.flatMap((x) => along((t) => ({ x, y: t }))), ...guides.ys.flatMap((y) => along((t) => ({ x: t, y })))]
      svg.push(
        ...polylines.map(
          (pointsText) => `<polyline data-snap-guide points="${pointsText}" fill="none" stroke="var(--color-flv-accent, #e8572a)" stroke-width="1.5" stroke-dasharray="6 4" />`,
        ),
      )
    }

    if (lines) {
      const html = svg.join('')

      if (lines.innerHTML !== html) {
        lines.innerHTML = html
      }
    }

    // Where the frame and its handles' reach are, for the action bar riding beside it (`RidingSelectionActions`).
    const shown = [...drawn, ...made.slice(4).map((handle, index) => (handle.style.display === 'block' ? (index < 4 ? anchors.edges[index] : points?.stalk.to) : null))].filter(
      (point): point is Point => Boolean(point),
    )
    const host = gl.domElement.parentElement

    if (shown.length && host) {
      const half = HANDLE_TARGET_PX / 2
      reportFrame({
        source,
        frame: {
          key: target.key,
          reach: {
            left: Math.min(...shown.map((p) => p.x)) - half,
            top: Math.min(...shown.map((p) => p.y)) - half,
            right: Math.max(...shown.map((p) => p.x)) + half,
            bottom: Math.max(...shown.map((p) => p.y)) + half,
          },
          element: gl.domElement,
          stage: gl.domElement,
        },
      })
    } else {
      reportFrame({ source, frame: null })
    }
  })

  return null
}

/** Whether something nearer the camera (an arm, the other sleeve) hides this point. */
export function occluded({ world, camera, scene, raycaster }: { world: Vector3; camera: Camera; scene: Object3D; raycaster: Raycaster }) {
  const origin = camera.position
  const direction = world.clone().sub(origin)
  const distance = direction.length()
  raycaster.set(origin, direction.normalize())
  raycaster.far = distance
  const hit = raycaster
    .intersectObjects(scene.children, true)
    .find((each) => (each.object as Mesh).isMesh && each.object.visible && !each.object.userData.stageCatcher)
  // A little slack: the corner sits on the cloth the ray meets.
  return hit !== undefined && hit.distance < distance - OCCLUSION_SLACK
}
