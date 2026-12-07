import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { pocketOutline, pocketStitchRuns } from '../../lib/pattern/trims'
import { announce } from '../../lib/studio-announcer'
import {
  type GarmentButton,
  type GarmentPocket,
  type PanelScale,
  TRIM_LIMITS,
  describeGarmentTrim,
  editTrims,
  newTrimId,
  pocketHalfExtent,
  trimName,
} from '../../lib/trims/garment-trims'
import { useTrimPlacing, useTrimPreview } from '../../lib/trims/trim-view'
import { panelLabelOf, usePanelScale } from './trim-scale'

/**
 * Trims anywhere on a flat side (`PaintCanvas`): each pocket drawn with its
 * stitch line, each button as a disc, at their size on the cloth. In the
 * Trims tool they are picked, dragged and resized here (a drag is one undo
 * step, and the 3D garment follows it), moved with the arrow keys (1 mm, or
 * 10 mm with Shift), resized with + and − and removed with Delete; a pocket
 * or button waiting to be placed goes where the side is clicked. In other
 * tools they're only shown, under the pointer's way.
 */

type Drag = {
  id: string
  pointerId: number
  mode: 'move' | 'resize'
  /** The panel point under the pointer at the start, and the trim's centre then. */
  start: { x: number; y: number }
  origin: { x: number; y: number; w: number; h: number; size: number }
  moved: boolean
}

const STEP_MM = 1
const BIG_STEP_MM = 10

export default function TrimsOverlay({ panel }: { panel: string }) {
  const stored = useEditorStore((state) => state.document.trims)
  // A design with a pattern shows its own trims (the Pattern editor's), not these.
  const patterned = useEditorStore((state) => Boolean(state.document.pattern))
  const preview = useTrimPreview((state) => state.trims)
  const trims = preview ?? stored
  const active = useEditorStore((state) => state.createStep === 'design' && state.designTool === 'trims')
  const selectedTrimId = useEditorStore((state) => state.selectedTrimId)
  const placing = useTrimPlacing((state) => state.kind)
  const scale = usePanelScale({ panel })
  const layerRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [, redraw] = useState(0)
  const pockets = (trims?.pockets ?? []).filter((pocket) => pocket.panel === panel)
  const buttons = (trims?.buttons ?? []).filter((button) => button.panel === panel)

  if (patterned || (!active && pockets.length === 0 && buttons.length === 0)) {
    return null
  }

  const store = useEditorStore.getState
  const label = (id: string) => describeGarmentTrim({ trims, id, panelLabel: (each) => panelLabelOf({ panel: each }) })

  /** The panel point under a screen point (the layer is the panel's zoomed box). */
  function pointOf(event: { clientX: number; clientY: number }) {
    const rect = layerRef.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / Math.max(1, rect.width), y: 1 - (event.clientY - rect.top) / Math.max(1, rect.height) }
  }

  function commit(edit: Parameters<typeof editTrims>[0]['edit'], message?: string) {
    const result = store().editGarmentTrims({ edit })
    announce({ message: result.ok ? (message ?? '') : result.reason })
    return result.ok
  }

  function place(event: ReactPointerEvent<HTMLDivElement>) {
    if (!placing) {
      return
    }

    const point = pointOf(event)
    const id = newTrimId({ trims: stored, kind: placing })
    const ok = commit(
      placing === 'pocket' ? { type: 'addPocket', id, panel, ...point, scale } : { type: 'addButton', id, panel, ...point, scale },
      `${placing === 'pocket' ? 'Pocket' : 'Button'} added on ${panelLabelOf({ panel })}.`,
    )
    useTrimPlacing.setState({ kind: null })

    if (ok) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-garment-trim="${CSS.escape(id)}"]`)?.focus())
    }
  }

  function startDrag(event: ReactPointerEvent<HTMLElement>, entry: GarmentPocket | GarmentButton, mode: Drag['mode']) {
    if (!active || placing || event.button > 0) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget.closest('[data-garment-trim]') as HTMLElement | null)?.focus({ preventScroll: true })
    store().selectTrim({ trimId: entry.id })
    event.currentTarget.setPointerCapture(event.pointerId)
    const pocket = 'w' in entry ? entry : null
    dragRef.current = {
      id: entry.id,
      pointerId: event.pointerId,
      mode,
      start: pointOf(event),
      origin: { x: entry.x, y: entry.y, w: pocket?.w ?? 0, h: pocket?.h ?? 0, size: 'size' in entry ? entry.size : 0 },
      moved: false,
    }
  }

  /** The drag's edit at this pointer: a move, or a new size from the corner held. */
  function dragEdit(drag: Drag, event: { clientX: number; clientY: number }) {
    const point = pointOf(event)
    const dx = point.x - drag.start.x
    const dy = point.y - drag.start.y

    if (drag.mode === 'move') {
      return { type: 'move' as const, id: drag.id, x: drag.origin.x + dx, y: drag.origin.y + dy, scale }
    }

    // The bottom-right corner: wider to the right, taller downward, the centre following half way.
    if (drag.origin.size) {
      const size = drag.origin.size + Math.max(dx * scale.mmX, -dy * scale.mmY) * 2
      return { type: 'button' as const, id: drag.id, patch: { size }, scale }
    }

    const w = drag.origin.w + dx * scale.mmX
    const h = drag.origin.h - dy * scale.mmY
    return { type: 'pocket' as const, id: drag.id, patch: { w, h }, scale }
  }

  function moveDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current

    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }

    const point = pointOf(event)

    if (!drag.moved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 0.004) {
      return
    }

    drag.moved = true
    const edit = dragEdit(drag, event)

    // A resize keeps the top-left corner where it was.
    if (edit.type === 'pocket') {
      const before = pocketHalfExtent({ pocket: { w: drag.origin.w, h: drag.origin.h }, scale })
      const after = pocketHalfExtent({ pocket: { w: Math.min(TRIM_LIMITS.pocketMm.max, Math.max(TRIM_LIMITS.pocketMm.min, edit.patch.w)), h: Math.min(TRIM_LIMITS.pocketMm.max, Math.max(TRIM_LIMITS.pocketMm.min, edit.patch.h)) }, scale })
      const moved = editTrims({ trims: stored, edit: { type: 'move', id: drag.id, x: drag.origin.x - before.hx + after.hx, y: drag.origin.y + before.hy - after.hy, scale } })
      const resized = moved.ok ? editTrims({ trims: moved.trims, edit }) : moved
      useTrimPreview.setState({ trims: resized.ok ? (resized.trims ?? null) : null })
      return
    }

    const result = editTrims({ trims: stored, edit })
    useTrimPreview.setState({ trims: result.ok ? (result.trims ?? null) : null })
  }

  function endDrag(event: ReactPointerEvent<HTMLElement>, cancelled: boolean) {
    const drag = dragRef.current

    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }

    dragRef.current = null
    const previewed = useTrimPreview.getState().trims
    useTrimPreview.setState({ trims: null })

    if (cancelled || !drag.moved) {
      redraw((n) => n + 1)
      return
    }

    // The previewed trims, whole, as one step: a move, or a resize that keeps its corner.
    const entry = [...(previewed?.pockets ?? []), ...(previewed?.buttons ?? [])].find((each) => each.id === drag.id)

    if (!entry) {
      return
    }

    if (drag.mode === 'move') {
      commit({ type: 'move', id: drag.id, x: entry.x, y: entry.y, scale }, `${trimName({ trims: stored, id: drag.id })} moved.`)
    } else if ('w' in entry) {
      commit({ type: 'pocket', id: drag.id, patch: { w: entry.w, h: entry.h }, scale })
      commit({ type: 'move', id: drag.id, x: entry.x, y: entry.y, scale }, `${trimName({ trims: stored, id: drag.id })} ${(entry.w / 10).toFixed(1)} by ${(entry.h / 10).toFixed(1)} cm.`)
    } else {
      commit({ type: 'button', id: drag.id, patch: { size: entry.size }, scale }, `${trimName({ trims: stored, id: drag.id })} ${(entry.size / 10).toFixed(1)} cm across.`)
    }
  }

  function onKey(event: React.KeyboardEvent<HTMLElement>, entry: GarmentPocket | GarmentButton) {
    if (!active || event.metaKey || event.ctrlKey || event.altKey) {
      return
    }

    const mm = event.shiftKey ? BIG_STEP_MM : STEP_MM
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
    const arrow = arrows[event.key]
    const name = trimName({ trims: stored, id: entry.id })
    let handled = true

    if (arrow) {
      commit({ type: 'move', id: entry.id, x: entry.x + (arrow[0] * mm) / scale.mmX, y: entry.y + (arrow[1] * mm) / scale.mmY, scale })
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      commit({ type: 'remove', id: entry.id }, `${name} removed. Undo brings it back.`)
      store().selectTrim({ trimId: null })
    } else if (event.key === '+' || event.key === '=' || event.key === '-' || event.key === '_') {
      const by = (event.key === '-' || event.key === '_' ? -1 : 1) * (event.shiftKey ? 10 : 'w' in entry ? 5 : 1)

      if ('w' in entry) {
        commit({ type: 'pocket', id: entry.id, patch: { w: entry.w + by, h: entry.h + by }, scale }, `${name} ${((entry.w + by) / 10).toFixed(1)} cm wide.`)
      } else {
        commit({ type: 'button', id: entry.id, patch: { size: entry.size + by }, scale }, `${name} ${((entry.size + by) / 10).toFixed(1)} cm across.`)
      }
    } else if (event.key === 'Escape') {
      store().selectTrim({ trimId: null })
      ;(event.currentTarget as HTMLElement).blur()
    } else if (event.key === 'Enter' || event.key === ' ') {
      store().selectTrim({ trimId: entry.id })
    } else {
      handled = false
    }

    if (handled) {
      // The studio's own keys (nudging a mark, Delete on a layer) stay out of it.
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const selected = (id: string) => active && selectedTrimId === id
  const interactive = active && !placing

  return (
    <div
      ref={layerRef}
      data-trims-layer={panel}
      className={cn('absolute inset-0', active ? 'pointer-events-auto' : 'pointer-events-none', { 'cursor-copy': Boolean(placing) })}
      // In the Trims tool the side is the trims': a press on bare cloth places a waiting one, or lets go of the picked one.
      onPointerDown={(event) => {
        if (!active || event.button > 0) return
        event.stopPropagation()

        if (placing) {
          place(event)
        } else if (event.target === event.currentTarget) {
          store().selectTrim({ trimId: null })
        }
      }}
    >
      {pockets.map((pocket) => (
        <PocketShape
          key={pocket.id}
          pocket={pocket}
          scale={scale}
          selected={selected(pocket.id)}
          interactive={interactive}
          label={label(pocket.id)}
          onPointerDown={(event, mode) => startDrag(event, pocket, mode)}
          onPointerMove={moveDrag}
          onPointerUp={(event) => endDrag(event, false)}
          onPointerCancel={(event) => endDrag(event, true)}
          onKeyDown={(event) => onKey(event, pocket)}
          onFocus={() => active && store().selectTrim({ trimId: pocket.id })}
        />
      ))}
      {buttons.map((button) => (
        <ButtonShape
          key={button.id}
          button={button}
          scale={scale}
          selected={selected(button.id)}
          interactive={interactive}
          label={label(button.id)}
          onPointerDown={(event, mode) => startDrag(event, button, mode)}
          onPointerMove={moveDrag}
          onPointerUp={(event) => endDrag(event, false)}
          onPointerCancel={(event) => endDrag(event, true)}
          onKeyDown={(event) => onKey(event, button)}
          onFocus={() => active && store().selectTrim({ trimId: button.id })}
        />
      ))}
    </div>
  )
}

type ShapeHandlers = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, mode: Drag['mode']) => void
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
  onFocus: () => void
}

function boxStyle({ x, y, hx, hy }: { x: number; y: number; hx: number; hy: number }) {
  return { left: `${(x - hx) * 100}%`, top: `${(1 - y - hy) * 100}%`, width: `${hx * 200}%`, height: `${hy * 200}%` }
}

function ResizeHandle({ label, onPointerDown, handlers }: { label: string; onPointerDown: ShapeHandlers['onPointerDown']; handlers: Pick<ShapeHandlers, 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'> }) {
  return (
    <span
      aria-hidden
      data-trim-handle="resize"
      data-tip={label}
      onPointerDown={(event) => onPointerDown(event, 'resize')}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize touch-none rounded-full border-2 border-flv-accent bg-white pointer-coarse:-right-3 pointer-coarse:-bottom-3 pointer-coarse:size-6"
    />
  )
}

function PocketShape({ pocket, scale, selected, interactive, label, ...handlers }: { pocket: GarmentPocket; scale: PanelScale; selected: boolean; interactive: boolean; label: string } & ShapeHandlers) {
  const { hx, hy } = pocketHalfExtent({ pocket, scale })
  // Drawn in the pocket's own millimetres, as the pattern's pockets are.
  const flat = { id: pocket.id, piece: pocket.panel, x: 0, y: 0, w: pocket.w, h: pocket.h, ...(pocket.r ? { r: pocket.r } : {}), sewn: pocket.sewn }
  const ring = pocketOutline(flat)
  const outline = `M ${ring.map(([x, y]) => `${x + pocket.w / 2} ${pocket.h / 2 - y}`).join(' L ')} Z`
  const stitches = pocketStitchRuns(flat, 5).map((run) => `M ${run.map(([x, y]) => `${x + pocket.w / 2} ${pocket.h / 2 - y}`).join(' L ')}`)

  return (
    <div
      role="button"
      tabIndex={interactive ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      data-garment-trim={pocket.id}
      data-trim-kind="pocket"
      onPointerDown={(event) => handlers.onPointerDown(event, 'move')}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onKeyDown={handlers.onKeyDown}
      onFocus={handlers.onFocus}
      className={cn('absolute touch-none outline-none focus-visible:ring-2 focus-visible:ring-flv-accent focus-visible:ring-offset-1', interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none')}
      style={boxStyle({ x: pocket.x, y: pocket.y, hx, hy })}
    >
      <svg viewBox={`0 0 ${pocket.w} ${pocket.h}`} preserveAspectRatio="none" className="block size-full overflow-visible" aria-hidden>
        <path d={outline} fill="rgb(255 255 255 / 0.35)" stroke={selected ? 'var(--color-flv-accent)' : 'rgb(40 34 30 / 0.7)'} strokeWidth={selected ? 2 : 1.2} vectorEffect="non-scaling-stroke" />
        {stitches.map((d, index) => (
          <path key={index} d={d} fill="none" stroke="rgb(40 34 30 / 0.65)" strokeWidth={1} strokeDasharray="3 2.5" vectorEffect="non-scaling-stroke" data-garment-trim-stitch={pocket.id} />
        ))}
      </svg>
      {selected && interactive ? <ResizeHandle label="Drag to resize" onPointerDown={handlers.onPointerDown} handlers={handlers} /> : null}
    </div>
  )
}

function ButtonShape({ button, scale, selected, interactive, label, ...handlers }: { button: GarmentButton; scale: PanelScale; selected: boolean; interactive: boolean; label: string } & ShapeHandlers) {
  const hx = button.size / 2 / scale.mmX
  const hy = button.size / 2 / scale.mmY

  return (
    <div
      role="button"
      tabIndex={interactive ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      data-garment-trim={button.id}
      data-trim-kind="button"
      onPointerDown={(event) => handlers.onPointerDown(event, 'move')}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onKeyDown={handlers.onKeyDown}
      onFocus={handlers.onFocus}
      // Small on the cloth: a larger invisible target around it for a finger.
      className={cn(
        'absolute touch-none rounded-full outline-none before:absolute before:-inset-2 before:content-[""] focus-visible:ring-2 focus-visible:ring-flv-accent focus-visible:ring-offset-1 pointer-coarse:before:-inset-3',
        interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none',
        { 'ring-2 ring-flv-accent ring-offset-1': selected },
      )}
      style={{ ...boxStyle({ x: button.x, y: button.y, hx, hy }), background: `radial-gradient(circle at 50% 50%, rgb(0 0 0 / 0.35) 0 12%, ${button.color} 13%)`, boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.35)' }}
    >
      {selected && interactive ? <ResizeHandle label="Drag to resize" onPointerDown={handlers.onPointerDown} handlers={handlers} /> : null}
    </div>
  )
}

