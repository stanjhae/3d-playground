import { PenLine, Scissors } from 'lucide-react'

import { cn } from '../../lib/cn'
import { requestGarmentAction } from '../../lib/garment-actions'
import { useEditorStore, usePatternAvailable } from '../../lib/editor-store'
import { DRAFT_SKETCH, loadSketch } from '../../lib/sketch/store'
import { buttonClass } from '../ui/Button'

// Draw a garment (beta) is off unless VITE_FLP_SKETCH=true, as in `StructureRail`.
const SKETCH = import.meta.env.VITE_FLP_SKETCH === 'true'

/**
 * Edit sketch and Pattern, two buttons under the garment on the Garment
 * step (client mockup, 15 Dec). They surface the entry points further down
 * the panel (`SketchRailEntry`, `PatternSwitch`): Edit sketch only for a
 * garment drawn as a sketch, Pattern only where the garment has pattern
 * pieces to edit. None applies: nothing shows.
 */
export function GarmentActions({ className }: { className?: string }) {
  const patternable = usePatternAvailable()
  const hasSketch = useEditorStore((state) => state.revision >= 0 && Boolean(loadSketch({ designId: state.cloud?.designId ?? DRAFT_SKETCH })))
  const sketch = SKETCH && patternable && hasSketch

  if (!sketch && !patternable) {
    return null
  }

  return (
    <div role="group" aria-label="Garment actions" className={cn('grid grid-cols-2 gap-2', className)} data-testid="garment-actions">
      {sketch ? (
        <button type="button" className={buttonClass({ variant: 'secondary', wide: true })} onClick={() => requestGarmentAction({ action: 'sketch' })}>
          <PenLine aria-hidden className="size-4" />
          Edit sketch
        </button>
      ) : null}
      {patternable ? (
        <button
          type="button"
          className={cn(buttonClass({ variant: 'secondary', wide: true }), { 'col-span-2': !sketch })}
          onClick={() => requestGarmentAction({ action: 'pattern' })}
        >
          <Scissors aria-hidden className="size-4" />
          Pattern
        </button>
      ) : null}
    </div>
  )
}
