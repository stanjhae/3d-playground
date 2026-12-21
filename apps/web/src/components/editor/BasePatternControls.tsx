import {
  GRADIENT_CSS_ANGLE,
  GRADIENT_DIRECTIONS,
  GRADIENT_DIRECTION_LABELS,
  GRADIENT_ENDS,
  GRADIENT_LIMITS,
} from '../../lib/base-gradient'
import { repeatFactor } from '../../lib/base-motifs'
import { BLEND_LIMITS } from '../../lib/base-gradient'
import {
  blendPanelLabel,
  blendPointName,
  canAddPoint,
  canRemovePoint,
  nudgedPoint,
  useBlendPoints,
} from '../../lib/blend-points'
import { type BlendBase, CANONICAL_LIMITS, type Color, type GradientBase } from '../../lib/canonical-document'
import { colourName } from '../../lib/colour-palette'
import { announce } from '../../lib/studio-announcer'
import { cn } from '../../lib/cn'
import { activeTemplate, useEditorStore } from '../../lib/editor-store'
import { repeatCm } from '../../lib/print-resolution'
import { formatLength, usePrintUnit } from '../../lib/print-units'
import { choiceClass, chromeKickerClass, chromeMutedClass } from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'
import { CommitSlider } from './CommitSlider'
import { ColourChoice } from './ColourChoice'
import { ColourSummary, OptionGroup } from '../ui/OptionGroup'

/** A turn in radians as whole degrees, −180 shown as 180 (the same turn). */
function degreesOf({ angle }: { angle: number }) {
  const degrees = Math.round((angle * 180) / Math.PI)
  return degrees === -180 ? 180 : degrees
}

/**
 * The cloth pattern's own settings, in the Patterns step: its colour, the
 * size of one repeat and its turn. The ground is the cloth colour, chosen
 * in Colour & fabric (client, 19 Dec: keep the two choices apart). Each
 * change is one undo step and saved with the design; only a patterned base
 * on a canonical garment has them.
 */
export function BasePatternControls() {
  const base = useEditorStore((state) => state.garmentBase)
  const setBaseStyle = useEditorStore((state) => state.setBaseStyle)
  const patternMode = useEditorStore((state) => Boolean(state.document.pattern))
  const unit = usePrintUnit((state) => state.unit)

  if (!base || base.kind === 'solid') {
    return null
  }

  if (base.kind === 'gradient') {
    return <GradientControls base={base} />
  }

  if (base.kind === 'blend') {
    return <BlendControls base={base} />
  }

  const factor = base.kind === 'motif' ? repeatFactor({ pattern: base.motif }) : 1

  // One repeat on the cloth, the same on every side (expert audit P1-4); the share only where nothing measures it.
  const repeatText = (value: number) => {
    const template = activeTemplate()
    // Pattern mode's pieces take the print at the model's scale (`patternPrintUv`), so the model's is a fair estimate.
    const repeat = repeatCm({ template, period: value * factor })
    return repeat ? `${repeat.measured && !patternMode ? '' : 'about '}${formatLength({ cm: repeat.cm, unit })} repeat` : `${Math.round(value * factor * 100)}% of the side`
  }
  const inkLabel = base.kind === 'stripes' ? 'Stripes' : base.kind === 'check' ? 'Squares' : 'Pattern'

  const pair = base.colors

  // Two groups, both open: the pattern's colour, then its size and angle.
  return (
    <section aria-label="Pattern settings" className="flex flex-col border-t border-flv-line pt-3" data-testid="base-pattern-controls">
      <p className={cn(chromeKickerClass())}>Pattern settings</p>
      <OptionGroup id="pattern.ink" title={inkLabel} summary={<ColourSummary color={base.colors[1]} />} defaultOpen>
        <ColourChoice label={`${inkLabel} colour`} value={base.colors[1]} presetName={({ preset }) => `${inkLabel} ${preset.name}`} onChange={({ color }) => setBaseStyle({ colors: [pair[0], color] })} />
      </OptionGroup>
      <OptionGroup id="pattern.size" title="Size and angle" summary={`${repeatText(base.period)} · ${degreesOf({ angle: base.angle ?? 0 })}°`} defaultOpen>
        <CommitSlider
          label="Pattern size"
          ariaLabel="Pattern size"
          value={base.period}
          min={CANONICAL_LIMITS.minPatternPeriod}
          max={CANONICAL_LIMITS.maxPatternPeriod}
          step={0.01}
          shown={repeatText}
          onCommit={({ value }) => setBaseStyle({ period: value })}
        />
        <CommitSlider
          label="Pattern angle"
          ariaLabel="Pattern angle"
          value={degreesOf({ angle: base.angle ?? 0 })}
          min={-180}
          max={180}
          step={5}
          shown={(value) => `${Math.round(value)}°`}
          onCommit={({ value }) => setBaseStyle({ angle: (value * Math.PI) / 180 })}
        />
      </OptionGroup>
    </section>
  )
}

/**
 * A gradient's settings (21 Dec): its two colours, named by where each sits
 * ("Top colour", "Bottom colour"), which way it runs, and where the two
 * meet. The first colour is the cloth colour, so changing it here changes
 * the cloth colour in Colour & fabric too. Each change is one undo step; the
 * slider commits when let go.
 */
function GradientControls({ base }: { base: GradientBase }) {
  const setBaseStyle = useEditorStore((state) => state.setBaseStyle)
  const [first, second] = GRADIENT_ENDS[base.direction]
  const pair = base.colors
  const meet = (value: number) =>
    Math.abs(value - 0.5) < 0.005 ? 'Half way' : `${Math.round(value * 100)}% of the way from the ${first.toLowerCase()}`

  return (
    <section aria-label="Gradient settings" className="flex flex-col border-t border-flv-line pt-3" data-testid="base-pattern-controls">
      <p className={cn(chromeKickerClass())}>Gradient settings</p>
      <OptionGroup
        id="gradient.colours"
        title="Colours"
        summary={
          <span className="inline-flex items-center gap-1">
            <ColourSummary color={pair[0]} />
            <ColourSummary color={pair[1]} />
          </span>
        }
        defaultOpen
      >
        <div className="flex flex-col gap-2" data-testid="gradient-colours">
          <p className="font-body text-sm font-medium text-flv-ink" data-gradient-end="first">
            {first} colour
          </p>
          <ColourChoice
            label={`${first} colour`}
            value={pair[0]}
            presetName={({ preset }) => `${first} ${preset.name}`}
            onChange={({ color }) => setBaseStyle({ colors: [color, pair[1]] })}
          />
          <p className="font-body text-sm font-medium text-flv-ink" data-gradient-end="second">
            {second} colour
          </p>
          <ColourChoice
            label={`${second} colour`}
            value={pair[1]}
            presetName={({ preset }) => `${second} ${preset.name}`}
            onChange={({ color }) => setBaseStyle({ colors: [pair[0], color] })}
          />
          <button
            type="button"
            className={cn(choiceClass({ selected: false }), 'self-start')}
            onClick={() => setBaseStyle({ colors: [pair[1], pair[0]] })}
          >
            Swap the colours
          </button>
          <p className={chromeMutedClass()}>The {first.toLowerCase()} colour is also your cloth colour.</p>
        </div>
      </OptionGroup>
      <OptionGroup id="gradient.direction" title="Direction and blend" summary={`${GRADIENT_DIRECTION_LABELS[base.direction]} · ${meet(base.midpoint)}`} defaultOpen>
        <RadioGroup aria-label="Gradient direction" className="grid grid-cols-2 gap-1.5" data-testid="gradient-direction">
          {GRADIENT_DIRECTIONS.map((direction) => (
            <button
              key={direction}
              type="button"
              role="radio"
              aria-checked={base.direction === direction}
              data-gradient-direction={direction}
              onClick={() => setBaseStyle({ direction })}
              className={cn(choiceClass({ selected: base.direction === direction }), 'flex items-center justify-start gap-2 py-1.5 text-left')}
            >
              <span
                aria-hidden
                className="block size-6 shrink-0 rounded border border-black/15"
                style={{ backgroundImage: `linear-gradient(${GRADIENT_CSS_ANGLE[direction]}, ${pair[0]}, ${pair[1]})` }}
              />
              {GRADIENT_DIRECTION_LABELS[direction]}
            </button>
          ))}
        </RadioGroup>
        <p className={cn(chromeMutedClass(), 'mt-1')}>Left and right are as you face the front.</p>
        <CommitSlider
          label="Where the colours meet"
          ariaLabel="Where the colours meet"
          value={base.midpoint}
          min={GRADIENT_LIMITS.minMidpoint}
          max={GRADIENT_LIMITS.maxMidpoint}
          step={0.01}
          shown={meet}
          onCommit={({ value }) => setBaseStyle({ midpoint: value })}
        />
      </OptionGroup>
    </section>
  )
}

/** The plain line that says what colour blend areas are (and that they are not the voters' colour versions). */
export const BLEND_LINE = 'Tap spots on the garment and give each a colour. The cloth fades smoothly from one to the next.'

/**
 * Colour blend areas' settings (21 Dec): the points, each a colour on a
 * spot of the garment. "Add a colour point" arms a tap on the garment (3D
 * or a flat side) that places one; a picked point takes a colour from the
 * studio palette or is removed. Points are dragged on the garment, or moved
 * with the arrow keys from their handle or their row here. Each change is
 * one undo step.
 */
function BlendControls({ base }: { base: BlendBase }) {
  const setBlendPoints = useEditorStore((state) => state.setBlendPoints)
  const placing = useBlendPoints((state) => state.placing)
  const picked = useBlendPoints((state) => state.selected)
  const template = activeTemplate()
  const selected = picked !== null && picked < base.points.length ? picked : null
  const point = selected === null ? null : base.points[selected]!
  const labelOf = (index: number) =>
    blendPointName({ index, colorName: colourName({ color: base.points[index]!.color }), panelLabel: template ? blendPanelLabel({ template, panel: base.points[index]!.panel }) : base.points[index]!.panel })

  function setPoints(points: BlendBase['points'], message: string) {
    if (setBlendPoints({ points })) {
      announce({ message })
    }
  }

  function onRowKey(event: React.KeyboardEvent, index: number) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key]

    if (step) {
      event.preventDefault()
      setPoints(
        base.points.map((entry, at) => (at === index ? nudgedPoint({ point: entry, dx: step[0]!, dy: step[1]! }) : entry)),
        `Colour point ${index + 1} moved.`,
      )
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && canRemovePoint({ points: base.points })) {
      event.preventDefault()
      remove(index)
    }
  }

  function remove(index: number) {
    useBlendPoints.setState({ selected: null })
    setPoints(
      base.points.filter((_, at) => at !== index),
      `Colour point ${index + 1} removed.`,
    )
  }

  function togglePlacing() {
    const next = !placing
    useBlendPoints.setState({ placing: next })
    announce({ message: next ? 'Tap the garment where the new colour should go.' : 'Adding a colour point cancelled.' })
  }

  return (
    <section aria-label="Colour blend settings" className="flex flex-col gap-2 border-t border-flv-line pt-3" data-testid="base-pattern-controls">
      <p className={cn(chromeKickerClass())}>Colour blend settings</p>
      <p className={chromeMutedClass()} data-testid="blend-line">
        {BLEND_LINE}
      </p>
      <ol aria-label="Colour points" className="flex flex-col gap-1" data-testid="blend-points">
        {base.points.map((entry, index) => (
          <li key={index}>
            <button
              type="button"
              aria-pressed={selected === index}
              aria-label={labelOf(index)}
              aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Delete"
              data-blend-point-row={index}
              onClick={() => useBlendPoints.setState({ selected: selected === index ? null : index, placing: false })}
              onKeyDown={(event) => onRowKey(event, index)}
              className={cn(choiceClass({ selected: selected === index }), 'flex min-h-11 w-full items-center gap-2 py-1.5 text-left')}
            >
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-white font-body text-[0.65rem] font-semibold text-white shadow ring-1 ring-black/20" style={{ backgroundColor: entry.color }}>
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {colourName({ color: entry.color })} · {template ? blendPanelLabel({ template, panel: entry.panel }) : entry.panel}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        aria-pressed={placing}
        disabled={!placing && !canAddPoint({ points: base.points })}
        data-testid="blend-add-point"
        onClick={togglePlacing}
        className={cn(choiceClass({ selected: placing }), 'min-h-11 self-start')}
      >
        {placing ? 'Cancel adding' : 'Add a colour point'}
      </button>
      <p className={chromeMutedClass()} role="status" data-testid="blend-hint">
        {placing
          ? 'Now tap the garment (or a flat side) where the new colour should go.'
          : canAddPoint({ points: base.points })
            ? 'Drag a point on the garment to move it, or pick one here to recolour it.'
            : `That is the most points (${BLEND_LIMITS.maxPoints}). Remove one to add another.`}
      </p>
      {point && selected !== null ? (
        <div className="flex flex-col gap-2" data-testid="blend-point-settings">
          <ColourChoice
            label={`Colour of point ${selected + 1}`}
            value={point.color}
            presetName={({ preset }) => `Point ${selected + 1} ${preset.name}`}
            onChange={({ color }) =>
              setPoints(
                base.points.map((entry, at) => (at === selected ? { ...entry, color: color as Color } : entry)),
                `Colour point ${selected + 1} is now ${colourName({ color })}.`,
              )
            }
          />
          <button
            type="button"
            disabled={!canRemovePoint({ points: base.points })}
            data-testid="blend-remove-point"
            onClick={() => remove(selected)}
            className={cn(choiceClass({ selected: false }), 'min-h-11 self-start')}
          >
            Remove point {selected + 1}
          </button>
          {selected === 0 ? <p className={chromeMutedClass()}>Point 1’s colour is also your cloth colour.</p> : null}
        </div>
      ) : null}
    </section>
  )
}
