import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { FIT_SIZES, sizeToTry } from '../../lib/fit-estimate'
import { useFitViewStore } from '../../lib/fit-view-store'
import { choiceClass, chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { FIT_KEY, keyColor, wornFitSummary } from '../../lib/worn-fit'
import { useWornFit } from '../../lib/worn-fit-store'
import { RadioGroup } from '../ui/RadioGroup'

/**
 * How the garment fits the figure, under the figures: in a sentence, and
 * (Fit map) in three colours on the garment with a key. Measured on the
 * stage from the cloth and the body (`WornFitMap`), in words anyone
 * shopping uses; the pattern maker's strain map stays in the pattern
 * editor. A ready garment can be tried on in other sizes; a Pattern design
 * is the size its pieces are cut. A view setting: nothing here is saved
 * with the design.
 */
export default function FitPanel() {
  const size = useFitViewStore((state) => state.size)
  const setSize = useFitViewStore((state) => state.setSize)
  const fitMap = useFitViewStore((state) => state.fitMap)
  const setFitMap = useFitViewStore((state) => state.setFitMap)
  const hasPattern = useEditorStore((state) => Boolean(state.document.pattern))
  const zones = useWornFit((state) => state.zones)
  const next = zones && !hasPattern ? sizeToTry({ size, levels: zones.map((entry) => entry.level) }) : null

  return (
    <div className="flex flex-col gap-2" data-testid="fit-panel">
      <p className={chromeKickerClass()}>{hasPattern ? 'Fit' : 'Size & fit'}</p>
      {hasPattern ? null : (
        <RadioGroup className="flex flex-wrap gap-1.5" aria-label="Garment size">
          {FIT_SIZES.map((entry) => (
            <button
              key={entry}
              type="button"
              role="radio"
              aria-checked={size === entry}
              onClick={() => setSize(entry)}
              className={cn(choiceClass({ selected: size === entry, padded: false }), 'min-w-11 px-2.5')}
            >
              {entry}
            </button>
          ))}
        </RadioGroup>
      )}
      <p className={chromeTextClass()} data-testid="fit-summary" aria-live="polite">
        {zones ? [wornFitSummary({ zones }), next ? `Try ${next.size} for ${next.gives}.` : ''].filter(Boolean).join(' ') : 'Checking the fit…'}
      </p>
      <button type="button" aria-pressed={fitMap} onClick={() => setFitMap(!fitMap)} className={cn(choiceClass({ selected: fitMap }), 'self-start')}>
        Fit map
      </button>
      {fitMap ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Fit map key">
          {FIT_KEY.map((entry) => (
            <li key={entry.level} className={cn('flex items-center gap-2', chromeTextClass())}>
              <span aria-hidden className="size-4 shrink-0 rounded-full border border-flv-line" style={{ background: keyColor(entry) }} />
              <span>
                {entry.label}: {entry.meaning}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className={chromeMutedClass()}>
        {hasPattern ? 'Measured from your pattern draped on this figure.' : 'Measured from the 3D garment on this figure. The sizes are a guide, not a graded pattern.'}
      </p>
    </div>
  )
}
