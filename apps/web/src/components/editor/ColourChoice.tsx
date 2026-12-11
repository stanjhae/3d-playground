import { Hash, Pipette, Plus } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { cn } from '../../lib/cn'
import { eyeDropper, normalizeHex, pickScreenColour, useRecentColours } from '../../lib/colour-input'
import { colourWords } from '../../lib/colour-words'
import { useMoodBoardColours } from '../../lib/mood-board-shared'
import { INK_COLORS, type InkColor } from '../../lib/paint-colors'
import { MOOD_BOARD } from '../../lib/studio-flags'

/**
 * The one colour control (client photos 7 and 8, 11 Dec): cloth, ground,
 * pattern, brush and words all pick colour the same way. One grid of
 * smaller swatches: the house colours, then the colour in use and recent
 * ones as swatches of their own, a clear ring on the one in use; any colour
 * and the eyedropper are buttons in the same grid; the hex code waits
 * behind a small toggle, with the colour's name beside it.
 *
 * Each swatch is a 44px button around a 28px dot, so the grid reads lighter
 * while every target stays finger-sized.
 */
export const RECENT_SHOWN = 4

/** The swatches shown after the house ones: the colour in use when it isn't one, then recents. */
export function extraSwatches({
  current,
  presets,
  recents,
  board = [],
  limit = RECENT_SHOWN,
}: {
  current: string
  presets: readonly { value: string }[]
  recents: readonly string[]
  board?: readonly string[]
  limit?: number
}) {
  const known = new Set(presets.map((preset) => preset.value.toLowerCase()))
  const extra: { color: string; kind: 'current' | 'recent' | 'board' }[] = []

  function add(color: string, kind: 'current' | 'recent' | 'board') {
    const key = color.toLowerCase()

    if (!known.has(key)) {
      known.add(key)
      extra.push({ color, kind })
    }
  }

  add(current, 'current')
  recents.slice(0, limit).forEach((color) => add(color, 'recent'))
  board.forEach((color) => add(color, 'board'))
  return extra
}

/** "Navy · #1F2A44": a colour by name and code. */
export function colourLabel({ color }: { color: string }) {
  const words = colourWords({ color })
  const hex = color.toUpperCase()
  return words ? `${words[0]!.toUpperCase()}${words.slice(1)} · ${hex}` : hex
}

const dotClass = 'pointer-events-none size-7 rounded-full border border-black/15'

function swatchClass({ on }: { on: boolean }) {
  return cn(
    'grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-flv-accent disabled:cursor-not-allowed disabled:opacity-50',
    { 'ring-2 ring-flv-ink ring-inset': on, 'hover:bg-flv-line/60': !on },
  )
}

export function ColourChoice({
  label,
  value,
  onChange,
  presets = INK_COLORS,
  presetName = ({ preset }) => preset.name,
  presetTestId,
  disabled = false,
}: {
  /** What the colour is for, e.g. "Brush colour". */
  label: string
  value: string
  onChange: ({ color }: { color: string }) => void
  presets?: readonly InkColor[]
  /** What a house swatch is called to a screen reader. */
  presetName?: ({ preset }: { preset: InkColor }) => string
  presetTestId?: ({ preset }: { preset: InkColor }) => string
  disabled?: boolean
}) {
  const current = normalizeHex({ text: value }) ?? '#000000'
  const [text, setText] = useState(current)
  const [error, setError] = useState<string | null>(null)
  const [hexOpen, setHexOpen] = useState(false)
  const recents = useRecentColours((state) => state.recents)
  const rememberColour = useRecentColours((state) => state.use)
  const board = useMoodBoardColours()
  const errorId = useId()
  const hexId = useId()
  const canDrop = eyeDropper() !== null
  const extras = extraSwatches({ current, presets, recents, board: MOOD_BOARD ? board : [] })

  useEffect(() => {
    setText(current)
    setError(null)
  }, [current])

  function choose({ color, remember = true }: { color: string; remember?: boolean }) {
    setError(null)

    if (remember) {
      rememberColour({ color })
    }

    if (color.toLowerCase() !== current.toLowerCase()) {
      onChange({ color })
    }
  }

  function commitText() {
    const hex = normalizeHex({ text })

    if (!hex) {
      setError('Enter a hex colour, like #c4a15a.')
      return
    }

    setText(hex)
    choose({ color: hex })
  }

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2" data-colour-choice>
      <ul className="flex flex-wrap gap-0.5">
        {presets.map((preset) => {
          const on = preset.value.toLowerCase() === current.toLowerCase()
          return (
            <li key={preset.id}>
              <button
                type="button"
                aria-label={presetName({ preset })}
                aria-pressed={on}
                title={preset.name}
                disabled={disabled}
                data-testid={presetTestId?.({ preset })}
                // A house colour is always in the grid, so it isn't kept as a recent.
                onClick={() => choose({ color: preset.value, remember: false })}
                className={swatchClass({ on })}
              >
                <span aria-hidden className={dotClass} style={{ backgroundColor: preset.value }} />
              </button>
            </li>
          )
        })}
        {extras.map(({ color, kind }) => {
          const on = color.toLowerCase() === current.toLowerCase()
          const name = kind === 'current' ? 'Colour in use' : kind === 'board' ? 'Mood board colour' : 'Recent colour'
          return (
            <li key={`${kind}-${color}`}>
              <button
                type="button"
                aria-label={`${name} ${color}`}
                aria-pressed={on}
                title={colourLabel({ color })}
                disabled={disabled}
                onClick={() => choose({ color })}
                className={swatchClass({ on })}
              >
                <span aria-hidden className={dotClass} style={{ backgroundColor: color }} />
              </button>
            </li>
          )
        })}
        <li>
          {/* Any colour: the system picker, opened by a swatch-sized button of its own. */}
          <label
            className={cn(swatchClass({ on: false }), 'relative cursor-pointer', { 'pointer-events-none opacity-50': disabled })}
            data-tip="Any colour"
          >
            <span
              aria-hidden
              className="grid size-7 place-items-center rounded-full border border-black/15 text-white"
              style={{ backgroundImage: 'conic-gradient(#e0141f, #f0b40e, #3aa655, #1c7ed6, #8e44ad, #e0141f)' }}
            >
              <Plus className="size-4 drop-shadow" />
            </span>
            <input
              type="color"
              aria-label={`${label}: picker`}
              value={current}
              disabled={disabled}
              // Fires while dragging in the picker; commit once it closes.
              onChange={(event) => setText(event.target.value)}
              onBlur={(event) => choose({ color: event.target.value })}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
        </li>
        {canDrop ? (
          <li>
            <button
              type="button"
              aria-label={`${label}: pick from screen`}
              data-tip="Pick a colour from the screen"
              disabled={disabled}
              onClick={async () => {
                const picked = await pickScreenColour()

                if (picked) {
                  setText(picked)
                  choose({ color: picked })
                }
              }}
              className={cn(swatchClass({ on: false }), 'text-flv-ink')}
            >
              <span aria-hidden className="grid size-7 place-items-center rounded-full border border-flv-field-line">
                <Pipette className="size-4" />
              </span>
            </button>
          </li>
        ) : null}
        <li>
          <button
            type="button"
            aria-label={`${label}: hex code`}
            aria-expanded={hexOpen}
            aria-controls={hexOpen ? hexId : undefined}
            data-tip="Type a hex code"
            disabled={disabled}
            onClick={() => setHexOpen((open) => !open)}
            className={cn(swatchClass({ on: hexOpen }), 'text-flv-ink')}
          >
            <span aria-hidden className="grid size-7 place-items-center rounded-full border border-flv-field-line">
              <Hash className="size-4" />
            </span>
          </button>
        </li>
      </ul>
      {hexOpen ? (
        <div id={hexId} className="flex flex-col gap-1">
          <span className="flex items-center gap-2">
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
              onBlur={commitText}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  commitText()
                }

                if (event.key === 'Escape') {
                  // Esc reverts the field; it does not also let go of the selection.
                  event.preventDefault()
                  event.stopPropagation()
                  setText(current)
                  setError(null)
                }
              }}
              className={cn('min-h-11 w-28 rounded-lg border bg-white px-2 font-mono text-sm text-flv-ink', {
                'border-flv-accent': Boolean(error),
                'border-flv-field-line': !error,
              })}
            />
            <span className="font-body text-xs text-flv-muted">{colourWords({ color: current }) ?? ''}</span>
          </span>
          {error ? (
            <span id={errorId} className="font-body text-xs text-flv-accent">
              {error}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
