import { Ban, Check } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react'

import { GRADIENT_CSS_ANGLE, blendCss } from '../../../lib/base-gradient'
import { COLOUR_PATTERN_GROUPS, COLOUR_PATTERN_LABELS, type ColourPatternId } from '../../../lib/base-motifs'
import { useBlendPoints } from '../../../lib/blend-points'
import { CANONICAL_LIMITS, basePair } from '../../../lib/canonical-document'
import { contrastBetween } from '../../../lib/cloth-color'
import { cn } from '../../../lib/cn'
import { colourName } from '../../../lib/colour-palette'
import { isCanonicalGarment } from '../../../lib/concept-flags'
import type { PanelId } from '../../../lib/design-document'
import { type BasePatternId, activeTemplate, useEditorStore } from '../../../lib/editor-store'
import { garmentPanels } from '../../../lib/garments'
import { HOUSE_COPY } from '../../../lib/house-copy'
import { fillRepeatCm } from '../../../lib/print-resolution'
import { formatLength, usePrintUnit } from '../../../lib/print-units'
import { READY_PRINTS, READY_PRINT_GROUPS, type ReadyPrint, readyPrintsOn } from '../../../lib/ready-prints'
import { announce } from '../../../lib/studio-announcer'
import { choiceClass, chromeKickerClass, chromeMutedClass, panelTitleClass, railFrameClass } from '../../../lib/studio-chrome'
import { RadioGroup } from '../../ui/RadioGroup'
import { BasePatternControls } from '../BasePatternControls'
import { CommitSlider } from '../CommitSlider'
import { ToolIntro } from '../StudioGuide'
import { openRailEntry } from '../StudioRail'
import { patternThumbnail } from './pattern-thumbnail'

/**
 * The Patterns step (client, 19 Dec), between Colour & fabric and Draw: two
 * kinds of pattern, told apart by their tabs.
 *
 * - "Patterns in your colours" are the garment's base (`setBasePattern`):
 *   one at a time, over the cloth colour chosen in the step before, with a
 *   second colour of their own.
 * - "Ready-made prints" bring their colours (`ready-prints.ts`) and are fill
 *   layers on one side or all (`applyReadyPrint`), under anything drawn,
 *   typed or placed.
 *
 * Each has its own None, and choosing one kind never removes the other.
 */

const KINDS = [
  { id: 'colour', label: 'Patterns in your colours', line: 'One pattern over the whole garment. It keeps your cloth colour and adds one of its own.' },
  { id: 'print', label: 'Ready-made prints', line: 'Finished prints with their own colours, for one side or every side.' },
] as const

const NONE = 'None'

type Kind = (typeof KINDS)[number]['id']

const linkClass =
  'inline-flex min-h-11 items-center self-start font-body text-sm font-medium text-flv-ink underline underline-offset-4 hover:text-flv-accent focus-visible:outline-2 focus-visible:outline-flv-accent'

/**
 * The second colour a plain garment's first pattern takes: the one in hand
 * if it shows on the cloth, else dark on light cloth and cream on dark, so a
 * tap always changes something you can see.
 */
export function firstPatternInk({ ground, inHand }: { ground: string; inHand: string }) {
  if (contrastBetween({ a: ground, b: inHand }) >= 1.6) {
    return inHand
  }

  const [dark, cream] = ['#1a1c22', '#f7f3ea'] as const
  return contrastBetween({ a: ground, b: dark }) >= contrastBetween({ a: ground, b: cream }) ? dark : cream
}

/** One choice in a grid: a square picture, its name, and a tick when it is on. */
function PatternTile({ id, label, name = label, selected, picture, onPick }: { id: string; label: string; name?: string; selected: boolean; picture: ReactNode; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      data-pattern-tile={id}
      onClick={onPick}
      className={cn(choiceClass({ selected, shape: 'tile', padded: false }), 'relative flex min-w-0 flex-col items-stretch gap-1 p-1 text-center')}
    >
      <span aria-hidden className="relative block aspect-square w-full overflow-hidden rounded-md border border-flv-line">
        {picture}
      </span>
      <span className="font-body text-xs leading-tight font-medium break-words" data-pattern-name>
        {label}
      </span>
      {selected ? (
        <span aria-hidden className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-flv-accent text-white ring-2 ring-white" data-pattern-tick>
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      ) : null}
    </button>
  )
}

function NoneTile({ name, selected, onPick }: { name: string; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      data-pattern-tile="none"
      onClick={onPick}
      className={cn(choiceClass({ selected, shape: 'tile', padded: false }), 'flex items-center justify-center gap-2 px-3 py-2')}
    >
      <Ban aria-hidden className="size-4" />
      {NONE}
      {selected ? <Check aria-hidden className="size-4 text-flv-accent" strokeWidth={3} data-pattern-tick /> : null}
    </button>
  )
}

/** `settings`: the picked tile is in this row, so a link under it leads back up to the settings its pick brought in. */
function TileRow({ title, settings = null, children }: { title: string; settings?: { label: string; target: RefObject<HTMLDivElement | null> } | null; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-1.5">
      <p className={chromeKickerClass()}>{title}</p>
      {/* Wide enough for the longest word of any name (Basketweave) on one line: three a row in the rail and on a phone. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1.5">{children}</div>
      {settings ? (
        <button
          type="button"
          className={linkClass}
          onClick={() => {
            settings.target.current?.scrollIntoView({ block: 'start' })
            settings.target.current?.focus({ preventScroll: true })
          }}
        >
          {settings.label}
        </button>
      ) : null}
    </div>
  )
}

/** "the front", "the front and the back", "every side". */
function sideWords({ sides, all }: { sides: readonly string[]; all: number }) {
  if (sides.length >= all && all > 1) {
    return 'every side'
  }

  const named = sides.map((side) => `the ${side.toLowerCase()}`)
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : (named[0] ?? '')
}

function ColourPatterns({ canonical, covered, onShowPrints }: { canonical: boolean; covered: string | null; onShowPrints: () => void }) {
  const picked = useEditorStore((state) => state.basePatternId)
  const base = useEditorStore((state) => state.garmentBase)
  const setBasePattern = useEditorStore((state) => state.setBasePattern)
  const inHand = useEditorStore((state) => state.paintColor)
  const cloth = useEditorStore((state) => state.overrides.find((entry) => entry.meshName === 'body')?.color ?? '#f1efea')
  const patterned = base && base.kind !== 'solid' ? base : null
  const settings = useRef<HTMLDivElement | null>(null)
  const blendOn = base?.kind === 'blend'

  // Leaving colour areas (another pattern, undo) puts away a point being added or picked.
  useEffect(() => {
    if (!blendOn) {
      useBlendPoints.setState({ placing: false, selected: null, dragging: null })
    }
  }, [blendOn])

  // Leaving the step puts away "Add a colour point".
  useEffect(() => () => useBlendPoints.setState({ placing: false, dragging: null }), [])
  const ground = patterned ? basePair({ base: patterned })[0] : cloth
  const ink = patterned ? basePair({ base: patterned })[1] : firstPatternInk({ ground, inHand })
  // A model without a template draws only these two, and a fade.
  const groups = canonical ? COLOUR_PATTERN_GROUPS : [{ id: 'plain', label: 'Patterns', patterns: ['stripe', 'check'] as const }]

  function pick({ pattern, label }: { pattern: BasePatternId; label: string }) {
    setBasePattern({ patternId: pattern, ink })
    announce({
      message:
        pattern === 'solid'
          ? 'Pattern removed. Your cloth colour stays.'
          : pattern === 'gradient'
            ? 'Gradient on, from your cloth colour at the top to a second colour at the hem.'
            : pattern === 'blend'
              ? 'Colour areas on, with two colour points on the front. Drag them, or add more.'
              : `${label} pattern on, over your cloth colour.`,
    })
  }

  return (
    <>
      {covered ? (
        <div className="flex flex-col rounded-lg bg-flv-soft px-3 pt-2" data-testid="pattern-covered">
          <p className="font-body text-sm text-flv-ink">{covered}</p>
          <button type="button" className={linkClass} onClick={onShowPrints}>
            Show ready-made prints
          </button>
        </div>
      ) : null}
      <NoneTile name="None, no pattern" selected={picked === 'solid'} onPick={() => pick({ pattern: 'solid', label: '' })} />
      {/* The chosen pattern's settings come before the rest of the catalogue, so a phone needn't scroll past it to change a colour. */}
      {canonical && patterned ? (
        <div ref={settings} tabIndex={-1} className="flex scroll-mt-2 flex-col gap-3 outline-none">
          {/* A gradient's or a blend's first colour is the cloth colour, picked in its own settings. */}
          {patterned.kind === 'gradient' || patterned.kind === 'blend' ? null : (
            <div className="flex flex-wrap items-center gap-x-2 font-body text-sm text-flv-ink" data-testid="pattern-ground">
              <span aria-hidden className="size-5 shrink-0 rounded-full border border-black/15" style={{ backgroundColor: ground }} />
              Cloth: {colourName({ color: ground })}
              <button type="button" className={linkClass} onClick={() => openRailEntry({ id: 'cloth' })}>
                Change in Colour &amp; fabric
              </button>
            </div>
          )}
          <BasePatternControls />
        </div>
      ) : null}
      {/* Two colours blended over the whole garment (client, 21 Dec), one at a time with the patterns. */}
      {canonical ? (
        <TileRow
          title="Blends"
          settings={
            patterned && picked === 'gradient'
              ? { label: 'Change its colours and direction', target: settings }
              : patterned && picked === 'blend'
                ? { label: 'Change its colour points', target: settings }
                : null
          }
        >
          <PatternTile
            id="gradient"
            label={HOUSE_COPY.gradient}
            selected={picked === 'gradient'}
            onPick={() => pick({ pattern: 'gradient', label: HOUSE_COPY.gradient })}
            picture={
              <span
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    patterned?.kind === 'gradient'
                      ? `linear-gradient(${GRADIENT_CSS_ANGLE[patterned.direction]}, ${patterned.colors[0]}, ${patterned.colors[1]})`
                      : `linear-gradient(180deg, ${ground}, ${ink})`,
                }}
              />
            }
          />
          {/* Colour blend areas (21 Dec): colours placed on the garment itself, blending between them. */}
          <PatternTile
            id="blend"
            label={HOUSE_COPY.blend}
            name={`${HOUSE_COPY.blend}: colours you place on the garment, blending between them`}
            selected={picked === 'blend'}
            onPick={() => pick({ pattern: 'blend', label: HOUSE_COPY.blend })}
            picture={
              <span
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    patterned?.kind === 'blend'
                      ? `radial-gradient(circle at 25% 25%, ${patterned.points[0]!.color}, transparent 60%), ${blendCss({ colors: patterned.points.map((point) => point.color) })}`
                      : `radial-gradient(circle at 25% 25%, ${ground}, transparent 60%), radial-gradient(circle at 75% 80%, ${ink}, transparent 60%), linear-gradient(135deg, ${ground}, ${ink})`,
                }}
              />
            }
          />
        </TileRow>
      ) : null}
      {groups.map((group) => (
        <TileRow
          key={group.id}
          title={group.label}
          settings={canonical && patterned && group.patterns.some((pattern) => pattern === picked) ? { label: 'Change its colour and size', target: settings } : null}
        >
          {group.patterns.map((pattern: ColourPatternId) => (
            <PatternTile
              key={pattern}
              id={pattern}
              label={COLOUR_PATTERN_LABELS[pattern]}
              selected={picked === pattern}
              onPick={() => pick({ pattern, label: COLOUR_PATTERN_LABELS[pattern] })}
              picture={<span className="absolute inset-0 bg-cover" style={{ backgroundColor: ground, backgroundImage: `url(${patternThumbnail({ pattern, ground, ink })})` }} />}
            />
          ))}
          {canonical ? null : (
            <PatternTile
              id="gradient"
              label={HOUSE_COPY.gradient}
              selected={picked === 'gradient'}
              onPick={() => pick({ pattern: 'gradient', label: HOUSE_COPY.gradient })}
              picture={<span className="absolute inset-0" style={{ backgroundImage: `linear-gradient(180deg, ${ink}, ${ground})` }} />}
            />
          )}
        </TileRow>
      ))}
    </>
  )
}

function ReadyPrints({ panels, on }: { panels: readonly { id: PanelId; label: string }[]; on: ReturnType<typeof readyPrintsOn> }) {
  const applyReadyPrint = useEditorStore((state) => state.applyReadyPrint)
  const clearReadyPrints = useEditorStore((state) => state.clearReadyPrints)
  const sizeReadyPrints = useEditorStore((state) => state.sizeReadyPrints)
  const showPanel = useEditorStore((state) => state.showPanel)
  const patternId = useEditorStore((state) => state.basePatternId)
  const unit = usePrintUnit((state) => state.unit)
  const settings = useRef<HTMLDivElement | null>(null)
  // Opens on the one side that has a print, else on every side.
  const [side, setSide] = useState<PanelId | 'all'>(() => (on.size === 1 && panels.length > 1 ? [...on.keys()][0]! : 'all'))
  const scope = side === 'all' ? panels : panels.filter((panel) => panel.id === side)
  const here = scope.map((panel) => on.get(panel.id) ?? null)
  const first = here.find((entry) => entry !== null) ?? null
  const same = first !== null && here.every((entry) => entry?.print.id === first.print.id)
  const where = sideWords({ sides: scope.map((panel) => panel.label), all: panels.length })
  const locked = here.filter((entry) => entry?.locked).length

  function apply({ print }: { print: ReadyPrint }) {
    const ids = applyReadyPrint({ printId: print.id, side })
    announce({
      message:
        ids.length > 0
          ? `${print.label} print on ${where}, under anything drawn, typed or placed there.`
          : locked > 0
            ? `The print on ${where} is locked. Unlock it in the layer list to change it.`
            : `${print.label} print is already on ${where}.`,
    })
  }

  function clear() {
    const count = clearReadyPrints({ side })
    announce({
      message: count > 0 ? `Ready-made print removed from ${where}. Nothing else changed.` : locked > 0 ? `The print on ${where} is locked. Unlock it in the layer list to remove it.` : `No ready-made print on ${where}.`,
    })
  }

  const sizeText = (tile: number) => {
    const repeat = fillRepeatCm({ template: activeTemplate(), tile })
    return repeat ? `${repeat.measured ? '' : 'about '}${formatLength({ cm: repeat.cm, unit })} repeat` : `${Math.round(tile * 100)}% of the front`
  }

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <p className={chromeKickerClass()}>Where it goes</p>
        <RadioGroup aria-label="Where the print goes" className="flex flex-wrap gap-1.5">
          {[{ id: 'all' as const, label: 'Every side' }, ...panels].map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={side === option.id}
              onClick={() => {
                setSide(option.id)

                if (option.id !== 'all') {
                  showPanel({ panel: option.id })
                }
              }}
              className={choiceClass({ selected: side === option.id })}
            >
              {option.label}
            </button>
          ))}
        </RadioGroup>
      </div>
      <NoneTile name="None, no ready-made print" selected={first === null} onPick={clear} />
      {first ? (
        <div ref={settings} tabIndex={-1} className="flex scroll-mt-2 flex-col gap-2 border-t border-flv-line pt-3 outline-none" data-testid="ready-print-controls">
          <p className="font-body text-sm text-flv-ink">
            {same ? `${first.print.label} on ${where}.` : 'Different prints on different sides.'}
            {patternId !== 'solid' ? ' Your pattern stays underneath.' : ''}
          </p>
          <CommitSlider
            label="Print size"
            ariaLabel="Print size"
            value={Math.round(first.tile * 100) / 100}
            min={CANONICAL_LIMITS.minFillTile}
            max={CANONICAL_LIMITS.maxFillTile}
            step={0.01}
            shown={sizeText}
            disabled={locked === here.filter(Boolean).length}
            onCommit={({ value }) => sizeReadyPrints({ side, tile: value })}
          />
        </div>
      ) : null}
      {READY_PRINT_GROUPS.map((group) => (
        <TileRow key={group.id} title={group.label} settings={same && first.print.group === group.id ? { label: 'Change its size', target: settings } : null}>
          {READY_PRINTS.filter((print) => print.group === group.id).map((print) => (
            <PatternTile
              key={print.id}
              id={print.id}
              label={print.label}
              selected={same && first?.print.id === print.id}
              onPick={() => apply({ print })}
              picture={<img src={print.src} alt="" width={96} height={96} loading="lazy" decoding="async" draggable={false} className="absolute inset-0 size-full object-cover" />}
            />
          ))}
        </TileRow>
      ))}
    </>
  )
}

export default function PatternsStepPanel() {
  const garmentId = useEditorStore((state) => state.garmentId)
  const document = useEditorStore((state) => state.document)
  const patternId = useEditorStore((state) => state.basePatternId)
  const canonical = isCanonicalGarment({ garmentId })
  const panels = garmentPanels({ garmentId })
  const on = readyPrintsOn({ document })
  const [kind, setKind] = useState<Kind>(() => (canonical && on.size > 0 && patternId === 'solid' ? 'print' : 'colour'))
  const ids = useId()
  const tabs = useRef<Partial<Record<Kind, HTMLButtonElement | null>>>({})
  const shown: Kind = canonical ? kind : 'colour'

  // Back to the top of the panel's choices when the kind changes under a long scroll.
  const panel = useRef<HTMLDivElement | null>(null)
  const opened = useRef(false)

  useEffect(() => {
    if (opened.current) {
      panel.current?.parentElement?.scrollIntoView({ block: 'nearest' })
    }

    opened.current = true
  }, [shown])

  const covering = panels.filter((side) => on.get(side.id)?.opaque)
  const printNames = [...new Set(covering.map((side) => on.get(side.id)!.print.label))]
  const covered =
    covering.length > 0
      ? `The ${printNames.join(' and ')} print${printNames.length > 1 ? 's cover' : ' covers'} your cloth on ${sideWords({ sides: covering.map((side) => side.label), all: panels.length })}, so a pattern here won’t show there.`
      : null

  const chosen: Record<Kind, string> = {
    colour: patternId === 'solid' ? NONE : patternId === 'gradient' ? HOUSE_COPY.gradient : patternId === 'blend' ? HOUSE_COPY.blend : COLOUR_PATTERN_LABELS[patternId],
    print: on.size === 0 ? NONE : [...new Set([...on.values()].map((entry) => entry.print.label))].join(', '),
  }

  function choose({ next, focus = false }: { next: Kind; focus?: boolean }) {
    setKind(next)

    if (focus) {
      tabs.current[next]?.focus()
    }
  }

  return (
    <section className={cn(railFrameClass(), 'lg:max-w-80')} aria-label="Patterns" data-step-slot="patterns">
      <h2 className={panelTitleClass()}>Patterns</h2>
      <ToolIntro tool="patterns" />
      {canonical ? (
        <div
          role="tablist"
          aria-label="Kinds of pattern"
          className="grid grid-cols-2 gap-1.5"
          onKeyDown={(event: KeyboardEvent) => {
            const next = event.key === 'ArrowLeft' || event.key === 'Home' ? 'colour' : event.key === 'ArrowRight' || event.key === 'End' ? 'print' : null

            if (next) {
              event.preventDefault()
              choose({ next, focus: true })
            }
          }}
        >
          {KINDS.map((entry) => (
            <button
              key={entry.id}
              ref={(node) => {
                tabs.current[entry.id] = node
              }}
              type="button"
              role="tab"
              id={`${ids}-tab-${entry.id}`}
              aria-selected={shown === entry.id}
              aria-controls={`${ids}-panel`}
              tabIndex={shown === entry.id ? 0 : -1}
              data-pattern-kind={entry.id}
              onClick={() => choose({ next: entry.id })}
              className={cn(choiceClass({ selected: shown === entry.id, shape: 'tile', padded: false }), 'flex min-w-0 flex-col items-start gap-0.5 px-2.5 py-2 text-left leading-tight')}
            >
              <span>{entry.label}</span>
              <span className="max-w-full truncate text-xs font-normal text-flv-muted">{chosen[entry.id]}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div
        ref={panel}
        {...(canonical ? { role: 'tabpanel', id: `${ids}-panel`, 'aria-labelledby': `${ids}-tab-${shown}` } : {})}
        className="flex flex-col gap-3"
      >
        <p className={chromeMutedClass()}>{KINDS.find((entry) => entry.id === shown)!.line}</p>
        {shown === 'colour' ? <ColourPatterns canonical={canonical} covered={covered} onShowPrints={() => choose({ next: 'print', focus: true })} /> : <ReadyPrints panels={panels} on={on} />}
      </div>
    </section>
  )
}
