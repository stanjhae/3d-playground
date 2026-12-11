import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { FLAP_BUTTON_MM, flapButtonAt, flapShape, pocketOutline, pocketStitchRuns } from '../../lib/pattern/trims'
import { announce } from '../../lib/studio-announcer'
import {
  type GarmentButton,
  type GarmentPocket,
  type PanelScale,
  cornerRatio,
  describeGarmentTrim,
  editTrims,
  isLabel,
  newTrimId,
  placePocketEdit,
  placedName,
  pocketHalfExtent,
  resizeTrimFromCorner,
  trimCornerPoints,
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
  /** The trim as it was at the press. */
  entry: GarmentPocket | GarmentButton
  moved: boolean
}

/** The flat side's one resize handle: the bottom-right corner (`TRIM_CORNERS`). */
const HANDLE_CORNER = 2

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
    const preset = useTrimPlacing.getState().preset
    const ok = commit(
      placing === 'pocket' ? placePocketEdit({ id, panel, ...point, scale, preset }) : { type: 'addButton', id, panel, ...point, scale },
      `${placedName({ kind: placing, preset })} added on ${panelLabelOf({ panel })}.`,
    )
    useTrimPlacing.setState({ kind: null, preset: null })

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
      entry,
      moved: false,
    }
  }

  /**
   * The drag's edit at this pointer: a move, or a resize from the corner
   * held about the opposite corner, the 3D garment's maths
   * (`resizeTrimFromCorner`). Proportions hold; Shift frees them.
   */
  function dragEdit(drag: Drag, event: { clientX: number; clientY: number; shiftKey?: boolean }) {
    const point = pointOf(event)
    const dx = point.x - drag.start.x
    const dy = point.y - drag.start.y

    if (drag.mode === 'move') {
      return { type: 'move' as const, id: drag.id, x: drag.origin.x + dx, y: drag.origin.y + dy, scale }
    }

    // Measured in millimetres, so the panel's own shape doesn't skew it.
    const mm = (at: { x: number; y: number }) => ({ x: at.x * scale.mmX, y: at.y * scale.mmY })
    const anchor = mm(trimCornerPoints({ entry: drag.entry, scale })[(HANDLE_CORNER + 2) % 4]!)
    const from = mm(drag.start)
    const to = mm(point)
    const free = Boolean(event.shiftKey) && 'w' in drag.entry
    const axis = (key: 'x' | 'y') => Math.abs(to[key] - anchor[key]) / Math.max(1e-6, Math.abs(from[key] - anchor[key]))
    return resizeTrimFromCorner({
      entry: drag.entry,
      corner: HANDLE_CORNER,
      ratio: free ? axis('x') : cornerRatio({ anchor, from, to }),
      ...(free ? { ratioY: axis('y') } : {}),
      scale,
    })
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
    const result = editTrims({ trims: stored, edit: dragEdit(drag, event) })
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
      commit({ type: 'pocket', id: drag.id, patch: { w: entry.w, h: entry.h, x: entry.x, y: entry.y }, scale }, `${trimName({ trims: stored, id: drag.id })} ${(entry.w / 10).toFixed(1)} by ${(entry.h / 10).toFixed(1)} cm.`)
    } else {
      commit({ type: 'button', id: drag.id, patch: { size: entry.size, x: entry.x, y: entry.y }, scale }, `${trimName({ trims: stored, id: drag.id })} ${(entry.size / 10).toFixed(1)} cm across.`)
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
      {[...pockets, ...buttons].map((entry) => (
        <TrimShape
          key={entry.id}
          entry={entry}
          scale={scale}
          selected={selected(entry.id)}
          interactive={interactive}
          label={label(entry.id)}
          onPointerDown={(event, mode) => startDrag(event, entry, mode)}
          onPointerMove={moveDrag}
          onPointerUp={(event) => endDrag(event, false)}
          onPointerCancel={(event) => endDrag(event, true)}
          onKeyDown={(event) => onKey(event, entry)}
          onFocus={() => active && store().selectTrim({ trimId: entry.id })}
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

/** A pocket drawn with its stitch line, or a button as a disc, picked and dragged as one. */
function TrimShape({ entry, scale, selected, interactive, label, ...handlers }: { entry: GarmentPocket | GarmentButton; scale: PanelScale; selected: boolean; interactive: boolean; label: string } & ShapeHandlers) {
  const pocket = 'w' in entry ? entry : null
  const { hx, hy } = pocket ? pocketHalfExtent({ pocket, scale }) : { hx: (entry as GarmentButton).size / 2 / scale.mmX, hy: (entry as GarmentButton).size / 2 / scale.mmY }
  const resize = (event: ReactPointerEvent<HTMLElement>) => handlers.onPointerDown(event, 'resize')
  let art = null

  if (pocket) {
    // Drawn in the pocket's own millimetres, as the pattern's pockets are.
    const flat = { id: pocket.id, piece: pocket.panel, x: 0, y: 0, w: pocket.w, h: pocket.h, ...(pocket.r ? { r: pocket.r } : {}), sewn: pocket.sewn, ...(pocket.flap ? { flap: pocket.flap } : {}) }
    const path = (ring: readonly (readonly [number, number])[]) => `M ${ring.map(([x, y]) => `${x + pocket.w / 2} ${pocket.h / 2 - y}`).join(' L ')}`
    const flap = flapShape(flat)
    const ink = pocket.color ? 'rgb(255 255 255 / 0.75)' : 'rgb(40 34 30 / 0.65)'
    const stitch = (run: readonly (readonly [number, number])[], key: string | number) => (
      <path key={key} d={path(run)} fill="none" stroke={ink} strokeWidth={1} strokeDasharray="3 2.5" vectorEffect="non-scaling-stroke" data-garment-trim-stitch={pocket.id} />
    )
    art = (
      <svg viewBox={`0 0 ${pocket.w} ${pocket.h}`} preserveAspectRatio="none" className="block size-full overflow-visible" aria-hidden>
        <path d={`${path(pocketOutline(flat))} Z`} fill={pocket.color ?? 'rgb(255 255 255 / 0.35)'} fillOpacity={pocket.color ? 0.9 : 1} stroke={selected ? 'var(--color-flv-accent)' : 'rgb(40 34 30 / 0.7)'} strokeWidth={selected ? 2 : 1.2} vectorEffect="non-scaling-stroke" />
        {pocketStitchRuns(flat, isLabel(pocket) ? 2.5 : 5).map((run, index) => stitch(run, index))}
        {pocket.pleat
          ? [-1, 1].map((side) => stitch([[side * pocket.w * 0.17, pocket.h / 2 - 2], [side * pocket.w * 0.17, -pocket.h / 2 + 8]], `pleat-${side}`))
          : null}
        {pocket.pleat ? <path d={path([[0, pocket.h / 2], [0, -pocket.h / 2]])} stroke="rgb(40 34 30 / 0.45)" strokeWidth={1} vectorEffect="non-scaling-stroke" /> : null}
        {flap ? (
          <g data-garment-trim-flap={pocket.id}>
            <path d={`${path(pocketOutline(flap))} Z`} fill={pocket.color ?? 'rgb(255 255 255 / 0.6)'} stroke="rgb(40 34 30 / 0.7)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            {flapButtonAt(flat) ? <circle cx={pocket.w / 2 + flapButtonAt(flat)![0]} cy={pocket.h / 2 - flapButtonAt(flat)![1]} r={FLAP_BUTTON_MM / 2} fill="#2b2622" /> : null}
          </g>
        ) : null}
      </svg>
    )
  }

  return (
    <div
      role="button"
      tabIndex={interactive ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      data-garment-trim={entry.id}
      data-trim-kind={pocket ? 'pocket' : 'button'}
      onPointerDown={(event) => handlers.onPointerDown(event, 'move')}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onKeyDown={handlers.onKeyDown}
      onFocus={handlers.onFocus}
      // A button is small on the cloth: a larger invisible target around it for a finger.
      className={cn(
        'absolute touch-none outline-none focus-visible:ring-2 focus-visible:ring-flv-accent focus-visible:ring-offset-1',
        interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none',
        !pocket && 'rounded-full before:absolute before:-inset-2 before:content-[""] pointer-coarse:before:-inset-3',
        { 'ring-2 ring-flv-accent ring-offset-1': selected && !pocket },
      )}
      style={{
        left: `${(entry.x - hx) * 100}%`,
        top: `${(1 - entry.y - hy) * 100}%`,
        width: `${hx * 200}%`,
        height: `${hy * 200}%`,
        ...(pocket ? {} : { background: `radial-gradient(circle at 50% 50%, rgb(0 0 0 / 0.35) 0 12%, ${(entry as GarmentButton).color} 13%)`, boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.35)' }),
      }}
    >
      {art}
      {selected && interactive ? (
        <span
          aria-hidden
          data-trim-handle="resize"
          data-tip="Drag to resize"
          onPointerDown={resize}
          onPointerMove={handlers.onPointerMove}
          onPointerUp={handlers.onPointerUp}
          onPointerCancel={handlers.onPointerCancel}
          className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize touch-none rounded-full border-2 border-flv-accent bg-white pointer-coarse:-right-3 pointer-coarse:-bottom-3 pointer-coarse:size-6"
        />
      ) : null}
    </div>
  )
}
