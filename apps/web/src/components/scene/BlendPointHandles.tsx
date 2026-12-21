import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Matrix4, type Mesh, type Object3D, Raycaster, Vector3 } from 'three'

import {
  blendPanelLabel,
  blendPointName,
  canRemovePoint,
  canonicalBlendPlace,
  moveBlendPoint,
  nudgedPoint,
  placeBlendPoint,
  renderBlendPlace,
  useBlendPoints,
} from '../../lib/blend-points'
import type { CanonicalBlendPoint } from '../../lib/canonical-document'
import { colourName } from '../../lib/colour-palette'
import type { DesignDocument } from '../../lib/design-document'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { DEFAULT_PANEL_UV } from '../../lib/panel-uv'
import { announce } from '../../lib/studio-announcer'
import { HANDLE_TARGET_PX } from './CornerHandles'
import { buildSurface } from './garment-surface'
import { createPanelPointAt } from './panel-point-at'

/** The coloured dot inside each 44 px target. */
const DOT_PX = 26
/** How far past side-on (cosine) the cloth under a handle may turn before it hides. */
const FACING_SLACK = 0.2
/** How much nearer other cloth may be before it hides a handle (metres). */
const OCCLUSION_SLACK = 0.03
/** A press that moves less than this is a tap, not a drag (CSS pixels). */
const TAP_PX = 8

/**
 * Colour blend areas' handles on the 3D garment (21 Dec): one round handle
 * per colour point, filled with its colour and numbered, laid on the cloth
 * where the point is (`surface-map.ts`) and projected each frame, a page
 * element over the canvas with a 44 px target. A handle round the back or
 * behind an arm hides.
 *
 * - Press a handle to pick it (its settings open in the Patterns step);
 *   drag it over the garment to move the point, shown live and saved as
 *   one change when the finger lifts.
 * - With a handle focused: arrow keys move the point, Delete removes it.
 * - While "Add a colour point" is armed, a tap on the garment places one.
 */
export default function BlendPointHandles({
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
  const gl = useThree((state) => state.gl)
  const camera = useThree((state) => state.camera)
  const scene = useThree((state) => state.scene)
  const invalidate = useThree((state) => state.invalidate)
  const base = useEditorStore((state) => state.garmentBase)
  const capturing = useEditorStore((state) => state.capturingAngles)
  const placing = useBlendPoints((state) => state.placing)
  const points = base?.kind === 'blend' ? base.points : null

  // The cloth's geometry can be swapped (shape, fit): the surface follows.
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
  const panelPointAt = useMemo(
    () => createPanelPointAt({ element: gl.domElement, camera, scene, panelUv: () => useEditorStore.getState().document.panelUv }),
    [camera, gl, scene],
  )

  const layer = useRef<HTMLDivElement | null>(null)
  const handles = useRef<HTMLButtonElement[]>([])
  const latest = useRef({ points, panelPointAt, surface })
  latest.current = { points, panelPointAt, surface }
  const scratch = useRef({ world: new Vector3(), normal: new Vector3(), toCamera: new Vector3(), raycaster: new Raycaster() })

  // The handles' layer, over the canvas.
  useLayoutEffect(() => {
    const host = gl.domElement.parentElement

    if (!host) {
      return
    }

    const element = document.createElement('div')
    element.dataset.blendHandles = ''
    element.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:2'
    host.appendChild(element)
    layer.current = element

    return () => {
      element.remove()
      layer.current = null
      handles.current = []
    }
  }, [gl])

  // One handle per point, made or dropped as points come and go.
  useEffect(() => {
    const element = layer.current

    if (!element) {
      return
    }

    const count = points?.length ?? 0

    while (handles.current.length > count) {
      handles.current.pop()!.remove()
    }

    while (handles.current.length < count) {
      const index = handles.current.length
      const handle = document.createElement('button')
      handle.type = 'button'
      handle.dataset.blendHandle = String(index)
      handle.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Delete')
      handle.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        `width:${HANDLE_TARGET_PX}px`,
        `height:${HANDLE_TARGET_PX}px`,
        `margin:${-HANDLE_TARGET_PX / 2}px 0 0 ${-HANDLE_TARGET_PX / 2}px`,
        'display:none',
        'padding:0',
        'border:0',
        'background:transparent',
        'pointer-events:auto',
        'touch-action:none',
        'cursor:grab',
        '-webkit-tap-highlight-color:transparent',
      ].join(';')
      const dot = document.createElement('span')
      dot.setAttribute('aria-hidden', 'true')
      dot.style.cssText = [
        'position:absolute',
        `left:${(HANDLE_TARGET_PX - DOT_PX) / 2}px`,
        `top:${(HANDLE_TARGET_PX - DOT_PX) / 2}px`,
        `width:${DOT_PX}px`,
        `height:${DOT_PX}px`,
        'box-sizing:border-box',
        'display:grid',
        'place-items:center',
        'border-radius:9999px',
        'border:3px solid #fff',
        'box-shadow:0 0 0 1px rgb(0 0 0 / 0.45), 0 2px 4px rgb(0 0 0 / 0.35)',
        'font:700 11px/1 system-ui,sans-serif',
        'color:#fff',
        'text-shadow:0 0 2px rgb(0 0 0 / 0.8)',
      ].join(';')
      dot.textContent = String(index + 1)
      handle.appendChild(dot)
      element.appendChild(handle)
      handles.current.push(handle)
    }

    invalidate()
  }, [invalidate, points?.length])

  // Names, colours and the picked one, as the points change.
  const selected = useBlendPoints((state) => state.selected)
  useEffect(() => {
    const canonical = getCanonicalDocument()
    handles.current.forEach((handle, index) => {
      const point = points?.[index]

      if (!point) {
        return
      }

      handle.setAttribute('aria-label', blendPointName({ index, colorName: colourName({ color: point.color }), panelLabel: blendPanelLabel({ template: canonical.template, panel: point.panel }) }))
      handle.setAttribute('aria-pressed', String(selected === index))
      const dot = handle.firstElementChild as HTMLElement
      dot.style.backgroundColor = point.color
      dot.style.outline = selected === index ? '3px solid var(--color-flv-accent, #e8572a)' : 'none'
      dot.style.outlineOffset = '2px'
    })
    invalidate()
  }, [invalidate, points, selected])

  // Pointer and keys on the handles: pick, drag, nudge, remove.
  useEffect(() => {
    const element = layer.current

    if (!element) {
      return
    }

    let held: { index: number; pointerId: number; from: { x: number; y: number }; moved: boolean; handle: HTMLElement } | null = null

    const indexOf = (event: Event) => {
      const handle = (event.target as HTMLElement | null)?.closest?.('[data-blend-handle]') as HTMLElement | null
      return handle ? { handle, index: Number(handle.dataset.blendHandle) } : null
    }

    function onDown(event: PointerEvent) {
      const hit = indexOf(event)

      if (!hit || event.button > 0) {
        return
      }

      event.stopPropagation()
      event.preventDefault()
      hit.handle.focus({ preventScroll: true })

      try {
        hit.handle.setPointerCapture(event.pointerId)
      } catch {
        // Not tracked any more; the drag still follows its moves here.
      }

      held = { index: hit.index, pointerId: event.pointerId, from: { x: event.clientX, y: event.clientY }, moved: false, handle: hit.handle }
      hit.handle.style.cursor = 'grabbing'
      useBlendPoints.setState({ selected: hit.index, placing: false })
    }

    function onMove(event: PointerEvent) {
      if (!held || held.pointerId !== event.pointerId) {
        return
      }

      event.stopPropagation()
      event.preventDefault()

      if (!held.moved && Math.hypot(event.clientX - held.from.x, event.clientY - held.from.y) < TAP_PX) {
        return
      }

      held.moved = true
      const at = latest.current.panelPointAt(event.clientX, event.clientY)

      // Off the garment: the point stays where it last was on it.
      if (at) {
        const place = canonicalBlendPlace({ template: getCanonicalDocument().template, panel: at.panel, x: at.x, y: at.y })
        useBlendPoints.setState({ dragging: { index: held.index, ...place } })
        invalidate()
      }
    }

    function onUp(event: PointerEvent, cancelled: boolean) {
      if (!held || held.pointerId !== event.pointerId) {
        return
      }

      event.stopPropagation()
      const { index, handle, moved } = held
      held = null
      handle.style.cursor = 'grab'

      try {
        handle.releasePointerCapture(event.pointerId)
      } catch {
        // Already let go.
      }

      const dragging = useBlendPoints.getState().dragging

      if (!cancelled && moved && dragging && dragging.index === index) {
        const { template } = getCanonicalDocument()
        const shown = renderBlendPlace({ template, point: dragging })

        if (moveBlendPoint({ index, ...shown })) {
          announce({ message: `Colour point ${index + 1} moved to the ${blendPanelLabel({ template, panel: dragging.panel }).toLowerCase()}.` })
        }
      }

      useBlendPoints.setState({ dragging: null })
      invalidate()
    }

    function onKey(event: KeyboardEvent) {
      const hit = indexOf(event)
      const all = latest.current.points

      if (!hit || !all) {
        return
      }

      const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[event.key]

      if (step) {
        event.preventDefault()
        event.stopPropagation()
        const nudged = nudgedPoint({ point: all[hit.index]!, dx: step[0], dy: step[1] })
        const shown = renderBlendPlace({ template: getCanonicalDocument().template, point: nudged })

        // At the cloth's edge (a side seam, an armhole): it stays on the cloth.
        if (!latest.current.surface.map.locate(shown.panel, shown.x, shown.y)) {
          announce({ message: `Colour point ${hit.index + 1} is at the edge.` })
          return
        }

        const moved = all.map((point, at) => (at === hit.index ? nudged : point))

        if (useEditorStore.getState().setBlendPoints({ points: moved as CanonicalBlendPoint[] })) {
          useBlendPoints.setState({ selected: hit.index })
          announce({ message: `Colour point ${hit.index + 1} moved.` })
        }
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && canRemovePoint({ points: all })) {
        event.preventDefault()
        event.stopPropagation()

        if (useEditorStore.getState().setBlendPoints({ points: all.filter((_, at) => at !== hit.index) })) {
          useBlendPoints.setState({ selected: null })
          announce({ message: `Colour point ${hit.index + 1} removed.` })
        }
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        useBlendPoints.setState({ selected: hit.index, placing: false })
      }
    }

    const up = (event: PointerEvent) => onUp(event, false)
    const cancel = (event: PointerEvent) => onUp(event, true)
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointermove', onMove)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', cancel)
    element.addEventListener('keydown', onKey)

    return () => {
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerup', up)
      element.removeEventListener('pointercancel', cancel)
      element.removeEventListener('keydown', onKey)
    }
  }, [invalidate])

  // "Add a colour point": the next tap on the garment places it. A drag still turns the view.
  useEffect(() => {
    if (!placing) {
      return
    }

    const canvas = gl.domElement
    const host = canvas.parentElement
    let down: { x: number; y: number; id: number } | null = null
    const previous = canvas.style.cursor
    canvas.style.cursor = 'crosshair'

    function onDown(event: PointerEvent) {
      if (event.target === canvas && event.isPrimary) {
        down = { x: event.clientX, y: event.clientY, id: event.pointerId }
      }
    }

    function onUp(event: PointerEvent) {
      const start = down
      down = null

      if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_PX) {
        return
      }

      const at = latest.current.panelPointAt(event.clientX, event.clientY)

      if (at) {
        event.stopPropagation()
        placeBlendPoint({ panel: at.panel, x: at.x, y: at.y })
        invalidate()
      }
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        useBlendPoints.setState({ placing: false })
        announce({ message: 'Adding a colour point cancelled.' })
      }
    }

    host?.addEventListener('pointerdown', onDown, true)
    host?.addEventListener('pointerup', onUp, true)
    window.addEventListener('keydown', onKey)

    return () => {
      canvas.style.cursor = previous
      host?.removeEventListener('pointerdown', onDown, true)
      host?.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [gl, invalidate, placing])

  // Each frame: every handle where its point is on screen, or hidden.
  useFrame(() => {
    const made = handles.current
    const all = points
    const dragging = useBlendPoints.getState().dragging

    if (!all || capturing) {
      made.forEach((handle) => (handle.style.display = 'none'))
      return
    }

    const { template } = getCanonicalDocument()
    const { world, normal, toCamera, raycaster } = scratch.current
    const size = gl.domElement.getBoundingClientRect()
    root.updateWorldMatrix(true, false)

    made.forEach((handle, index) => {
      const stored = all[index]

      if (!stored) {
        handle.style.display = 'none'
        return
      }

      const shown = renderBlendPlace({ template, point: dragging?.index === index ? { ...stored, ...dragging } : stored })
      const hit = surface.map.locate(shown.panel, shown.x, shown.y)

      if (!hit) {
        handle.style.display = 'none'
        return
      }

      world.set(hit.point[0], hit.point[1], hit.point[2]).applyMatrix4(root.matrixWorld)
      normal.set(hit.normal[0], hit.normal[1], hit.normal[2]).transformDirection(root.matrixWorld)
      toCamera.copy(camera.position).sub(world)
      const distance = toCamera.length()
      const facing = normal.dot(toCamera.normalize()) >= -FACING_SLACK
      raycaster.set(camera.position, world.clone().sub(camera.position).normalize())
      raycaster.far = distance
      const nearer = raycaster
        .intersectObjects(scene.children, true)
        .find((each) => (each.object as Mesh).isMesh && each.object.visible && !each.object.userData.stageCatcher)
      const hidden = !facing || (nearer !== undefined && nearer.distance < distance - OCCLUSION_SLACK)
      const ndc = world.clone().project(camera)

      // The one being dragged stays shown, under the finger, and so does the
      // one with keyboard focus: hiding it would drop the focus mid-nudge.
      const held = dragging?.index === index || document.activeElement === handle

      if ((hidden && !held) || ndc.z > 1 || ndc.z < -1) {
        handle.style.display = 'none'
        return
      }

      handle.style.display = 'block'
      handle.style.transform = `translate(${(((ndc.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - ndc.y) / 2) * size.height).toFixed(1)}px)`
    })
  })

  return null
}
