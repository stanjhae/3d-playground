import { type KeyboardEvent, type PointerEvent, useRef } from 'react'

import { BLEND_TAP_PX, blendDrag, blendPointKey, blendPointLabel, canonicalBlendPlace, nudgedPoint, placeBlendPoint, renderBlendPlace, useBlendPoints } from '../../lib/blend-points'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'

/** The flat side and its point under a screen point, from the canvases' `data-panel-target`. */
function flatPointAt({ clientX, clientY }: { clientX: number; clientY: number }) {
  const canvas = document
    .elementsFromPoint(clientX, clientY)
    .find((element): element is HTMLCanvasElement => element instanceof HTMLCanvasElement && Boolean(element.dataset.panelTarget))

  if (!canvas) {
    return null
  }

  const rect = canvas.getBoundingClientRect()
  return {
    panel: canvas.dataset.panelTarget!,
    x: Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.min(1, Math.max(0, 1 - (clientY - rect.top) / Math.max(1, rect.height))),
  }
}

/**
 * Colour blend areas on a flat side (21 Dec): the points on this side as
 * round handles over its canvas, each a 44 px target filled with its
 * colour; dragged (to this side or another), picked, nudged with the arrow
 * keys or removed with Delete, as on the 3D garment (`BlendPointHandles`).
 * While "Add a colour point" is armed, a tap on the side places one.
 */
export function BlendPointsOverlay({ panel, zoom }: { panel: string; zoom: number }) {
  const base = useEditorStore((state) => state.garmentBase)
  const tool = useEditorStore((state) => state.createStep === 'design' && state.designTool === 'patterns')
  const placing = useBlendPoints((state) => state.placing)
  const selected = useBlendPoints((state) => state.selected)
  const dragging = useBlendPoints((state) => state.dragging)
  const held = useRef<{ pointerId: number; drag: ReturnType<typeof blendDrag> } | null>(null)
  const down = useRef<{ x: number; y: number; id: number } | null>(null)

  if (!tool || base?.kind !== 'blend') {
    return null
  }

  const { template } = getCanonicalDocument()
  const points = base.points
  const here = points
    .map((point, index) => ({ index, point, shown: renderBlendPlace({ template, point: dragging?.index === index ? { ...point, ...dragging } : point }) }))
    .filter(({ shown }) => shown.panel === panel)

  function onHandleDown(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (event.button > 0) {
      return
    }

    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    held.current = { pointerId: event.pointerId, drag: blendDrag({ index, from: event, pointAt: (clientX, clientY) => flatPointAt({ clientX, clientY }) }) }
  }

  function onHandleMove(event: PointerEvent<HTMLButtonElement>) {
    if (held.current?.pointerId === event.pointerId) {
      event.stopPropagation()
      held.current.drag.move(event)
    }
  }

  function onHandleUp(event: PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const drag = held.current

    if (drag?.pointerId === event.pointerId) {
      event.stopPropagation()
      held.current = null
      drag.drag.end(cancelled)
    }
  }

  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    // Arrows move it as it looks on this side: a side drawn mirrored turns left and right round.
    const nudge = (point: (typeof points)[number], dx: number, dy: number) => ({
      ...point,
      ...canonicalBlendPlace({ template, ...nudgedPoint({ point: renderBlendPlace({ template, point }), dx, dy }) }),
    })

    if (blendPointKey({ key: event.key, index, nudge })) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <div className="pointer-events-none absolute inset-0" data-blend-overlay={panel}>
      {placing ? (
        <div
          aria-hidden
          className="pointer-events-auto absolute inset-0 cursor-crosshair touch-none"
          data-blend-placing
          onPointerDown={(event) => {
            event.stopPropagation()
            down.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
          }}
          onPointerUp={(event) => {
            event.stopPropagation()
            const start = down.current
            down.current = null

            if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > BLEND_TAP_PX) {
              return
            }

            const rect = event.currentTarget.getBoundingClientRect()
            placeBlendPoint({
              panel,
              x: Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))),
              y: Math.min(1, Math.max(0, 1 - (event.clientY - rect.top) / Math.max(1, rect.height))),
            })
          }}
        />
      ) : null}
      {here.map(({ index, point, shown }) => (
        <button
          key={index}
          type="button"
          aria-label={blendPointLabel({ index, point })}
          aria-pressed={selected === index}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Delete"
          data-blend-flat-handle={index}
          className="flv-blend-handle"
          style={{ left: `${shown.x * 100}%`, top: `${(1 - shown.y) * 100}%`, transform: `translate(-50%, -50%) scale(${1 / Math.max(0.25, zoom)})` }}
          onPointerDown={(event) => onHandleDown(event, index)}
          onPointerMove={onHandleMove}
          onPointerUp={(event) => onHandleUp(event, false)}
          onPointerCancel={(event) => onHandleUp(event, true)}
          onKeyDown={(event) => onHandleKey(event, index)}
        >
          <span aria-hidden className="flv-blend-dot" style={{ backgroundColor: point.color }}>
            {index + 1}
          </span>
        </button>
      ))}
    </div>
  )
}
