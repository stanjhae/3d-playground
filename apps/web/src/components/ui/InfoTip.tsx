import { Info } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { cn } from '../../lib/cn'

/**
 * A small "i" that explains a term (client photo 10, 11 Dec: "Printed size"
 * and "Keep proportions" meant nothing to a first-timer). It opens on a tap
 * or a click and stays until tapped again, Esc or a tap elsewhere; with a
 * mouse it also shows on hover. The button is 44px; its note is part of the
 * page, so a screen reader reaches it after the button, and the button is
 * described by it while open.
 */
export function InfoTip({ label, children, className }: { label: string; children: string; className?: string }) {
  const [pinned, setPinned] = useState(false)
  const [hovered, setHovered] = useState(false)
  const open = pinned || hovered
  const noteId = useId()
  const frame = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!pinned) {
      return
    }

    function away(event: PointerEvent) {
      if (frame.current && event.target instanceof Node && !frame.current.contains(event.target)) {
        setPinned(false)
      }
    }

    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        // Esc closes the note only; it does not also let go of the selection.
        event.stopPropagation()
        setPinned(false)
      }
    }

    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [pinned])

  return (
    <span
      ref={frame}
      className={cn('relative inline-flex shrink-0', className)}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') {
          setHovered(true)
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setHovered(false)
        }
      }}
    >
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-describedby={open ? noteId : undefined}
        onClick={() => setPinned((current) => !current)}
        className={cn(
          'grid size-11 place-items-center rounded-full text-flv-muted hover:text-flv-ink focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-flv-accent',
          { 'text-flv-ink': open },
        )}
      >
        <Info aria-hidden className="size-4" />
      </button>
      {open ? (
        <span
          id={noteId}
          role="note"
          data-info-tip
          className="absolute top-full right-0 z-30 w-60 rounded-lg border border-flv-line bg-white p-3 font-body text-xs leading-relaxed text-flv-ink shadow-[0_8px_24px_rgb(0_0_0/0.14)]"
        >
          {children}
        </span>
      ) : null}
    </span>
  )
}
