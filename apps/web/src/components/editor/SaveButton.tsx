import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'

import { cn } from '../../lib/cn'
import { useCloudSaveStore } from './CloudSave'

/** How long "Saved ✓" stays on the button after a press. */
export const SAVED_SHOWN_MS = 2500

/** What the Save button says: Save, Saving… while a press waits, then Saved ✓. */
export function saveButtonLabel({ pressed, status }: { pressed: 'idle' | 'waiting' | 'done'; status: string | null }) {
  if (pressed === 'waiting') {
    return 'Saving…'
  }

  if (pressed === 'done' && status === 'saved') {
    return 'Saved'
  }

  return 'Save'
}

/**
 * A visible Save beside the save state (client photo 1 and mockups, 11 Dec).
 * The studio saves by itself; this sends whatever is waiting now, as ⌘S
 * does, then says "Saved ✓" for a moment. Only for a design saved to the
 * account: a guest's sketch is kept in the browser and has no Save to run.
 */
export function SaveButton({ className }: { className?: string }) {
  const controller = useCloudSaveStore((store) => store.controller)
  const status = useCloudSaveStore((store) => store.state?.status ?? null)
  const [pressed, setPressed] = useState<'idle' | 'waiting' | 'done'>('idle')

  useEffect(() => {
    if (pressed !== 'done') {
      return
    }

    const timer = window.setTimeout(() => setPressed('idle'), SAVED_SHOWN_MS)
    return () => window.clearTimeout(timer)
  }, [pressed])

  if (!controller) {
    return null
  }

  const label = saveButtonLabel({ pressed, status })

  return (
    <button
      type="button"
      data-save-button
      disabled={pressed === 'waiting'}
      onClick={() => {
        setPressed('waiting')
        void controller.settle().then(() => setPressed('done'))
      }}
      className={cn(
        'inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-flv-field-line bg-white px-3 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-60',
        className,
      )}
    >
      {label}
      {label === 'Saved' ? <Check aria-hidden className="size-4 text-flv-ink" /> : null}
      {/* Said when it changes, as the status beside it is. */}
      <span className="sr-only" role="status">
        {label === 'Saved' ? 'Saved' : ''}
      </span>
    </button>
  )
}
