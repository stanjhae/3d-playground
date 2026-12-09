import { CANONICAL_LIMITS } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { activeTemplate, useEditorStore } from '../../lib/editor-store'
import { repeatCm } from '../../lib/print-resolution'
import { formatLength, usePrintUnit } from '../../lib/print-units'
import { chromeKickerClass } from '../../lib/studio-chrome'
import { CommitSlider } from './CommitSlider'
import { FillColours } from './FillColours'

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

  return (
    <section aria-label="Pattern settings" className="flex flex-col gap-3 border-t border-flv-line pt-4" data-testid="base-pattern-controls">
      <p className={cn(chromeKickerClass())}>Pattern settings</p>
      <FillColours colors={base.colors} inkLabel={inkLabel} onChange={({ colors }) => setBaseStyle({ colors })} />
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
    </section>
  )
}
