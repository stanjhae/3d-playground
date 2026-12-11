import { type Intersection, type Object3D, Raycaster, Vector2 } from 'three'

import { clothDrag, crossClothDrag, endClothDrag, moveClothDrag, type ClothDrag } from './cloth-pointer'
import { anchorFromHit, clothDragStep } from './cloth-drag-ray'
import type { PanelId } from './design-document'
import type { LayerEdit } from './layer-hit'
import type { UvRect } from './panel-uv'

/**
 * Follows a graphic dragged on the cloth from window pointer moves, so it
 * keeps moving when the pointer leaves the cloth or crosses a strip that
 * doesn't print (`cloth-drag-ray.ts`), and, where `crossSeams` allows, goes
 * to another panel when the drag crosses a seam onto it. Ends with the
 * drag; returns the stop. Shared by the studio's garment and the landing tee.
 */
export function followClothDrag({
  pointerId,
  element,
  camera,
  meshes,
  rects,
  printUv,
  start,
  crossSeams = true,
  alive = () => true,
  onEdit,
}: {
  pointerId: number
  /** The canvas: it captures the pointer, and its box maps the pointer to the camera. */
  element: HTMLElement
  camera: () => Parameters<Raycaster['setFromCamera']>[1]
  /** The cloth the pointer may be over now. */
  meshes: () => Object3D[]
  rects: () => Record<PanelId, UvRect>
  printUv: boolean
  /** The press that started the drag: its triangle is the first anchor. */
  start: Intersection
  /** Off: the drag stays on the panel it started on (the landing tee). */
  crossSeams?: boolean
  /** False ends the drag (an undo mid-drag took the edit away). */
  alive?: (drag: ClothDrag) => boolean
  onEdit: (edit: LayerEdit) => void
}) {
  const raycaster = new Raycaster()
  const pointer = new Vector2()
  let anchor = anchorFromHit({ hit: start, printUv })

  // Every move of this pointer comes to the canvas, on or off the garment.
  try {
    element.setPointerCapture(pointerId)
  } catch {
    // A pointer the browser no longer tracks; the window still hears it.
  }

  function onMove(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
      return
    }

    const drag = clothDrag()

    if (!drag || !alive(drag)) {
      endClothDrag()
      stop()
      return
    }

    const rect = element.getBoundingClientRect()
    pointer.set(
      ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    )
    raycaster.setFromCamera(pointer, camera())
    const step = clothDragStep({
      hits: raycaster.intersectObjects(meshes(), false),
      ray: raycaster.ray,
      panel: drag.panel,
      anchor,
      printUv,
      rects: rects(),
    })

    if (step.kind === 'none' || (step.kind === 'cross' && !crossSeams)) {
      return
    }

    anchor = step.anchor
    const edit = step.kind === 'cross' ? crossClothDrag(step) : moveClothDrag(step)

    if (edit) {
      event.preventDefault()
      onEdit(edit)
    }
  }

  function onEnd(event: PointerEvent) {
    if (event.pointerId === pointerId) {
      stop()
    }
  }

  function stop() {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onEnd)
    window.removeEventListener('pointercancel', onEnd)
  }

  // Not passive: `onMove` holds the page still while the mark moves.
  window.addEventListener('pointermove', onMove, { passive: false })
  window.addEventListener('pointerup', onEnd)
  window.addEventListener('pointercancel', onEnd)
  return stop
}
