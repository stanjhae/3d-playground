import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from 'react'

import { cn } from '../../lib/cn'

/** How far a press may wander and still be a tap rather than a drag. */
export const SPLITTER_TAP_SLOP_PX = 6

/** With stops, the next stop past `value` in the direction asked; the value itself when there is none. */
export function stepToStop({ value, stops, direction }: { value: number; stops: readonly number[]; direction: 1 | -1 }) {
  const sorted = [...stops].sort((a, b) => a - b)
  const next = direction > 0 ? sorted.find((stop) => stop > value + 0.5) : sorted.reverse().find((stop) => stop < value - 0.5)
  return next ?? value
}

/** The stop nearest `value`. */
export function nearestStop({ value, stops }: { value: number; stops: readonly number[] }) {
  return stops.reduce((best, stop) => (Math.abs(stop - value) < Math.abs(best - value) ? stop : best), stops[0] ?? value)
}

/**
 * A focusable splitter (the WAI-ARIA window splitter): drag it, or use the
 * arrow keys, Home and End. `vertical` sits between two columns and moves
 * left and right (Right grows the value); `horizontal` sits on top of a
 * sheet and moves up and down (Up grows it). The caller maps a drag to a
 * value with `fromDrag`, since only it knows what a pixel is worth.
 *
 * With `stops` (the phone's tool drawer, client review 21 Dec) a drag lets
 * go onto the nearest stop and the arrow keys move a stop at a time. A press
 * that doesn't move is a tap (`onTap`), as are Enter and Space, so a handle
 * that only looks like a line still does something when touched.
 */
export function Splitter({
  label,
  orientation,
  value,
  min,
  max,
  step,
  valueText,
  onChange,
  fromDrag,
  stops,
  onTap,
  className,
  children,
}: {
  label: string
  orientation: 'vertical' | 'horizontal'
  value: number
  min: number
  max: number
  step: number
  valueText?: string
  onChange: ({ value }: { value: number }) => void
  fromDrag: ({ start, dx, dy }: { start: number; dx: number; dy: number }) => number
  /** Values a drag settles on and the arrow keys step between. */
  stops?: readonly number[]
  /** A press that doesn't drag, or Enter / Space. */
  onTap?: () => void
  className?: string
  children?: ReactNode
}) {
  const drag = useRef<{ pointerId: number; x: number; y: number; start: number; moved: boolean; last: number } | null>(null)
  const clamp = (next: number) => Math.min(max, Math.max(min, next))

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const grow = orientation === 'vertical' ? 'ArrowRight' : 'ArrowUp'
    const shrink = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowDown'
    if (onTap && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      event.stopPropagation()
      onTap()
      return
    }

    const by = (direction: 1 | -1) => (stops && stops.length > 0 ? stepToStop({ value, stops, direction }) : value + step * direction)
    const next =
      event.key === grow
        ? by(1)
        : event.key === shrink
          ? by(-1)
          : event.key === 'Home'
            ? min
            : event.key === 'End'
              ? max
              : null

    if (next === null) {
      return
    }

    // Handled here, so the studio's own arrow keys (nudge) never also run.
    event.preventDefault()
    event.stopPropagation()
    onChange({ value: clamp(next) })
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return
    }

    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: value, moved: false, last: value }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current

    if (!held || held.pointerId !== event.pointerId) {
      return
    }

    const dx = event.clientX - held.x
    const dy = event.clientY - held.y

    if (!held.moved && Math.hypot(dx, dy) < SPLITTER_TAP_SLOP_PX) {
      return
    }

    held.moved = true
    held.last = clamp(fromDrag({ start: held.start, dx, dy }))
    onChange({ value: held.last })
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current

    if (held?.pointerId !== event.pointerId) {
      return
    }

    drag.current = null

    if (!held.moved) {
      // Let go where it was pressed: a tap, never on a cancelled press.
      if (event.type === 'pointerup') {
        onTap?.()
      }
      return
    }

    if (stops && stops.length > 0) {
      onChange({ value: clamp(nearestStop({ value: held.last, stops })) })
    }
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuetext={valueText}
      data-tip={label}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      className={cn(
        'group flex touch-none items-center justify-center outline-offset-2 select-none',
        orientation === 'vertical' ? 'cursor-col-resize' : 'cursor-row-resize',
        className,
      )}
    >
      {children ?? (
        <span
          aria-hidden
          className={cn(
            'rounded-full bg-flv-line transition-colors group-hover:bg-flv-accent group-focus-visible:bg-flv-accent',
            orientation === 'vertical' ? 'h-10 w-1' : 'h-1 w-10',
          )}
        />
      )}
    </div>
  )
}
