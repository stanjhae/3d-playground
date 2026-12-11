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
 * The cloth pattern's own settings (2 Dec): both colours, the size of one
 * repeat and its turn, so leopard can be a big cat's coat rather than a
 * grid of small spots. Each change is one undo step and saved with the
 * design; only a patterned base on a canonical garment has them.
 */
export function BasePatternControls() {
  const base = useEditorStore((state) => state.garmentBase)
  const setBaseStyle = useEditorStore((state) => state.setBaseStyle)
  const patternMode = useEditorStore((state) => Boolean(state.document.pattern))
  const unit = usePrintUnit((state) => state.unit)

  if (!base || base.kind === 'solid') {
    return null
  }

  // One repeat on the cloth, the same on every side (expert audit P1-4); the share stays for where it is unmeasured.
  const repeatText = (value: number) => {
    const share = `${Math.round(value * 100)}% of the side`
    const repeat = repeatCm({ template: activeTemplate(), period: value, patternMode })
    return repeat ? `${repeat.measured ? '' : 'about '}${formatLength({ cm: repeat.cm, unit })} repeat (${share})` : share
  }
  const inkLabel = base.kind === 'stripes' ? 'Stripes' : base.kind === 'check' ? 'Squares' : 'Pattern'

  const pair = base.colors

  function setColour({ index, color }: { index: 0 | 1; color: string }) {
    const colors: [string, string] = [pair[0], pair[1]]
    colors[index] = color
    setBaseStyle({ colors })
  }

  // Three groups, the pattern's colour open (client mockups, 11 Dec): ground, pattern, size and angle.
  return (
    <section aria-label="Pattern settings" className="flex flex-col border-t border-flv-line pt-3" data-testid="base-pattern-controls">
      <p className={cn(chromeKickerClass())}>Pattern settings</p>
      <OptionGroup id="pattern.ground" title="Ground" summary={<ColourSummary color={base.colors[0]} />}>
        <ColourChoice label="Ground colour" value={base.colors[0]} presetName={({ preset }) => `Ground ${preset.name}`} onChange={({ color }) => setColour({ index: 0, color })} />
      </OptionGroup>
      <OptionGroup id="pattern.ink" title={inkLabel} summary={<ColourSummary color={base.colors[1]} />} defaultOpen>
        <ColourChoice label={`${inkLabel} colour`} value={base.colors[1]} presetName={({ preset }) => `${inkLabel} ${preset.name}`} onChange={({ color }) => setColour({ index: 1, color })} />
      </OptionGroup>
      <OptionGroup id="pattern.size" title="Size and angle" summary={`${Math.round(base.period * 100)}% · ${degreesOf({ angle: base.angle ?? 0 })}°`}>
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
