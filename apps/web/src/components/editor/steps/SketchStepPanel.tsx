import { useId } from 'react'

import { retryableLazy } from '../../../lib/retryable-lazy'
import { SKETCH_STAGE } from '../../../lib/sketch/stage'
import { chromeMutedClass, panelTitleClass, railFrameClass } from '../../../lib/studio-chrome'
import { ToolSuspense } from '../../ui/ToolBoundary'
import { ToolIntro } from '../StudioGuide'

// Only in a build with `VITE_FLP_SKETCH` (the literal env read drops its chunk otherwise).
const SketchStep = import.meta.env.VITE_FLP_SKETCH === 'true' ? retryableLazy(() => import('../../sketch/SketchStep')) : null

/**
 * The Edit sketch step (advanced): the outline the garment is cut from,
 * edited here in the panel (`SketchStep`), and draped again by "Make it
 * 3D". `create.tsx` puts the "Advanced" header above.
 */
export default function SketchStepPanel() {
  const titleId = useId()

  return (
    <div className={railFrameClass()} data-step-slot="sketch">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={titleId} className={panelTitleClass()}>
          Edit sketch
        </h2>
        <p className="border border-flv-line px-2 py-0.5 font-body text-xs font-medium text-flv-ink">{SKETCH_STAGE}</p>
      </div>
      <ToolIntro tool="sketch" />
      {SketchStep ? (
        // The editor has its own side padding: edge to edge in the panel's frame.
        <div className="-mx-3">
          <ToolSuspense fallback={<p className={chromeMutedClass()}>Opening the sketch…</p>}>
            <SketchStep labelledBy={titleId} />
          </ToolSuspense>
        </div>
      ) : null}
    </div>
  )
}
