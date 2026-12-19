import { useEffect, useId, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { choiceClass, railFrameClass, chromeKickerClass, chromeMutedClass, chromeTextClass, panelTitleClass } from '../../lib/studio-chrome'
import { OptionGroup } from '../ui/OptionGroup'
import { announce } from '../../lib/studio-announcer'
import {
  BUTTON_SWATCHES,
  COLLAR_STYLES,
  type CollarStyle,
  DEFAULT_COLLAR_MM,
  FITTING_KINDS,
  FITTING_NAMES,
  TRIM_LIMITS,
  TRIM_PRESETS,
  type GarmentButton,
  type GarmentTrims,
  type PanelScale,
  type TrimEdit,
  type TrimKind,
  collarName,
  describeGarmentTrim,
  fittingOffered,
  isPatch,
  sewnAllRound,
  newTrimId,
  placedName,
  placingNoun,
  pocketSizeLimits,
  trimName,
} from '../../lib/trims/garment-trims'
import { FittingFields } from './FittingFields'
import { BandFields, MoreTrimGroups, PatchFields, StudFields } from './MoreTrims'
import { useGarmentTrimView, useTrimPlacing } from '../../lib/trims/trim-view'
import { CollarGlyph } from './CollarGlyph'
import { EDGE_LABELS, MmField, SewnEdgesField, trimButtonClass } from './trim-fields'
import { type PocketType, PocketLookFields, PocketTypePicker, addPocketLabel, placePocketType, pocketTypePreset } from './TrimPresets'
import { panelLabelOf, panelScaleOf, placeTrim } from './trim-scale'
import { BUTTON_ROW_LIMITS, buttonRowEdit, placketButtons } from './trim-placement'
import { PLACEMENT_COPY } from '../../lib/placement-copy'
import { useTouchFirst } from '../../lib/viewport'
import { ToolEmptyState } from '../editor/StudioGuide'

/**
 * The Trims tool (trims anywhere, behind `VITE_FLP_TRIMS`): add a patch
 * pocket or a button, then drag it on a side or nudge it with the arrow
 * keys; pick a collar. A click on Add waits for a click on a side or on
 * the garment; from the keyboard it goes straight onto the side being
 * worked on. Every change is one undo step.
 */
export default function TrimsPanel() {
  const trims = useEditorStore((state) => state.document.trims)
  const pattern = useEditorStore((state) => Boolean(state.document.pattern))
  const selectedTrimId = useEditorStore((state) => state.selectedTrimId)
  const paintPanel = useEditorStore((state) => state.paintPanel)
  const placing = useTrimPlacing((state) => state.kind)
  const touch = useTouchFirst()
  const view = useGarmentTrimView()
  const [notice, setNotice] = useState('')
  // What Add pocket adds (client mockup, 15 Dec): picked by picture first.
  const [pocketType, setPocketType] = useState<PocketType>('patch')
  const headingId = useId()
  const pockets = trims?.pockets?.length ?? 0
  const buttons = trims?.buttons?.length ?? 0
  const fittings = trims?.fittings?.length ?? 0
  const garmentId = useEditorStore((state) => state.garmentId)
  // Drawstrings and belt loops only where there's a waist or a hood to thread them (`fittingOffered`).
  const offered = FITTING_KINDS.filter((kind) => fittingOffered({ kind, garmentId }))
  const collar = trims?.collar ?? null

  // Leaving the tool (or this garment) drops a placement still waiting.
  useEffect(() => () => useTrimPlacing.setState({ kind: null }), [])

  useEffect(() => {
    if (!placing) {
      return
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        useTrimPlacing.setState({ kind: null })
        announce({ message: 'Placing cancelled.' })
      }
    }

    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [placing])

  if (pattern) {
    return (
      <section className={railFrameClass()} aria-labelledby={headingId} data-testid="garment-trims">
        <h2 id={headingId} className={chromeKickerClass()}>
          Pockets &amp; buttons
        </h2>
        <p className={chromeMutedClass()}>This design is in Pattern mode: add trims in the Pattern editor, where they’re sewn on as real cloth.</p>
      </section>
    )
  }

  function run(edit: TrimEdit, done: string) {
    const result = useEditorStore.getState().editGarmentTrims({ edit })
    const message = result.ok ? done : result.reason
    setNotice(result.ok ? '' : result.reason)
    announce({ message })
    return result.ok
  }

  function add(kind: TrimKind, fromKeyboard: boolean) {
    if (placing === kind) {
      useTrimPlacing.setState({ kind: null })
      return
    }

    const preset = kind === 'pocket' ? pocketTypePreset({ type: pocketType }) : null

    if (!fromKeyboard) {
      useTrimPlacing.setState({ kind, preset })
      setNotice('')
      announce({ message: PLACEMENT_COPY.trimPrompt({ kind: preset ? TRIM_PRESETS[preset].label.toLowerCase() : placingNoun(kind), touch }) })
      return
    }

    // A ready-made type goes where that type goes (a label low on the hem).
    if (preset) {
      placePocketType({ type: pocketType, run })
      return
    }

    // From the keyboard there's nothing to point with: it goes on the side being worked on.
    const id = newTrimId({ trims, kind })
    const edit = placeTrim({ kind, id, panel: paintPanel, scale: panelScaleOf({ panel: paintPanel }) })
    const ok = run(edit, `${placedName({ kind })} added on ${panelLabelOf({ panel: paintPanel })}. Arrow keys move it.`)

    if (ok) {
      // Focus the new trim on its side, so the arrow keys move it at once.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-garment-trim="${CSS.escape(id)}"]`)?.focus())
    }
  }

  const fullPockets = pockets >= TRIM_LIMITS.pockets
  const fullButtons = buttons >= TRIM_LIMITS.buttons
  const fullFittings = fittings >= TRIM_LIMITS.fittings
  const collarStyle: CollarStyle | 'none' = collar?.style ?? 'none'
  const full = [fullPockets && `${TRIM_LIMITS.pockets} pockets`, fullButtons && `${TRIM_LIMITS.buttons} buttons`, fullFittings && `${TRIM_LIMITS.fittings} fittings`].filter(Boolean).join(' and ')

  return (
    <section className={railFrameClass()} aria-labelledby={headingId} data-testid="garment-trims">
      <h2 id={headingId} className={panelTitleClass()}>
        Pockets &amp; buttons
      </h2>
      <p className={chromeMutedClass()}>{PLACEMENT_COPY.trimsIntro({ touch })}</p>
      <ToolEmptyState tool="trims" />
      {/* Pockets, Buttons, Collar types: one group each, Pockets open (client mockups, 11 Dec). */}
      {(['pocket', 'button'] as const).map((kind) => (
        <OptionGroup
          key={kind}
          id={`trims.${kind}`}
          title={kind === 'pocket' ? 'Pockets' : 'Buttons'}
          summary={kind === 'pocket' ? count(pockets, 'pocket') : count(buttons, 'button')}
          defaultOpen={kind === 'pocket'}
        >
          {kind === 'pocket' ? (
            <PocketTypePicker
              type={pocketType}
              disabled={fullPockets}
              onChange={(type) => {
                setPocketType(type)
                // Waiting to place one: it is now this type.
                if (useTrimPlacing.getState().kind === 'pocket') {
                  useTrimPlacing.setState({ kind: 'pocket', preset: pocketTypePreset({ type }) })
                }
              }}
            />
          ) : null}
          <button
            key={kind}
            type="button"
            disabled={kind === 'pocket' ? fullPockets : fullButtons}
            aria-pressed={placing === kind}
            data-trim-add={kind}
            // A keyboard press (no pointer, so `detail` 0) places it at once; a click waits for one on a side or the garment.
            onClick={(event) => add(kind, event.detail === 0)}
            className={choiceClass({ selected: placing === kind })}
          >
            {placing === kind ? PLACEMENT_COPY.trimPlacing({ touch }) : kind === 'pocket' ? addPocketLabel({ type: pocketType }) : 'Add button'}
          </button>
        </OptionGroup>
      ))}
      {/* Patches, rivets and snaps (client feedback, 15 Dec). */}
      <MoreTrimGroups add={add} placing={placing} fullPockets={fullPockets} fullButtons={fullButtons} />
      {/* Drawstrings, zips and belt loops (client feedback, 12 Dec), those that suit this garment. */}
      <OptionGroup id="trims.fitting" title="Drawstrings, zips & loops" summary={count(fittings, 'fitting')}>
        <div className="flex flex-wrap gap-2">
          {offered.map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={fullFittings}
              aria-pressed={placing === kind}
              data-trim-add={kind}
              onClick={(event) => add(kind, event.detail === 0)}
              className={choiceClass({ selected: placing === kind })}
            >
              {placing === kind ? PLACEMENT_COPY.trimPlacing({ touch }) : `Add ${FITTING_NAMES[kind].toLowerCase()}`}
            </button>
          ))}
        </div>
        {offered.length < FITTING_KINDS.length ? (
          <p className={chromeMutedClass()} data-testid="fittings-offered">
            {FITTING_KINDS.filter((kind) => !offered.includes(kind))
              .map((kind) => FITTING_NAMES[kind].toLowerCase().replace(/^drawstring$/, 'drawstrings'))
              .join(' and ')
              .replace(/^./, (first) => first.toUpperCase())}{' '}
            need a waist{offered.includes('drawstring') ? '' : ' or a hood'}, so this garment doesn’t take them.
          </p>
        ) : null}
      </OptionGroup>
      <p className={chromeMutedClass()} aria-live="polite">
        {placing
          ? PLACEMENT_COPY.trimPrompt({ kind: placingNoun(placing), touch })
          : notice || (full ? `${full} is the most a garment takes.` : '')}
      </p>
      <OptionGroup id="trims.collar" title="Collar types" summary={collarStyle === 'none' ? 'None' : collarName(collarStyle)}>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Collar</legend>
        {view.collarRefusal ? (
          <p className={chromeMutedClass()} data-testid="collar-refusal">
            {view.collarRefusal}
          </p>
        ) : null}
        <div role="radiogroup" aria-label="Collar" className="grid grid-cols-4 gap-1.5">
          {(['none', ...COLLAR_STYLES] as const).map((style) => {
            const on = collarStyle === style
            const refused = style !== 'none' && Boolean(view.collarRefusal)

            return (
              <button
                key={style}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={refused && !on}
                onClick={() => {
                  if (on) return
                  run(
                    { type: 'collar', collar: style === 'none' ? null : { style, height: DEFAULT_COLLAR_MM[style], ...(collar?.color ? { color: collar.color } : {}) } },
                    style === 'none' ? 'Collar taken off.' : `${collarName(style)} on.`,
                  )
                }}
                onKeyDown={(event) => {
                  // Arrow keys move along the group, as a radio group's do.
                  const order = ['none', ...COLLAR_STYLES] as const
                  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0

                  if (step) {
                    event.preventDefault()
                    const group = event.currentTarget.parentElement
                    const index = (order.indexOf(style) + step + order.length) % order.length
                    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.focus()
                  }
                }}
                tabIndex={on ? 0 : -1}
                className={cn(choiceClass({ selected: on, shape: 'tile', padded: false }), 'flex flex-col items-center gap-0.5 px-1 py-1.5')}
              >
                <CollarGlyph style={style} />
                {style[0]!.toUpperCase() + style.slice(1)}
              </button>
            )
          })}
        </div>
        {collar ? (
          <div className="flex flex-wrap items-end gap-2">
            <MmField
              name="collar-height"
              label={collar.style === 'rib' ? 'Collar height (mm)' : 'Collar fall (mm)'}
              value={collar.height}
              limits={TRIM_LIMITS.collarMm}
              step={1}
              apply={(height) => run({ type: 'collar', collar: { ...collar, height } }, `${collarName(collar.style)} ${height} mm`)}
            />
            <label className="flex flex-col gap-1">
              <span className={chromeMutedClass()}>Colour</span>
              <span className="flex min-h-11 items-center gap-2">
                <input
                  type="color"
                  name="collar-colour"
                  value={collar.color ?? '#f3efe6'}
                  onChange={(event) => run({ type: 'collar', collar: { ...collar, color: event.target.value as `#${string}` } }, 'Collar colour changed.')}
                  className="size-11 border border-flv-line bg-flv-paper"
                />
                {collar.color ? (
                  <button
                    type="button"
                    onClick={() => {
                      const { color: _color, ...rest } = collar
                      run({ type: 'collar', collar: rest }, 'Collar matches the garment.')
                    }}
                    className={trimButtonClass}
                  >
                    Match garment
                  </button>
                ) : (
                  <span className={chromeMutedClass()}>Matches the garment</span>
                )}
              </span>
            </label>
          </div>
        ) : null}
      </fieldset>
      </OptionGroup>
      {/* Ribbed cuffs and hem band (client feedback, 15 Dec). */}
      <BandFields run={run} />
      {selectedTrimId ? <SelectedTrim id={selectedTrimId} run={run} /> : null}
      <p
        className={chromeMutedClass()}
        data-testid="garment-trims-state"
        data-pockets={view.pockets}
        data-buttons={view.buttons}
        data-fittings={view.fittings}
        data-collar={view.collar}
        data-stitches={view.stitches}
        data-patches={view.patches}
        data-patch-art={view.patchArt}
        data-rivets={view.rivets}
        data-snaps={view.snaps}
        data-cuffs={view.cuffs}
        data-hem={view.hem}
      >
        {pockets + buttons + fittings === 0 && !collar && !trims?.cuffs && !trims?.hem
          ? 'No trims yet.'
          : `In 3D: ${count(view.pockets, 'pocket')}, ${count(view.buttons, 'button')}${view.fittings ? `, ${count(view.fittings, 'fitting')}` : ''}${view.collar ? `, ${collarName(collar!.style).toLowerCase()}` : ''}.`}
      </p>
      {view.offCloth.length ? (
        <p className="text-flv-accent" role="status" data-testid="trims-off-cloth">
          {view.offCloth.map((id) => trimName({ trims, id })).join(', ')} {view.offCloth.length === 1 ? 'is' : 'are'} off the cloth here (between pieces or past an edge), so not sewn on. Drag onto the garment.
        </p>
      ) : null}
    </section>
  )
}

function count(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** The picked pocket or button's own settings. */
function SelectedTrim({ id, run }: { id: string; run: (edit: TrimEdit, done: string) => boolean }) {
  const trims = useEditorStore((state) => state.document.trims)
  const [sewnHint, setSewnHint] = useState('')
  const pocket = trims?.pockets?.find((entry) => entry.id === id)
  const button = trims?.buttons?.find((entry) => entry.id === id)
  const fitting = trims?.fittings?.find((entry) => entry.id === id)

  if (!pocket && !button && !fitting) {
    return null
  }

  const name = trimName({ trims, id })
  const scale = () => panelScaleOf({ panel: (pocket ?? button ?? fitting)!.panel })

  return (
    <div className="flex flex-col gap-2 border border-flv-line px-3 py-2" data-testid="garment-trim-tools" role="group" aria-label={`${name} settings`}>
      <p className={chromeMutedClass()}>{describeGarmentTrim({ trims, id, panelLabel: (panel) => panelLabelOf({ panel }) })}</p>
      {pocket && isPatch(pocket) ? <PatchFields pocket={pocket} name={name} run={run} /> : null}
      {pocket && !isPatch(pocket) ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <MmField name="pocket-width" label="Width, mm" value={pocket.w} limits={pocketSizeLimits(pocket)} apply={(w) => run({ type: 'pocket', id, patch: { w }, scale: scale() }, `${name} ${(w / 10).toFixed(1)} cm wide`)} />
            <MmField name="pocket-height" label="Height, mm" value={pocket.h} limits={pocketSizeLimits(pocket)} apply={(h) => run({ type: 'pocket', id, patch: { h }, scale: scale() }, `${name} ${(h / 10).toFixed(1)} cm high`)} />
            <MmField
              name="pocket-corner"
              label="Corners, mm"
              value={pocket.r ?? 0}
              limits={TRIM_LIMITS.pocketRadiusMm}
              apply={(r) => run({ type: 'pocket', id, patch: { r }, scale: scale() }, r ? `${name} corners rounded ${r} mm` : `${name} corners square`)}
            />
          </div>
          <PocketLookFields pocket={pocket} name={name} run={run} />
          {sewnAllRound(pocket) ? null : <SewnEdgesField
            sewn={pocket.sewn}
            hint={sewnHint}
            onToggle={(edge, sewn) => {
              const on = pocket.sewn.includes(edge)

              if (sewn.length < 2 || sewn.length > 3) {
                setSewnHint(sewn.length < 2 ? 'A pocket is sewn on at least two edges.' : 'Leave one edge open, or it isn’t a pocket.')
                return
              }

              setSewnHint('')
              run({ type: 'pocket', id, patch: { sewn }, scale: scale() }, `${EDGE_LABELS[edge]} ${on ? 'open' : 'sewn'}`)
            }}
          />}
        </>
      ) : null}
      {button?.style ? <StudFields button={button} name={name} run={run} /> : null}
      {button && !button.style ? (
        <div className="flex flex-wrap items-end gap-2">
          <MmField name="button-size" label="Across, mm" value={button.size} limits={TRIM_LIMITS.buttonMm} step={1} apply={(size) => run({ type: 'button', id, patch: { size }, scale: scale() }, `${name} ${(size / 10).toFixed(1)} cm across`)} />
          <fieldset className="flex flex-col gap-1">
            <legend className={chromeMutedClass()}>Colour</legend>
            <div className="flex flex-wrap items-center gap-1.5">
              {BUTTON_SWATCHES.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Button colour ${color}`}
                  aria-pressed={button.color === color}
                  onClick={() => run({ type: 'button', id, patch: { color }, scale: scale() }, `${name} colour changed.`)}
                  className={cn('size-8 rounded-full border border-flv-line pointer-coarse:size-11', { 'ring-2 ring-flv-accent ring-offset-2': button.color === color })}
                  style={{ background: color }}
                />
              ))}
              <input
                type="color"
                name="button-colour"
                aria-label="Another button colour"
                value={button.color}
                onChange={(event) => run({ type: 'button', id, patch: { color: event.target.value as `#${string}` }, scale: scale() }, `${name} colour changed.`)}
                className={cn('size-8 border border-flv-line bg-flv-paper pointer-coarse:size-11', chromeTextClass())}
              />
            </div>
          </fieldset>
        </div>
      ) : null}
      {button ? <ButtonRowField button={button} trims={trims} run={run} scale={scale} /> : null}
      {fitting ? <FittingFields fitting={fitting} name={name} run={run} /> : null}
    </div>
  )
}

/**
 * A row of buttons down this one's placket, spaced evenly from below the
 * collar to above the hem (`buttonRowEdit`): − and + change the count, and
 * the row is laid out again each time, as one undo step.
 */
function ButtonRowField({ button, trims, run, scale }: { button: GarmentButton; trims: GarmentTrims | undefined; run: (edit: TrimEdit, done: string) => boolean; scale: () => PanelScale }) {
  const inRow = placketButtons({ trims, entry: button }).length
  const lay = (count: number) => {
    const edit = buttonRowEdit({ trims, entry: button, count, scale: scale() })

    if ('refused' in edit) {
      announce({ message: edit.refused })
      return
    }

    run(edit, `A row of ${count} buttons, evenly spaced.`)
  }
  const stepClass = 'inline-flex size-11 items-center justify-center border border-flv-line bg-white text-flv-ink hover:text-flv-accent disabled:opacity-40'

  return (
    <fieldset className="flex flex-col gap-1" data-testid="button-row">
      <legend className={chromeMutedClass()}>Row of buttons, evenly spaced</legend>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Fewer buttons in the row" disabled={inRow <= BUTTON_ROW_LIMITS.min} className={stepClass} onClick={() => lay(inRow - 1)}>
          −
        </button>
        <output aria-live="polite" aria-label="Buttons in the row" className={cn('min-w-8 text-center', chromeTextClass())}>
          {inRow}
        </output>
        <button type="button" aria-label="More buttons in the row" disabled={inRow >= BUTTON_ROW_LIMITS.max} className={stepClass} onClick={() => lay(Math.max(BUTTON_ROW_LIMITS.min, inRow + 1))}>
          +
        </button>
        <button type="button" className={cn(trimButtonClass, 'min-h-11')} onClick={() => lay(Math.max(BUTTON_ROW_LIMITS.min, inRow))}>
          Space evenly
        </button>
      </div>
    </fieldset>
  )
}
