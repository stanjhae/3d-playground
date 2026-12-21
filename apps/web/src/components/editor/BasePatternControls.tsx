import { repeatFactor } from '../../lib/base-motifs'
import { CANONICAL_LIMITS } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { activeTemplate, useEditorStore } from '../../lib/editor-store'
import { repeatCm } from '../../lib/print-resolution'
import { formatLength, usePrintUnit } from '../../lib/print-units'
import { chromeKickerClass } from '../../lib/studio-chrome'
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
