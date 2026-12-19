import { Suspense } from 'react'

import { retryableLazy } from '../../../lib/retryable-lazy'
import { panelTitleClass, railFrameClass } from '../../../lib/studio-chrome'
import { ToolIntro } from '../StudioGuide'

// Today's sketch entry, only in a build with `VITE_FLP_SKETCH` (the literal env read drops its chunk otherwise).
const SketchRailEntry = import.meta.env.VITE_FLP_SKETCH === 'true' ? retryableLazy(() => import('../../sketch/SketchRailEntry')) : null

/**
 * The Edit sketch entry's panel slot (advanced). For now it holds today's
 * sketch entry (`SketchRailEntry`): edit the drawing the garment is cut
 * from, and it drapes again. `create.tsx` puts the "Advanced" header above.
 *
 * Owned by the sketch editor session: replace this file's body; `create.tsx`
 * only mounts it.
 */
export default function SketchStepPanel() {
  return (
    <div className={railFrameClass()} data-step-slot="sketch">
      <h2 className={panelTitleClass()}>Edit sketch</h2>
      <ToolIntro tool="sketch" />
      {SketchRailEntry ? (
        <Suspense fallback={null}>
          <SketchRailEntry />
        </Suspense>
      ) : null}
    </div>
  )
}
