import { chromeMutedClass, panelTitleClass, railFrameClass } from '../../../lib/studio-chrome'
import { openRailEntry } from '../StudioRail'
import { ToolIntro } from '../StudioGuide'

/**
 * The Patterns entry's panel slot (plan K2). A placeholder until the
 * Patterns step is built: it sends the designer to today's pattern choice
 * on Colour & fabric. The entry stays out of the bar meanwhile
 * (`PATTERNS_STEP` in `studio-entries.ts`).
 *
 * Owned by the Patterns session: replace this file's body; `create.tsx`
 * only mounts it.
 */
export default function PatternsStepPanel() {
  return (
    <section className={railFrameClass()} aria-label="Patterns" data-step-slot="patterns">
      <h2 className={panelTitleClass()}>Patterns</h2>
      <ToolIntro tool="patterns" />
      <p className={chromeMutedClass()}>Patterns are chosen with the colour for now.</p>
      <button
        type="button"
        className="inline-flex min-h-11 items-center self-start font-body text-sm font-medium text-flv-ink underline underline-offset-4 hover:text-flv-accent"
        onClick={() => openRailEntry({ id: 'cloth' })}
      >
        Choose a pattern in Colour &amp; fabric
      </button>
    </section>
  )
}
