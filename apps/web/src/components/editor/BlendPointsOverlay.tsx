import { type KeyboardEvent, type PointerEvent, useRef } from 'react'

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
import { colourName } from '../../lib/colour-palette'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { announce } from '../../lib/studio-announcer'

/** A finger's width, as the 3D handles (`CornerHandles`). */
const TARGET_PX = 44
const DOT_PX = 26
const TAP_PX = 8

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
  const held = useRef<{ index: number; pointerId: number; from: { x: number; y: number }; moved: boolean } | null>(null)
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
    held.current = { index, pointerId: event.pointerId, from: { x: event.clientX, y: event.clientY }, moved: false }
    useBlendPoints.setState({ selected: index, placing: false })
  }

  function onHandleMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = held.current

    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }

    event.stopPropagation()

    if (!drag.moved && Math.hypot(event.clientX - drag.from.x, event.clientY - drag.from.y) < TAP_PX) {
      return
    }

    drag.moved = true
    const at = flatPointAt({ clientX: event.clientX, clientY: event.clientY })

    if (at) {
      useBlendPoints.setState({ dragging: { index: drag.index, ...canonicalBlendPlace({ template, ...at }) } })
    }
  }

  function onHandleUp(event: PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const drag = held.current

    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }

    event.stopPropagation()
    held.current = null
    const now = useBlendPoints.getState().dragging

    if (!cancelled && drag.moved && now?.index === drag.index) {
      const shown = renderBlendPlace({ template, point: now })

      if (moveBlendPoint({ index: drag.index, ...shown })) {
        announce({ message: `Colour point ${drag.index + 1} moved to the ${blendPanelLabel({ template, panel: now.panel }).toLowerCase()}.` })
      }
    }

    useBlendPoints.setState({ dragging: null })
  }

  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[event.key]
    const setBlendPoints = useEditorStore.getState().setBlendPoints

    if (step) {
      event.preventDefault()
      event.stopPropagation()
      // Arrows move it as it looks on this side: a side drawn mirrored turns left and right round.
      const shown = renderBlendPlace({ template, point: points[index]! })
      const nudged = nudgedPoint({ point: shown, dx: step[0], dy: step[1] })
      const place = canonicalBlendPlace({ template, ...nudged })

      if (setBlendPoints({ points: points.map((point, at) => (at === index ? { ...point, ...place } : point)) })) {
        announce({ message: `Colour point ${index + 1} moved.` })
      }
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && canRemovePoint({ points })) {
      event.preventDefault()
      event.stopPropagation()

      if (setBlendPoints({ points: points.filter((_, at) => at !== index) })) {
        useBlendPoints.setState({ selected: null })
        announce({ message: `Colour point ${index + 1} removed.` })
      }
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

            if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_PX) {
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
          aria-label={blendPointName({ index, colorName: colourName({ color: point.color }), panelLabel: blendPanelLabel({ template, panel: point.panel }) })}
          aria-pressed={selected === index}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Delete"
          data-blend-flat-handle={index}
          className="pointer-events-auto absolute grid touch-none place-items-center rounded-full p-0 focus-visible:outline-2 focus-visible:outline-flv-accent"
          style={{
            left: `${shown.x * 100}%`,
            top: `${(1 - shown.y) * 100}%`,
            width: TARGET_PX,
            height: TARGET_PX,
            transform: `translate(-50%, -50%) scale(${1 / Math.max(0.25, zoom)})`,
            cursor: held.current ? 'grabbing' : 'grab',
          }}
          onPointerDown={(event) => onHandleDown(event, index)}
          onPointerMove={onHandleMove}
          onPointerUp={(event) => onHandleUp(event, false)}
          onPointerCancel={(event) => onHandleUp(event, true)}
          onKeyDown={(event) => onHandleKey(event, index)}
        >
          <span
            aria-hidden
            className="grid place-items-center rounded-full border-[3px] border-white font-body text-[11px] font-bold text-white"
            style={{
              width: DOT_PX,
              height: DOT_PX,
              backgroundColor: point.color,
              boxShadow: '0 0 0 1px rgb(0 0 0 / 0.45), 0 2px 4px rgb(0 0 0 / 0.35)',
              textShadow: '0 0 2px rgb(0 0 0 / 0.8)',
              outline: selected === index ? '3px solid var(--color-flv-accent, #e8572a)' : 'none',
              outlineOffset: 2,
            }}
          >
            {index + 1}
          </span>
        </button>
      ))}
    </div>
  )
}
