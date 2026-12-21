import {
  GRADIENT_CSS_ANGLE,
  GRADIENT_DIRECTIONS,
  GRADIENT_DIRECTION_LABELS,
  GRADIENT_ENDS,
  GRADIENT_LIMITS,
} from '../../lib/base-gradient'
import { repeatFactor } from '../../lib/base-motifs'
import { CANONICAL_LIMITS, type GradientBase } from '../../lib/canonical-document'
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
