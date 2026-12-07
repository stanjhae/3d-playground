import { useState } from 'react'

import { cn } from '../../lib/cn'
import { type CanonicalPattern, PATTERN_TRIM_LIMITS, POCKET_EDGES, POCKET_PRINTS, type PocketEdge, type PocketPrint } from '../../lib/pattern/pattern-document'
import { useTrimView } from '../../lib/pattern/trim-view'
import { DEFAULT_COLLAR, DEFAULT_FLAP, DRESS_POCKET_REFUSAL, describeTrim, pocketPrintText, resizePocket, setButtonSize, setCollar, setPocketFlap, setPocketPrint, setPocketSewn, takesPockets } from '../../lib/pattern/trims'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'

const buttonClass = cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent disabled:opacity-50', chromeTextClass())
const fieldClass = cn('min-h-11 w-24 border border-flv-line bg-flv-paper px-2 text-flv-ink', chromeTextClass())

const EDGE_LABELS: Record<PocketEdge, string> = { top: 'Top', right: 'Right side', bottom: 'Bottom', left: 'Left side' }
const PRINT_LABELS: Record<PocketPrint, string> = { matched: 'Matched', own: 'Its own', plain: 'Plain' }

/**
 * Trims in the Pattern editor (behind `VITE_FLP_TRIMS`): add a pocket to
 * the picked piece (the front by default), add a button (click where it
 * goes, or from the keyboard, down the middle), and turn the rib collar
 * on. Pockets and buttons are then dragged, or nudged with the arrow keys,
 * on the sheet. Every change goes through the editor's `commit`, so one
 * that doesn't fit snaps back and says why.
 */
export function TrimTools({
  pattern,
  pieceLabel,
  pocketLabel = pieceLabel,
  placing,
  onAddPocket,
  onAddButton,
  onCommit,
}: {
  pattern: CanonicalPattern
  /** The piece a new pocket or button goes on. */
  pieceLabel: string
  /** The piece a new pocket goes on, when that differs (trousers: the back). */
  pocketLabel?: string
  /** A button is waiting for a click on the sheet. */
  placing: boolean
  onAddPocket: () => void
  /** `fromKeyboard`: place it at once; else wait for a click on the sheet. */
  onAddButton: (fromKeyboard: boolean) => void
  onCommit: (next: CanonicalPattern, what: string) => boolean
}) {
  const view = useTrimView()
  const trims = pattern.trims
  const pockets = trims?.pockets?.length ?? 0
  const buttons = trims?.buttons?.length ?? 0
  const collar = trims?.collar ?? null
  const fullPockets = pockets >= PATTERN_TRIM_LIMITS.pockets
  const fullButtons = buttons >= PATTERN_TRIM_LIMITS.buttons

  return (
    <fieldset className="flex flex-col gap-2" data-testid="pattern-trims">
      <legend className={chromeKickerClass()}>Trims</legend>
      <p className={chromeMutedClass()}>Real 3D pockets (with flaps), buttons and a rib collar, sewn on and draped with the garment.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={fullPockets} onClick={onAddPocket} className={buttonClass}>
          Add pocket
        </button>
        <button
          type="button"
          disabled={fullButtons}
          aria-pressed={placing}
          // A keyboard press (no pointer, so `detail` 0) places it at once; a click waits for one on the sheet.
          onClick={(event) => onAddButton(event.detail === 0)}
          className={cn(buttonClass, { 'border-flv-accent text-flv-accent': placing })}
        >
          {placing ? 'Click the pattern…' : 'Add button'}
        </button>
        <label className={cn('flex min-h-11 items-center gap-2 border border-flv-line px-3 text-flv-ink', chromeTextClass())}>
          <input
            type="checkbox"
            role="switch"
            checked={collar !== null}
            aria-checked={collar !== null}
            onChange={(event) => onCommit(setCollar({ pattern, collar: event.target.checked ? DEFAULT_COLLAR : null }), event.target.checked ? 'Rib collar on' : 'Rib collar off')}
            className="accent-flv-accent"
          />
          Rib collar
        </label>
      </div>
      <p className={chromeMutedClass()} aria-live="polite">
        {placing
          ? `Click or tap where the button goes on ${pieceLabel}. Esc cancels.`
          : fullPockets && fullButtons
            ? `${PATTERN_TRIM_LIMITS.pockets} pockets and ${PATTERN_TRIM_LIMITS.buttons} buttons is the most a garment takes.`
            : fullPockets
              ? `${PATTERN_TRIM_LIMITS.pockets} pockets is the most a garment takes.`
              : fullButtons
                ? `${PATTERN_TRIM_LIMITS.buttons} buttons is the most a garment takes.`
                : !takesPockets({ pattern })
                  ? `${DRESS_POCKET_REFUSAL} New buttons go on ${pieceLabel}; click another piece to change that.`
                  : pocketLabel === pieceLabel
                  ? `New pockets and buttons go on ${pieceLabel}; click another piece to change that.`
                  : `New pockets go on ${pocketLabel} and buttons on ${pieceLabel}; click a piece to put both there.`}
      </p>
      {collar ? (
        <label className="flex flex-wrap items-center gap-2">
          <span className={chromeMutedClass()}>Collar height, mm</span>
          <input
            type="number"
            name="collar-height"
            min={PATTERN_TRIM_LIMITS.collarMm.min}
            max={PATTERN_TRIM_LIMITS.collarMm.max}
            step={1}
            defaultValue={collar.height}
            key={collar.height}
            onBlur={(event) => {
              const height = Number.parseInt(event.target.value, 10)

              if (Number.isFinite(height) && height !== collar.height) {
                onCommit(setCollar({ pattern, collar: { ...collar, height } }), `Collar ${height} mm high`)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                ;(event.target as HTMLInputElement).blur()
              }
            }}
            className={fieldClass}
          />
        </label>
      ) : null}
      <p
        className={chromeMutedClass()}
        data-testid="pattern-trims-state"
        data-pockets={view.pockets}
        data-flaps={view.flaps}
        data-buttons={view.buttons}
        data-collar={view.collar}
        data-stitches={view.stitches}
      >
        {pockets + buttons === 0 && !collar ? 'No trims yet.' : `In 3D: ${count(view.pockets, 'pocket')}${view.flaps ? `, ${count(view.flaps, 'flap')}` : ''}, ${count(view.buttons, 'button')}${view.collar ? ', rib collar' : ''}.`}
      </p>
    </fieldset>
  )
}

function count(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** The selected pocket or button's own settings, and its remove button. */
export function SelectedTrimTools({
  pattern,
  id,
  onCommit,
  onRemove,
}: {
  pattern: CanonicalPattern
  id: string
  onCommit: (next: CanonicalPattern, what: string) => boolean
  onRemove: () => void
}) {
  const pocket = pattern.trims?.pockets?.find((entry) => entry.id === id)
  const button = pattern.trims?.buttons?.find((entry) => entry.id === id)
  const [sewnHint, setSewnHint] = useState('')

  if (!pocket && !button) {
    return null
  }

  const number = (value: string, fallback: number) => {
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) ? parsed : fallback
  }

  /** A number field that commits on Enter or leaving it, so typing doesn't re-drape at every digit. */
  const sizeField = ({ name, label, value, limits, apply }: { name: string; label: string; value: number; limits: { min: number; max: number }; apply: (mm: number) => void }) => (
    <label className="flex flex-col gap-1">
      <span className={chromeMutedClass()}>{label}</span>
      <input
        type="number"
        name={name}
        min={limits.min}
        max={limits.max}
        step={5}
        defaultValue={value}
        key={`${name}:${value}`}
        onBlur={(event) => {
          const mm = number(event.target.value, value)

          if (mm !== value) {
            apply(mm)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            ;(event.target as HTMLInputElement).blur()
          }
        }}
        className={fieldClass}
      />
    </label>
  )

  return (
    <div className="flex flex-col gap-2 border border-flv-line px-3 py-2" data-testid="pattern-trim-tools" role="group" aria-label="Selected trim">
      <p className={chromeMutedClass()}>{describeTrim({ pattern, id })}</p>
      {pocket ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            {sizeField({
              name: 'pocket-width',
              label: 'Width, mm',
              value: pocket.w,
              limits: PATTERN_TRIM_LIMITS.pocketMm,
              apply: (w) => onCommit(resizePocket({ pattern, id, w, h: pocket.h }), `Pocket ${(w / 10).toFixed(1)} cm wide`),
            })}
            {sizeField({
              name: 'pocket-height',
              label: 'Height, mm',
              value: pocket.h,
              limits: PATTERN_TRIM_LIMITS.pocketMm,
              apply: (h) => onCommit(resizePocket({ pattern, id, w: pocket.w, h }), `Pocket ${(h / 10).toFixed(1)} cm high`),
            })}
          </div>
          <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
            <legend className={chromeMutedClass()}>Sewn edges (two or three; the rest stay open)</legend>
            {POCKET_EDGES.map((edge) => {
              const on = pocket.sewn.includes(edge)

              return (
                <label key={edge} className={cn('flex min-h-11 items-center gap-2 text-flv-ink', chromeTextClass())}>
                  <input
                    type="checkbox"
                    name={`sewn-${edge}`}
                    checked={on}
                    onChange={() => {
                      const sewn = on ? pocket.sewn.filter((entry) => entry !== edge) : [...pocket.sewn, edge]

                      if (sewn.length < 2 || sewn.length > 3) {
                        setSewnHint(sewn.length < 2 ? 'A pocket is sewn on at least two edges.' : 'Leave one edge open, or it isn’t a pocket.')
                        return
                      }

                      setSewnHint('')
                      onCommit(setPocketSewn({ pattern, id, sewn }), `${EDGE_LABELS[edge]} ${on ? 'open' : 'sewn'}`)
                    }}
                    className="accent-flv-accent"
                  />
                  {EDGE_LABELS[edge]}
                </label>
              )
            })}
          </fieldset>
          {sewnHint ? (
            <p className={chromeMutedClass()} role="status">
              {sewnHint}
            </p>
          ) : null}
          <fieldset className="flex flex-col gap-1">
            <legend className={chromeMutedClass()}>Print</legend>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {POCKET_PRINTS.map((print) => (
                <label key={print} className={cn('flex min-h-11 items-center gap-2 text-flv-ink', chromeTextClass())}>
                  <input
                    type="radio"
                    name={`pocket-print-${pocket.id}`}
                    value={print}
                    checked={(pocket.print ?? 'matched') === print}
                    onChange={() => onCommit(setPocketPrint({ pattern, id, print }), `Pocket print: ${PRINT_LABELS[print].toLowerCase()}`)}
                    className="accent-flv-accent"
                  />
                  {PRINT_LABELS[print]}
                </label>
              ))}
            </div>
            <p className={chromeMutedClass()} data-testid="pocket-print-note">
              {pocketPrintText({ print: pocket.print, host: pattern.pieces.find((piece) => piece.id === pocket.piece)?.label ?? 'piece' })}.
            </p>
          </fieldset>
          <fieldset className="flex flex-wrap items-end gap-x-3 gap-y-1" data-testid="pattern-flap-tools">
            <legend className={chromeMutedClass()}>Flap</legend>
            <label className={cn('flex min-h-11 items-center gap-2 text-flv-ink', chromeTextClass())}>
              <input
                type="checkbox"
                role="switch"
                name="pocket-flap"
                checked={Boolean(pocket.flap)}
                aria-checked={Boolean(pocket.flap)}
                disabled={!pocket.flap && pocket.sewn.includes('top')}
                aria-describedby={pocket.sewn.includes('top') ? `flap-hint-${id}` : undefined}
                onChange={(event) =>
                  onCommit(setPocketFlap({ pattern, id, flap: event.target.checked ? { ...DEFAULT_FLAP, h: Math.min(DEFAULT_FLAP.h, pocket.h) } : null }), event.target.checked ? 'Flap on' : 'Flap off')
                }
                className="accent-flv-accent"
              />
              Flap over the opening
            </label>
            {pocket.flap ? (
              <>
                {sizeField({
                  name: 'flap-height',
                  label: 'Flap height, mm',
                  value: pocket.flap.h,
                  limits: { min: PATTERN_TRIM_LIMITS.flapMm.min, max: Math.min(PATTERN_TRIM_LIMITS.flapMm.max, pocket.h) },
                  apply: (h) => onCommit(setPocketFlap({ pattern, id, flap: { ...pocket.flap!, h } }), `Flap ${(h / 10).toFixed(1)} cm deep`),
                })}
                <label className={cn('flex min-h-11 items-center gap-2 text-flv-ink', chromeTextClass())}>
                  <input
                    type="checkbox"
                    name="flap-button"
                    checked={Boolean(pocket.flap.button)}
                    onChange={(event) =>
                      onCommit(
                        setPocketFlap({ pattern, id, flap: event.target.checked ? { h: pocket.flap!.h, button: true } : { h: pocket.flap!.h } }),
                        event.target.checked ? 'Flap buttoned' : 'Flap button off',
                      )
                    }
                    className="accent-flv-accent"
                  />
                  Button it down
                </label>
              </>
            ) : null}
            {pocket.sewn.includes('top') ? (
              <p id={`flap-hint-${id}`} className={cn('basis-full', chromeMutedClass())}>
                A flap goes over an open top: open the top edge first.
              </p>
            ) : null}
          </fieldset>
        </>
      ) : null}
      {button
        ? sizeField({
            name: 'button-size',
            label: 'Across, mm',
            value: button.size,
            limits: PATTERN_TRIM_LIMITS.buttonMm,
            apply: (size) => onCommit(setButtonSize({ pattern, id, size }), `Button ${(size / 10).toFixed(1)} cm across`),
          })
        : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onRemove} className={buttonClass}>
          {pocket ? 'Remove pocket' : 'Remove button'}
        </button>
      </div>
    </div>
  )
}
