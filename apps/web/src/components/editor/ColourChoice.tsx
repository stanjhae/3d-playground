import { Check, ChevronDown, Pipette } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

import { cn } from '../../lib/cn'
import { RECENT_LIMIT, eyeDropper, normalizeHex, pickScreenColour, usePaletteTints, useRecentColours } from '../../lib/colour-input'
import { PALETTE_BASE, PALETTE_STANDARD, PALETTE_TINTS, colourName, tickColour } from '../../lib/colour-palette'
import { useMoodBoardColours } from '../../lib/mood-board-shared'
import { INK_COLORS, type InkColor } from '../../lib/paint-colors'
import { MOOD_BOARD } from '../../lib/studio-flags'
import { ColourPicker } from './ColourPicker'

/**
 * The one colour control: cloth, ground, pattern, brush and words all pick
 * colour the same way, from an Office-style palette (client, 19 Dec). Top to
 * bottom: base colours, their tints and shades (one tap away, so the palette
 * fits a phone's tool sheet), standard brights, recent colours and the mood
 * board's; then "More colours" for any colour at all.
 *
 * The palette is one grid with one tab stop: arrow keys move between
 * swatches. Every swatch is a 44px button, so on a phone and in the studio's
 * panel the grid scrolls sideways rather than shrink them.
 */

const COLUMNS = 10

type Swatch = { key: string; name: string; value: string; testId?: string }
type SwatchGroup = { id: string; title: string; rows: Swatch[][] }

/** "Navy · #1F2A44": a colour by name and code. */
export function colourLabel({ color }: { color: string }) {
  return `${colourName({ color })} · ${color.toUpperCase()}`
}

/**
 * Up to ten recent colours that are not `shown` already, each once. The
 * colour in use comes first when nothing else on the palette has it.
 */
export function recentSwatches({ current, shown, recents }: { current: string; shown: readonly string[]; recents: readonly string[] }) {
  const known = new Set(shown.map((color) => color.toLowerCase()))
  const kept = [...new Set(recents.map((color) => color.toLowerCase()))].filter((color) => !known.has(color))
  const inUse = current.toLowerCase()
  const all = kept.map((color) => ({ color, kind: 'recent' as 'recent' | 'current' }))

  if (!known.has(inUse) && !kept.includes(inUse)) {
    all.unshift({ color: inUse, kind: 'current' })
  }

  return all.slice(0, RECENT_LIMIT)
}

/** "Dark blue, recent"; a second one of the same name is "Dark blue, recent 2". */
export function numberedNames({ names }: { names: readonly string[] }) {
  const seen = new Map<string, number>()
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1
    seen.set(name, count)
    return count > 1 ? `${name} ${count}` : name
  })
}

/** Where an arrow key lands in rows of uneven length; null for any other key. */
export function gridMove({ key, ctrlKey, row, column, lengths }: { key: string; ctrlKey: boolean; row: number; column: number; lengths: readonly number[] }) {
  const last = lengths.length - 1

  if (key === 'Home' || key === 'End') {
    const to = ctrlKey ? (key === 'Home' ? 0 : last) : row
    return { row: to, column: key === 'Home' ? 0 : lengths[to]! - 1 }
  }

  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[key]

  if (!step) {
    return null
  }

  const to = Math.min(last, Math.max(0, row + step[0]!))
  return { row: to, column: Math.min(lengths[to]! - 1, Math.max(0, column + step[1]!)) }
}

const actionClass =
  'flex min-h-11 items-center gap-1.5 rounded-lg border border-flv-line px-2 font-body text-sm text-flv-ink hover:border-flv-ink focus-visible:outline-2 focus-visible:outline-flv-accent disabled:cursor-not-allowed disabled:opacity-50'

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
  /** Colours this place adds to the palette; the house colours are on it already. */
  presets?: readonly InkColor[]
  /** What a palette swatch is called to a screen reader. */
  presetName?: ({ preset }: { preset: InkColor }) => string
  presetTestId?: ({ preset }: { preset: InkColor }) => string
  disabled?: boolean
}) {
  const current = normalizeHex({ text: value }) ?? '#000000'
  const recents = useRecentColours((state) => state.recents)
  const rememberColour = useRecentColours((state) => state.use)
  const tintsOpen = usePaletteTints((state) => state.open)
  const setTintsOpen = usePaletteTints((state) => state.setOpen)
  const board = useMoodBoardColours()
  const gridId = useId()
  const grid = useRef<HTMLDivElement | null>(null)
  const moreButton = useRef<HTMLButtonElement | null>(null)
  const [picking, setPicking] = useState(false)
  /** The recent this visit to the picker left, replaced by its next pick. */
  const visitPick = useRef<string | null>(null)
  /** The swatch the arrow keys are on, while focus is in the grid. */
  const [at, setAt] = useState<string | null>(null)

  const always = [...PALETTE_BASE, ...PALETTE_STANDARD].map((preset) => preset.value)
  const added = presets.filter((preset) => !always.includes(preset.value.toLowerCase()))
  const shown = [...always, ...added.map((preset) => preset.value)]
  const tints = tintsOpen ? PALETTE_TINTS : []
  const recent = recentSwatches({ current: tints.flat().some((tint) => tint.value === current) ? shown[0]! : current, shown, recents })
  const onBoard = (MOOD_BOARD ? board : []).filter((color) => !shown.includes(color) && !recent.some((entry) => entry.color === color))

  function presetRow({ row, from }: { row: readonly InkColor[]; from: string }): Swatch[] {
    return row.map((preset) => ({ key: `${from}-${preset.id}`, name: presetName({ preset }), value: preset.value.toLowerCase(), testId: presetTestId?.({ preset }) }))
  }

  function colourRows({ colours, from }: { colours: { color: string; note: string }[]; from: string }): Swatch[][] {
    const names = numberedNames({ names: colours.map(({ color, note }) => `${colourName({ color })}, ${note}`) })
    const swatches = colours.map(({ color }, index) => ({ key: `${from}-${color}`, name: names[index]!, value: color }))
    return Array.from({ length: Math.ceil(swatches.length / COLUMNS) }, (_, row) => swatches.slice(row * COLUMNS, (row + 1) * COLUMNS))
  }

  const groups: SwatchGroup[] = [
    { id: 'base', title: 'Colours', rows: [presetRow({ row: PALETTE_BASE, from: 'base' }), ...tints.map((row) => presetRow({ row, from: 'tint' }))] },
    { id: 'standard', title: 'Standard colours', rows: [presetRow({ row: PALETTE_STANDARD, from: 'standard' })] },
    { id: 'added', title: 'More for this item', rows: added.length > 0 ? [presetRow({ row: added, from: 'added' })] : [] },
    {
      id: 'recent',
      title: 'Recent colours',
      rows: colourRows({ colours: recent.map(({ color, kind }) => ({ color, note: kind === 'current' ? 'in use' : 'recent' })), from: 'recent' }),
    },
    { id: 'board', title: 'From your mood board', rows: colourRows({ colours: onBoard.map((color) => ({ color, note: 'mood board' })), from: 'board' }) },
  ].filter((group) => group.rows.length > 0)
  const rows = groups.flatMap((group) => group.rows)
  const swatches = rows.flat()
  // One tab stop: the swatch being visited, else the colour in use, else the first.
  const stop = (swatches.find((swatch) => swatch.key === at) ?? swatches.find((swatch) => swatch.value === current) ?? swatches[0]!).key

  // A colour in use past the edge of the scrolling grid starts in view.
  useLayoutEffect(() => {
    const box = grid.current
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]')

    if (box && chosen) {
      const over = chosen.getBoundingClientRect().right - box.getBoundingClientRect().right
      box.scrollLeft += over > 0 ? over + 8 : 0
    }
  }, [picking])

  const wasPicking = useRef(false)

  useEffect(() => {
    if (wasPicking.current && !picking) {
      moreButton.current?.focus({ preventScroll: true })
    }

    wasPicking.current = picking
  }, [picking])

  /** `visit`: from the custom picker, where each try replaces the last in the recent row. */
  function choose({ color, visit = false }: { color: string; visit?: boolean }) {
    // A colour the palette always shows isn't kept as a recent, and one already there keeps its place under the finger.
    if (!shown.includes(color) && !recents.includes(color)) {
      rememberColour({ color, instead: visit ? visitPick.current : null })
      visitPick.current = visit ? color : null
    }

    if (color !== current) {
      onChange({ color })
    }
  }

  function onGridKey(event: KeyboardEvent<HTMLDivElement>) {
    const key = (event.target as HTMLElement).closest<HTMLElement>('[data-swatch]')?.dataset.swatch
    const row = rows.findIndex((entry) => entry.some((swatch) => swatch.key === key))

    if (row < 0 || event.altKey || event.metaKey) {
      return
    }

    const to = gridMove({
      key: event.key,
      ctrlKey: event.ctrlKey,
      row,
      column: rows[row]!.findIndex((swatch) => swatch.key === key),
      lengths: rows.map((entry) => entry.length),
    })

    if (to) {
      event.preventDefault()
      const next = rows[to.row]![to.column]!.key
      setAt(next)
      grid.current?.querySelector<HTMLElement>(`[data-swatch="${next}"]`)?.focus()
    }
  }

  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-2" data-colour-choice>
      {picking ? (
        <ColourPicker
          label={label}
          value={current}
          disabled={disabled}
          onPick={({ color }) => choose({ color, visit: true })}
          onBack={() => {
            visitPick.current = null
            setPicking(false)
          }}
        />
      ) : (
        <>
          <div
            ref={grid}
            id={gridId}
            role="grid"
            aria-label={`${label}: palette`}
            data-light-surface
            onKeyDown={onGridKey}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setAt(null)
              }
            }}
            // The white surface is for the dark theme only (colours read true on it); on the light theme it would be a box inside the panel.
            // In a toolbar's popover the palette keeps the compact view's height and scrolls: the popover is placed once, by its first size.
            className="-m-1 w-fit max-w-full overflow-x-auto overscroll-x-contain rounded-xl p-1 dark:m-0 dark:bg-white [scrollbar-width:thin] in-[[role=dialog]]:max-h-56 in-[[role=dialog]]:overflow-y-auto"
          >
            {groups.map((group) => (
              <div key={group.id} role="rowgroup" aria-label={group.title} className="w-max">
                <span aria-hidden className="sticky left-0 inline-block px-1 font-body text-xs text-flv-muted">
                  {group.title}
                </span>
                {group.rows.map((row) => (
                  <div key={row[0]!.key} role="row" className="flex">
                    {row.map((swatch) => {
                      const on = swatch.value === current
                      return (
                        <div key={swatch.key} role="gridcell">
                          <button
                            type="button"
                            aria-label={swatch.name}
                            aria-pressed={on}
                            title={colourLabel({ color: swatch.value })}
                            disabled={disabled}
                            tabIndex={swatch.key === stop ? 0 : -1}
                            data-swatch={swatch.key}
                            data-testid={swatch.testId}
                            onFocus={() => setAt(swatch.key)}
                            onClick={() => choose({ color: swatch.value })}
                            className={cn(
                              'grid size-11 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-flv-accent disabled:cursor-not-allowed disabled:opacity-50',
                              { 'ring-2 ring-flv-ink ring-inset': on, 'hover:bg-flv-line': !on },
                            )}
                          >
                            <span
                              aria-hidden
                              className="pointer-events-none grid size-8 place-items-center rounded-md border border-black/20"
                              style={{ backgroundColor: swatch.value, color: tickColour({ hex: swatch.value }) }}
                            >
                              {on ? <Check className="size-5" strokeWidth={3} /> : null}
                            </span>
                          </button>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-expanded={tintsOpen}
              aria-controls={gridId}
              disabled={disabled}
              onClick={() => setTintsOpen({ open: !tintsOpen })}
              className={actionClass}
            >
              Tints & shades
              <ChevronDown aria-hidden className={cn('size-4 transition-transform', { 'rotate-180': tintsOpen })} />
            </button>
            <button ref={moreButton} type="button" aria-label={`${label}: more colours`} disabled={disabled} onClick={() => setPicking(true)} className={actionClass}>
              More colours
            </button>
            {/* Only where the browser has one (Chromium on a computer); a phone shows nothing here. */}
            {eyeDropper() ? (
              <button
                type="button"
                aria-label={`${label}: pick from screen`}
                data-tip="Pick a colour from the screen"
                disabled={disabled}
                onClick={async () => {
                  const picked = await pickScreenColour()

                  if (picked) {
                    choose({ color: picked })
                  }
                }}
                className={cn(actionClass, 'w-11 justify-center px-0')}
              >
                <Pipette aria-hidden className="size-4" />
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
