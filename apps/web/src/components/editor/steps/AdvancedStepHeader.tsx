import { ADVANCED_NOTE } from '../../../lib/studio-entries'

/**
 * The head of an advanced entry's panel (`docs/decisions.md`): a written
 * "Advanced" tag in the soft orange and one line saying the step can be
 * skipped. `create.tsx` puts it above the panel's slot, so a slot file
 * that is replaced keeps it.
 */
export function AdvancedStepHeader({ id }: { id: string }) {
  return (
    <div data-advanced-header={id} className="flex flex-col items-start gap-1">
      <span className="rounded-full border border-flv-flare/60 bg-flv-flare/10 px-2 py-0.5 font-body text-[11px] font-semibold tracking-[0.08em] text-flv-flare-ink uppercase">
        Advanced
      </span>
      <p className="font-body text-sm text-flv-muted">{ADVANCED_NOTE}</p>
    </div>
  )
}
