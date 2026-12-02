import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from 'react'

import { cn } from '../../lib/cn'

/**
 * A focusable splitter (the WAI-ARIA window splitter): drag it, or use the
 * arrow keys, Home and End. `vertical` sits between two columns and moves
 * left and right (Right grows the value); `horizontal` sits on top of a
 * sheet and moves up and down (Up grows it). The caller maps a drag to a
 * value with `fromDrag`, since only it knows what a pixel is worth.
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
  className?: string
  children?: ReactNode
}) {
  const drag = useRef<{ pointerId: number; x: number; y: number; start: number } | null>(null)
  const clamp = (next: number) => Math.min(max, Math.max(min, next))

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const grow = orientation === 'vertical' ? 'ArrowRight' : 'ArrowUp'
    const shrink = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowDown'
    const next =
      event.key === grow
        ? value + step
        : event.key === shrink
          ? value - step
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
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: value }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const held = drag.current

    if (!held || held.pointerId !== event.pointerId) {
      return
    }

    onChange({ value: clamp(fromDrag({ start: held.start, dx: event.clientX - held.x, dy: event.clientY - held.y })) })
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) {
      drag.current = null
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
