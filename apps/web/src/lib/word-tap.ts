import type { DesignDocument, PanelId, TextLayer } from './design-document'
import { useEditorStore } from './editor-store'
import { garmentPanels } from './garments'
import { hitPlaceableLayer, layerVoice, selectedTextLayer } from './layer-hit'
import { usePanelShapes } from './panel-shape'
import { sideShapeKey, sideShapeOf } from './side-shapes'
import { announce, useStudioAnnouncer } from './studio-announcer'
import { placementMiss } from './surface-gesture'

/**
 * A tap on the garment moves the picked word there (client review, 19 Dec).
 * In the Text step only: the word being typed is already on the garment, so
 * a tap never adds a second one, and a graphic under the finger no longer
 * wins the tap, so a word lands on a front that is full of them.
 *
 * It listens beside the garment's own handlers (`SelectableMesh`,
 * `PaintCanvas`) rather than in them: a press still picks up what is under
 * it, so dragging a graphic or turning the garment works as before. Only
 * when the press turns out to be a tap is what it picked let go again and
 * the word moved instead.
 */

/**
 * The side a new word goes on: the one the 3D view is turned to, or the flat
 * side a phone shows. Turned by hand, or at an angle, the side last worked on.
 */
export function sideInView({
  cameraPreset,
  studioView,
  paintPanel,
  garmentId,
}: {
  cameraPreset: string
  studioView: string
  paintPanel: PanelId
  garmentId: string | null
}): PanelId {
  const faced = garmentPanels({ garmentId }).find((panel) => panel.id === cameraPreset)
  return studioView === 'draw' || !faced ? paintPanel : faced.id
}

type Point = { panel: PanelId; x: number; y: number }

/** Where a screen point is on the garment: on the 3D cloth, or on a flat side. Null off the cloth, or not on a canvas. */
export function garmentPointAt({ target, clientX, clientY }: { target: EventTarget | null; clientX: number; clientY: number }): Point | null {
  if (typeof HTMLCanvasElement === 'undefined' || !(target instanceof HTMLCanvasElement)) {
    return null
  }

  const probe = (target as HTMLCanvasElement & { flvPanelPointAt?: (x: number, y: number) => Point | null }).flvPanelPointAt

  if (probe) {
    return probe(clientX, clientY)
  }

  const panel = target.dataset.panelTarget as PanelId | undefined
  const rect = target.getBoundingClientRect()
  const x = (clientX - rect.left) / Math.max(1, rect.width)
  const y = 1 - (clientY - rect.top) / Math.max(1, rect.height)

  if (!panel || x < 0 || x > 1 || y < 0 || y > 1) {
    return null
  }

  // Beside the shirt's shape is not the shirt: a tap there lets go of the word, as it always did.
  return onSide({ document: useEditorStore.getState().document, panel, x, y }) ? { panel, x, y } : null
}

/** Whether a point of a flat side is on the garment, as the side draws it (`side-shapes.ts`). A shape still loading turns nothing away. */
export function onSide({ document, panel, x, y }: Point & { document: Pick<DesignDocument, 'modelSrc' | 'pattern'> }) {
  const src = sideShapeKey({ document })
  const { entries, failed } = usePanelShapes.getState()
  const { state, triangles } = sideShapeOf({ src, entry: entries[src], failed: failed === src, panel })
  return triangles ? insideShape({ triangles, x, y }) : state !== 'empty'
}

/** Whether a point is on a side's printable shape (corners of triangles, y up). */
export function insideShape({ triangles, x, y }: { triangles: readonly number[]; x: number; y: number }) {
  for (let at = 0; at + 5 < triangles.length; at += 6) {
    const [ax, ay, bx, by, cx, cy] = triangles.slice(at, at + 6) as [number, number, number, number, number, number]
    const turns = [(bx - ax) * (y - ay) - (by - ay) * (x - ax), (cx - bx) * (y - by) - (cy - by) * (x - bx), (ax - cx) * (y - cy) - (ay - cy) * (x - cx)]

    if (turns.every((turn) => turn >= 0) || turns.every((turn) => turn <= 0)) {
      return true
    }
  }

  return false
}

/**
 * Whether a tap at `at` moves `word` there. Not on the word itself, nor on
 * another word: that one is picked, to edit it. Anything else, a graphic
 * included, gives way.
 */
export function tapMovesWord({ document, word, at }: { document: DesignDocument; word: TextLayer; at: Point }) {
  if (word.locked) {
    return false
  }

  const own = hitPlaceableLayer({ document: { ...document, layers: [word] }, panel: at.panel, x: at.x, y: at.y })

  if (own) {
    return false
  }

  return hitPlaceableLayer({ document, panel: at.panel, x: at.x, y: at.y, withLocked: true })?.kind !== 'text'
}

/** Moves the word as one undo step, onto another side too, and keeps it picked. */
export function moveWordTo({ layerId, at }: { layerId: string; at: Point }) {
  const store = useEditorStore.getState()
  const word = selectedTextLayer({ document: store.document, selectedLayerId: layerId })

  if (!word) {
    return
  }

  if (word.panel === at.panel) {
    store.updateLayer({ layerId, patch: { x: at.x, y: at.y } })
  } else {
    store.moveLayerToPanel({ layerId, panel: at.panel, x: at.x, y: at.y })
  }

  store.selectLayer({ selectedLayerId: layerId })
  announce({ message: `${layerVoice({ layer: word })} moved.` })
}

/** Listens until the returned stop is called: the Text panel does, while it is open. */
export function listenForWordTaps() {
  let press: { pointerId: number; x: number; y: number; at: number; wordId: string; target: EventTarget | null } | null = null

  function onDown(event: PointerEvent) {
    const state = useEditorStore.getState()
    const word = selectedTextLayer({ document: state.document, selectedLayerId: state.selectedLayerId })
    // A second finger turns the garment: neither press is a tap.
    const alone = press === null && event.isPrimary
    press = null

    if (
      !alone ||
      !word ||
      event.button !== 0 ||
      event.shiftKey ||
      state.designTool !== 'text' ||
      state.rotateView ||
      state.multiSelection.length > 1 ||
      !garmentPointAt({ target: event.target, clientX: event.clientX, clientY: event.clientY })
    ) {
      return
    }

    press = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, wordId: word.id, target: event.target }
  }

  // Before the garment's own handlers, which would keep a graphic's few pixels of drift.
  function onUp(event: PointerEvent) {
    const from = press

    if (!from || from.pointerId !== event.pointerId) {
      return
    }

    press = null
    const state = useEditorStore.getState()
    const edit = state.activeLayerEdit

    if (
      // The word itself, or one of its handles, was pressed.
      edit?.layerId === from.wordId ||
      placementMiss({ from, to: { x: event.clientX, y: event.clientY }, elapsedMs: event.timeStamp - from.at, pointerType: event.pointerType })
    ) {
      return
    }

    const word = selectedTextLayer({ document: state.document, selectedLayerId: from.wordId })
    const at = garmentPointAt({ target: from.target, clientX: from.x, clientY: from.y })

    if (!word || !at || !tapMovesWord({ document: state.document, word, at })) {
      return
    }

    const picked = edit && state.document.layers.find((layer) => layer.id === edit.layerId)

    if (picked && 'x' in picked) {
      state.startLayerEdit({ edit: { layerId: picked.id, x: picked.x, y: picked.y, scale: picked.scale, rotation: picked.rotation } })
    }

    // After them: they let go of the press first.
    setTimeout(() => {
      useStudioAnnouncer.setState({ notice: null, noticeAction: null })
      moveWordTo({ layerId: from.wordId, at })
    }, 0)
  }

  function onCancel() {
    press = null
  }

  window.addEventListener('pointerdown', onDown, { capture: true })
  window.addEventListener('pointerup', onUp, { capture: true })
  window.addEventListener('pointercancel', onCancel, { capture: true })

  return () => {
    window.removeEventListener('pointerdown', onDown, { capture: true })
    window.removeEventListener('pointerup', onUp, { capture: true })
    window.removeEventListener('pointercancel', onCancel, { capture: true })
  }
}
