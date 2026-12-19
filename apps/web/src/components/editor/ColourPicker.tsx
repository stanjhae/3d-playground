import { ArrowLeft } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

import { cn } from '../../lib/cn'
import { normalizeHex } from '../../lib/colour-input'
import { colourName, hexToHsv, hsvToHex, type Hsv } from '../../lib/colour-palette'

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** How far an arrow key moves saturation or brightness; ten times as far with Shift. */
const KEY_STEP = 0.01
const MOVES: Record<string, { s: number; v: number }> = {
  ArrowLeft: { s: -1, v: 0 },
  ArrowRight: { s: 1, v: 0 },
  ArrowUp: { s: 0, v: 1 },
  ArrowDown: { s: 0, v: -1 },
}

/**
 * Any colour, behind "More colours": a saturation and brightness area, a hue
 * slider and a hex field, in place of the browser's own dialog (a Samsung
 * phone's offered eight colours). Ours rather than a library: react-colorful
 * writes a <style> element as it mounts, which the site's CSP refuses.
 *
 * The colour goes to the design when the finger lifts, so one drag is one
 * undo step; the sample beside the hex field follows it live.
 */
export function ColourPicker({
  label,
  value,
  disabled,
  onPick,
  onBack,
}: {
  label: string
  /** `#rrggbb`. */
  value: string
  disabled: boolean
  onPick: ({ color }: { color: string }) => void
  onBack: () => void
}) {
  // Kept as hue, saturation and brightness: a grey's hex has no hue to come back to.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv({ hex: value }))
  const latest = useRef(hsv)
  const [text, setText] = useState(value)
  const [error, setError] = useState(false)
  const back = useRef<HTMLButtonElement | null>(null)
  const errorId = useId()
  const draft = hsvToHex(hsv)

  // All of it in view: on a phone the hex field would open below the tool sheet's edge.
  useEffect(() => {
    back.current?.focus({ preventScroll: true })
    back.current?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  // A colour from elsewhere (undo, another item) moves the picker to it.
  useEffect(() => {
    setText(value)
    setError(false)

    if (hsvToHex(latest.current) !== value) {
      latest.current = hexToHsv({ hex: value })
      setHsv(latest.current)
    }
  }, [value])

  function move(patch: Partial<Hsv>) {
    latest.current = { ...latest.current, ...patch }
    setHsv(latest.current)
    setText(hsvToHex(latest.current))
    setError(false)
  }

  function commit() {
    const color = hsvToHex(latest.current)

    if (color !== value) {
      onPick({ color })
    }
  }

  function commitHex({ raw }: { raw: string }) {
    const hex = normalizeHex({ text: raw })

    if (!hex) {
      setError(true)
      return
    }

    setText(hex)
    setError(false)

    if (hex !== value) {
      latest.current = hexToHsv({ hex })
      setHsv(latest.current)
      onPick({ color: hex })
    }
  }

  function followPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    move({ s: clamp((event.clientX - box.left) / box.width), v: 1 - clamp((event.clientY - box.top) / box.height) })
  }

  function onAreaKey(event: KeyboardEvent) {
    const step = MOVES[event.key]

    if (!step || disabled) {
      return
    }

    event.preventDefault()
    const by = event.shiftKey ? KEY_STEP * 10 : KEY_STEP
    move({ s: clamp(latest.current.s + step.s * by), v: clamp(latest.current.v + step.v * by) })
  }

  return (
    <div
      role="group"
      aria-label={`${label}: more colours`}
      data-colour-picker
      className="flex flex-col gap-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // Esc goes back to the palette; it does not also let go of the selection.
          event.preventDefault()
          event.stopPropagation()
          onBack()
        }
      }}
    >
      <button
        ref={back}
        type="button"
        onClick={onBack}
        className="flex min-h-11 items-center gap-1.5 self-start rounded-lg pr-2 font-body text-sm text-flv-ink hover:text-flv-accent focus-visible:outline-2 focus-visible:outline-flv-accent"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Back to colours
      </button>
      <div data-light-surface className={cn('flex max-w-96 flex-col gap-1', { 'pointer-events-none opacity-50': disabled })}>
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={`${label}: saturation and brightness`}
          aria-disabled={disabled || undefined}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(hsv.s * 100)}
          aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
          className="relative h-36 cursor-crosshair touch-none bg-origin-border rounded-lg border border-black/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flv-accent"
          style={{
            backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }),
            backgroundImage: 'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
          }}
          onPointerDown={(event) => {
            if (event.button === 0 && !disabled) {
              event.currentTarget.setPointerCapture(event.pointerId)
              followPointer(event)
            }
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              followPointer(event)
            }
          }}
          onLostPointerCapture={commit}
          onKeyDown={onAreaKey}
          onKeyUp={(event) => {
            if (event.key in MOVES) {
              commit()
            }
          }}
          onBlur={commit}
        >
          <span
            aria-hidden
            className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.5)]"
            style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: draft }}
          />
        </div>
        <div className="relative flex h-11 items-center">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 h-4 rounded-full border border-black/20"
            style={{ backgroundImage: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
          />
          <input
            type="range"
            min={0}
            max={359}
            aria-label={`${label}: hue`}
            aria-valuetext={`${Math.round(hsv.h)}°, ${colourName({ color: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }).toLowerCase()}`}
            value={Math.round(hsv.h)}
            disabled={disabled}
            onChange={(event) => move({ h: Number(event.target.value) })}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
            className="relative h-11 w-full cursor-pointer appearance-none rounded-full bg-transparent focus-visible:outline-2 focus-visible:outline-flv-accent [&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-transparent [&::-moz-range-thumb]:shadow-[0_0_0_1px_rgb(0_0_0/0.5)] [&::-webkit-slider-thumb]:size-7 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgb(0_0_0/0.5)]"
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span aria-hidden data-picker-sample className="size-11 shrink-0 rounded-lg border border-flv-field-line" style={{ backgroundColor: draft }} />
        <input
          type="text"
          inputMode="text"
          spellCheck={false}
          autoComplete="off"
          aria-label={`${label}: hex`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={text}
          disabled={disabled}
          onChange={(event) => setText(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text')

            // A whole colour replaces what was there and applies at once; a fragment pastes as text.
            if (normalizeHex({ text: pasted })) {
              event.preventDefault()
              commitHex({ raw: pasted })
            }
          }}
          onBlur={() => commitHex({ raw: text })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitHex({ raw: text })
            }

            if (event.key === 'Escape' && (error || text !== value)) {
              // The first Esc puts the field back; the next one leaves the picker.
              event.preventDefault()
              event.stopPropagation()
              setText(value)
              setError(false)
            }
          }}
          className={cn('min-h-11 w-28 rounded-lg border bg-white px-2 font-mono text-sm text-flv-ink', {
            'border-flv-accent': error,
            'border-flv-field-line': !error,
          })}
        />
        <span className="font-body text-xs text-flv-muted">{colourName({ color: draft })}</span>
      </div>
      {error ? (
        <span id={errorId} role="alert" className="font-body text-xs text-flv-accent">
          Enter a hex colour, like #c4a15a.
        </span>
      ) : null}
    </div>
  )
}
