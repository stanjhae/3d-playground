import { useEffect, useId } from 'react'

import { useEditorStore } from '../../../lib/editor-store'
import { useFitViewStore } from '../../../lib/fit-view-store'
import { chromeKickerClass } from '../../../lib/studio-chrome'
import { EditPatternPieces } from '../../pattern/EditPatternPieces'
import { toolPanel } from '../../ui/ToolBoundary'

// Pockets and buttons, only in a build with `VITE_FLP_TRIMS`, loaded once the entry is opened.
const TrimsPanel = import.meta.env.VITE_FLP_TRIMS === 'true' ? toolPanel(() => import('../../trims/TrimsPanel')) : null
// The same on a design in Pattern mode, whose pockets are cloth sewn into its pattern.
const PatternTrimsPanel = import.meta.env.VITE_FLP_TRIMS === 'true' ? toolPanel(() => import('../../pattern/PatternTrimsPanel')) : null

/**
 * Sewing pattern & pockets (advanced; its tool is `trims`): real pockets
 * and buttons first, usable on every design, then the garment's pattern
 * pieces, closed until asked for. `create.tsx` puts the "Advanced" header
 * above.
 *
 * Owned by the Garment step session; `create.tsx` only mounts it.
 */
export default function SewingStepPanel() {
  const patterned = useEditorStore((state) => Boolean(state.document.pattern))
  const real3dId = useId()

  // The fit colours share one switch with Publish's Fit map: this step opens on plain cloth.
  useEffect(() => useFitViewStore.getState().setFitMap(false), [])

  return (
    <div className="flex flex-col gap-3" data-step-slot="sewing">
      <section aria-labelledby={real3dId} data-trim-group="real-3d" className="flex flex-col gap-2">
        <h2 id={real3dId} className={chromeKickerClass()}>
          Real 3D
        </h2>
        {patterned ? PatternTrimsPanel ? <PatternTrimsPanel /> : null : TrimsPanel ? <TrimsPanel /> : null}
      </section>
      {/*
        MOUNT POINT: "Printed 2D" (pockets and buttons as flat artwork).
        Empty on purpose; the session that builds the group renders it inside
        this element, which stays between Real 3D and the pattern pieces.
      */}
      <div data-trim-group="printed-2d" className="contents" />
      <EditPatternPieces />
    </div>
  )
}
