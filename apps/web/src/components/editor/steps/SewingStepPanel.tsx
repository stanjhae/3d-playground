import { toolPanel } from '../../ui/ToolBoundary'

// Pockets and buttons, only in a build with `VITE_FLP_TRIMS`, loaded once the entry is opened.
const TrimsPanel = import.meta.env.VITE_FLP_TRIMS === 'true' ? toolPanel(() => import('../../trims/TrimsPanel')) : null

/**
 * The Sewing pattern & pockets entry's panel slot (advanced; its tool is
 * `trims`). For now it holds today's Pockets & buttons panel; the pattern
 * pieces join it later (plan B3). `create.tsx` puts the "Advanced" header
 * above.
 *
 * Owned by the Garment step session: replace this file's body; `create.tsx`
 * only mounts it.
 */
export default function SewingStepPanel() {
  return (
    <div className="contents" data-step-slot="sewing">
      {TrimsPanel ? <TrimsPanel /> : null}
    </div>
  )
}
