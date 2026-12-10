import { useMemo } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { easeLegend, estimateFit, FIT_SIZES, fitSummary } from '../../lib/fit-estimate'
import { useFitViewStore } from '../../lib/fit-view-store'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'

// A design with a pattern shows its strain map in place of the estimate.
const StrainMapControls = retryableLazy(() => import('../pattern/StrainMapControls').then((module) => ({ default: module.StrainMapControls })))

/**
 * Size and fit, under the figures: pick a size and see how it would sit on
 * the figure, in words and (Fit map) in colour on the garment. A design
 * with a pattern has its drape to go by instead: its strain map. A view
 * setting: nothing here is saved with the design.
 */
export default function FitPanel() {
  const garmentId = useEditorStore((state) => state.garmentId)
  const measurements = useEditorStore((state) => state.avatarMeasurements)
  const size = useFitViewStore((state) => state.size)
  const setSize = useFitViewStore((state) => state.setSize)
  const fitMap = useFitViewStore((state) => state.fitMap)
  const setFitMap = useFitViewStore((state) => state.setFitMap)
  const summary = useMemo(
    () => fitSummary({ fits: estimateFit({ garmentId, size, measurements }), size }),
    [garmentId, measurements, size],
  )
  const legend = useMemo(() => easeLegend(), [])
  const hasPattern = useEditorStore((state) => Boolean(state.document.pattern))

  if (hasPattern) {
    return (
      <div className="flex flex-col gap-2" data-testid="fit-panel">
        <p className={chromeKickerClass()}>Fit</p>
        <ToolSuspense>
          <StrainMapControls />
        </ToolSuspense>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2" data-testid="fit-panel">
      <p className={chromeKickerClass()}>Size &amp; fit</p>
      <RadioGroup className="flex flex-wrap gap-1.5" aria-label="Garment size">
        {FIT_SIZES.map((entry) => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={size === entry}
            onClick={() => setSize(entry)}
            className={cn('min-h-9 min-w-10 rounded-full border px-2.5', chromeTextClass(), {
              'border-flv-accent text-flv-accent': size === entry,
              'border-flv-line text-flv-muted hover:text-flv-accent': size !== entry,
            })}
          >
            {entry}
          </button>
        ))}
      </RadioGroup>
      <p className={chromeTextClass()} data-testid="fit-summary">
        {summary}
      </p>
      <button
        type="button"
        aria-pressed={fitMap}
        onClick={() => setFitMap(!fitMap)}
        className={cn('min-h-9 self-start rounded-full border px-3', chromeTextClass(), {
          'border-flv-accent text-flv-accent': fitMap,
          'border-flv-line text-flv-muted hover:text-flv-accent': !fitMap,
        })}
      >
        Fit map
      </button>
      {fitMap ? (
        <div className="flex flex-col gap-1" role="group" aria-label="Fit map key">
          <div className="h-2 rounded-full" style={{ background: `linear-gradient(to right, ${legend.join(', ')})` }} />
          <div className={cn('flex justify-between', chromeMutedClass())}>
            <span>Tight</span>
            <span>Loose</span>
          </div>
        </div>
      ) : null}
      <p className={chromeMutedClass()}>
        An estimate from a standard size chart and the garment&rsquo;s usual cut, not a measured pattern.
      </p>
    </div>
  )
}
