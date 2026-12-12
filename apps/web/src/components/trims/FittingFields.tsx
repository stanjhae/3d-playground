import { Minus, Plus } from 'lucide-react'

import { cn } from '../../lib/cn'
import { choiceClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { CORD_SWATCHES, type GarmentFitting, POCKET_SWATCHES, TRIM_LIMITS, type TrimEdit, ZIP_SWATCHES, fittingLimits, scaleFitting } from '../../lib/trims/garment-trims'
import { MmField } from './trim-fields'
import { panelScaleOf } from './trim-scale'

/** How much a press of Smaller or Larger changes a fitting: a tenth. */
const SIZE_STEP = 1.1

/**
 * A picked drawstring's, zip's or set of belt loops' own settings: its
 * sizes in millimetres, Smaller and Larger (the corner handle's
 * alternative without a drag), its colour, a zip's direction and teeth,
 * and how many loops. Each change is one undo step.
 */
export function FittingFields({ fitting, name, run }: { fitting: GarmentFitting; name: string; run: (edit: TrimEdit, done: string) => boolean }) {
  const scale = () => panelScaleOf({ panel: fitting.panel })
  const patch = (change: Extract<TrimEdit, { type: 'fitting' }>['patch'], done: string) => run({ type: 'fitting', id: fitting.id, patch: change, scale: scale() }, done)
  const limits = fittingLimits(fitting.kind)
  const cm = (mm: number) => `${(mm / 10).toFixed(1)} cm`
  const sizeWords = (entry: Pick<GarmentFitting, 'w' | 'h'>) =>
    fitting.kind === 'drawstring' ? `eyelets ${cm(entry.w)} apart, cords ${cm(entry.h ?? 0)}` : fitting.kind === 'zip' ? `${cm(entry.w)} long` : `${cm(entry.w)} across, loops ${cm(entry.h ?? 0)} high`
  const resize = (ratio: number) => {
    const edit = scaleFitting({ fitting, ratio, scale: scale() })
    const after = edit.type === 'fitting' ? { w: edit.patch.w ?? fitting.w, h: edit.patch.h ?? fitting.h } : fitting
    run(edit, `${name} ${sizeWords(after)}.`)
  }
  const atMost = fitting.w >= limits.w.max || (limits.h !== null && (fitting.h ?? 0) >= limits.h.max)
  const atLeast = fitting.w <= limits.w.min || (limits.h !== null && (fitting.h ?? 0) <= limits.h.min)
  const swatches = fitting.kind === 'drawstring' ? CORD_SWATCHES : fitting.kind === 'zip' ? ZIP_SWATCHES : POCKET_SWATCHES
  const colourNoun = fitting.kind === 'drawstring' ? 'Cord' : fitting.kind === 'zip' ? 'Tape' : 'Loop'

  return (
    <div className="flex flex-col gap-2" data-testid="fitting-fields" data-fitting-kind={fitting.kind}>
      <div className="flex flex-wrap items-end gap-2">
        <MmField
          name="fitting-width"
          label={fitting.kind === 'drawstring' ? 'Eyelets apart, mm' : fitting.kind === 'zip' ? 'Length, mm' : 'Across, mm'}
          value={fitting.w}
          limits={limits.w}
          apply={(w) => patch({ w }, `${name} ${sizeWords({ w, h: fitting.h })}.`)}
        />
        {limits.h ? (
          <MmField
            name="fitting-height"
            label={fitting.kind === 'drawstring' ? 'Cord length, mm' : 'Loop height, mm'}
            value={fitting.h ?? limits.h.min}
            limits={limits.h}
            apply={(h) => patch({ h }, `${name} ${sizeWords({ w: fitting.w, h })}.`)}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={`${name} size`}>
        <button type="button" disabled={atLeast} onClick={() => resize(1 / SIZE_STEP)} className={cn(choiceClass({ selected: false }), 'inline-flex items-center gap-1')}>
          <Minus aria-hidden className="size-4" />
          Smaller
        </button>
        <button type="button" disabled={atMost} onClick={() => resize(SIZE_STEP)} className={cn(choiceClass({ selected: false }), 'inline-flex items-center gap-1')}>
          <Plus aria-hidden className="size-4" />
          Larger
        </button>
      </div>
      {fitting.kind === 'belt-loops' ? (
        <div className="flex items-center gap-2" role="group" aria-label="How many loops">
          <span className={chromeMutedClass()}>Loops</span>
          <button
            type="button"
            aria-label="Fewer loops"
            disabled={(fitting.count ?? 0) <= TRIM_LIMITS.loopCount.min}
            onClick={() => patch({ count: (fitting.count ?? 0) - 1 }, `${name}: ${(fitting.count ?? 0) - 1} loops.`)}
            className={cn(choiceClass({ selected: false }), 'inline-flex size-11 items-center justify-center px-0')}
          >
            <Minus aria-hidden className="size-4" />
          </button>
          <output className={cn('min-w-6 text-center text-flv-ink', chromeTextClass())} data-testid="loop-count">
            {fitting.count}
          </output>
          <button
            type="button"
            aria-label="More loops"
            disabled={(fitting.count ?? 0) >= TRIM_LIMITS.loopCount.max}
            onClick={() => patch({ count: (fitting.count ?? 0) + 1 }, `${name}: ${(fitting.count ?? 0) + 1} loops.`)}
            className={cn(choiceClass({ selected: false }), 'inline-flex size-11 items-center justify-center px-0')}
          >
            <Plus aria-hidden className="size-4" />
          </button>
        </div>
      ) : null}
      {fitting.kind === 'zip' ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!fitting.across} onClick={() => patch({ across: fitting.across ? null : true }, `${name} runs ${fitting.across ? 'down' : 'across'}.`)} className={choiceClass({ selected: false })}>
            {fitting.across ? 'Run it down' : 'Run it across'}
          </button>
          <button
            type="button"
            aria-pressed={fitting.teeth === 'match'}
            onClick={() => patch({ teeth: fitting.teeth === 'match' ? null : 'match' }, fitting.teeth === 'match' ? `${name} has metal teeth.` : `${name}’s teeth match its tape.`)}
            className={choiceClass({ selected: fitting.teeth === 'match' })}
          >
            Teeth match the tape
          </button>
        </div>
      ) : null}
      <fieldset className="flex flex-col gap-1">
        <legend className={chromeMutedClass()}>{colourNoun} colour</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {fitting.kind === 'drawstring' ? null : (
            <button type="button" aria-pressed={!fitting.color} onClick={() => patch({ color: null }, `${name} in the garment’s cloth.`)} className={choiceClass({ selected: !fitting.color })}>
              Garment’s
            </button>
          )}
          {swatches.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`${colourNoun} colour ${color}`}
              aria-pressed={fitting.color === color}
              onClick={() => patch({ color }, `${name} colour changed.`)}
              className={cn('size-8 rounded-full border border-flv-line pointer-coarse:size-11', { 'ring-2 ring-flv-accent ring-offset-2': fitting.color === color })}
              style={{ background: color }}
            />
          ))}
          <input
            type="color"
            name="fitting-colour"
            aria-label={`Another ${colourNoun.toLowerCase()} colour`}
            value={fitting.color ?? '#f3efe6'}
            onChange={(event) => patch({ color: event.target.value as `#${string}` }, `${name} colour changed.`)}
            className="size-8 border border-flv-line bg-flv-paper pointer-coarse:size-11"
          />
        </div>
      </fieldset>
    </div>
  )
}
