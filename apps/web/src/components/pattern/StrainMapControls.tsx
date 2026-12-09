import { useMemo } from 'react'

import { cn } from '../../lib/cn'
import { useFitViewStore } from '../../lib/fit-view-store'
import { type StrainScale, strainLegend, strainLegendEnds } from '../../lib/pattern/strain-legend'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'

const SCALES: readonly { id: StrainScale; label: string; hint: string }[] = [
  { id: 'global', label: 'Global', hint: 'One scale for the whole garment' },
  { id: 'fabric', label: 'Fabric', hint: "Each piece against its own fabric's stretch limit" },
]

/**
 * The strain map's switch, scale and key, for a design with a pattern: in
 * the pattern editor and in place of the fit estimate. It shares the fit
 * map's switch, so turning it on in one place shows it in the other.
 */
export function StrainMapControls() {
  const on = useFitViewStore((state) => state.fitMap)
  const setOn = useFitViewStore((state) => state.setFitMap)
  const scale = useFitViewStore((state) => state.strainScale)
  const setScale = useFitViewStore((state) => state.setStrainScale)
  const legend = useMemo(() => strainLegend(), [])
  const [low, high] = strainLegendEnds({ scale })

  return (
    <div className="flex flex-col gap-2" data-testid="strain-map-controls" data-on={on} data-scale={scale}>
      <button
        type="button"
        aria-pressed={on}
        onClick={() => setOn(!on)}
        className={cn('min-h-9 self-start rounded-full border px-3', chromeTextClass(), {
          'border-flv-accent text-flv-accent': on,
          'border-flv-line text-flv-muted hover:text-flv-accent': !on,
        })}
      >
        Strain map
      </button>
      {on ? (
        <>
          <RadioGroup className="flex flex-wrap gap-1.5" aria-label="Strain scale">
            {SCALES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={scale === entry.id}
                title={entry.hint}
                onClick={() => setScale(entry.id)}
                className={cn('min-h-9 rounded-full border px-3', chromeTextClass(), {
                  'border-flv-accent text-flv-accent': scale === entry.id,
                  'border-flv-line text-flv-muted hover:text-flv-accent': scale !== entry.id,
                })}
              >
                {entry.label}
              </button>
            ))}
          </RadioGroup>
          <div className="flex flex-col gap-1" role="group" aria-label="Strain map key">
            <div className="h-2 rounded-full" data-testid="strain-legend" style={{ background: `linear-gradient(to right, ${legend.join(', ')})` }} />
            <div className={cn('flex justify-between', chromeMutedClass())}>
              <span>{low}</span>
              <span>{high}</span>
            </div>
          </div>
        </>
      ) : null}
      <p className={chromeMutedClass()}>
        Measured from the drape: how far each part of the cloth is stretched against its flat pattern piece.
      </p>
    </div>
  )
}
