import { Info } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { notePlace } from '../../lib/note-place'

/** The note's width (Tailwind's `w-60`), narrowed only where there is less room. */
const NOTE_WIDTH_PX = 240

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
  const note = useRef<HTMLSpanElement>(null)
  const [place, setPlace] = useState<{ left: number; width: number } | null>(null)

  // Kept inside the screen and whatever scrolling panel clips it, whichever
  // side its button is on (review of #556). Measured before it is painted.
  useLayoutEffect(() => {
    if (!open || !frame.current || !note.current) {
      setPlace(null)
      return
    }

    const anchor = frame.current.getBoundingClientRect()
    let bounds = { left: 0, right: document.documentElement.clientWidth || window.innerWidth }

    for (let parent = frame.current.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX !== 'visible') {
        const box = parent.getBoundingClientRect()
        bounds = { left: Math.max(bounds.left, box.left), right: Math.min(bounds.right, box.right) }
      }
    }

    setPlace(notePlace({ anchor, bounds, width: NOTE_WIDTH_PX }))
  }, [open])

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
          ref={note}
          id={noteId}
          role="note"
          data-info-tip
          style={place ? { left: place.left, width: place.width, right: 'auto' } : undefined}
          className="absolute top-full right-0 z-30 w-60 rounded-lg border border-flv-line bg-white p-3 font-body text-xs leading-relaxed text-flv-ink shadow-[0_8px_24px_rgb(0_0_0/0.14)]"
        >
          {children}
        </span>
      ) : null}
    </span>
  )
}
