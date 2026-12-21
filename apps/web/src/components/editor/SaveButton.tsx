import { Check, CloudOff, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import type { GuestSaveStatus } from '../../lib/guest-save'
import { useGuestSave } from '../../lib/guest-save'
import type { SaveStatus } from '../../lib/save-controller'
import { useCloudSaveStore } from './CloudSave'

/** How long a press keeps "Saving…" up at least, so it reads as done rather than flickering. */
export const SAVED_SHOWN_MS = 2500

/**
 * The save state as one word, the same on a phone and a desk (client review,
 * 21 Dec: "Saved" for everyone, saving, offline and failed told apart).
 */
export type SaveWord = 'Saved' | 'Saving…' | 'Offline' | 'Not saved'

export function saveButtonLabel({ pressed, status }: { pressed: 'idle' | 'waiting' | 'done'; status: SaveStatus | null }): SaveWord {
  if (status === 'offline') {
    return 'Offline'
  }

  if (status === 'failed' || status === 'paused' || status === 'conflict') {
    return 'Not saved'
  }

  if (pressed === 'waiting' || status === 'unsaved' || status === 'saving' || status === 'waiting-for-images') {
    return 'Saving…'
  }

  return 'Saved'
}

/** Its icon: saved, saving, offline or a problem. */
export function saveButtonMark({ pressed, status }: { pressed: 'idle' | 'waiting' | 'done'; status: SaveStatus | null }) {
  if (status === 'offline') {
    return 'offline'
  }

  if (status === 'failed' || status === 'paused' || status === 'conflict') {
    return 'problem'
  }

  if (pressed === 'waiting' || status === 'unsaved' || status === 'saving' || status === 'waiting-for-images') {
    return 'busy'
  }

  return 'saved'
}

/** A guest's draft in this browser, in the same words. */
export function guestSaveLabel({ status }: { status: GuestSaveStatus }): SaveWord {
  if (status === 'failed') {
    return 'Not saved'
  }

  return status === 'saving' ? 'Saving…' : 'Saved'
}

type Mark = ReturnType<typeof saveButtonMark>

function SaveMark({ mark }: { mark: Mark }) {
  if (mark === 'problem') {
    return <TriangleAlert aria-hidden className="size-4 shrink-0 text-flv-accent" />
  }

  if (mark === 'offline') {
    return <CloudOff aria-hidden className="size-4 shrink-0 text-flv-accent" />
  }

  if (mark === 'busy') {
    return <LoaderCircle aria-hidden className="size-4 shrink-0 text-flv-muted motion-safe:animate-spin" />
  }

  return <Check aria-hidden className="size-4 shrink-0 text-flv-muted" />
}

const CHIP_CLASS =
  'inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border font-body text-sm font-medium text-flv-ink'

/**
 * The save state, shown (client review, 21 Dec): a design in an account
 * says "Saved", and a press sends whatever is waiting now, as ⌘S does. It
 * keeps one width whatever it says, so the header never moves. The time of
 * the last save and who can see it are its tip, and said to a reader by the
 * save state's own status (`CloudSaveStatus`).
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
  const mark = saveButtonMark({ pressed, status })
  // Offline or failed: a press tries again now, ahead of the retry wait.
  // Not while rate limited (it would be refused again) or in a conflict (that waits on the creator below the header).
  const retry = status === 'offline' || status === 'failed'

  return (
    <button
      type="button"
      data-save-button
      data-save-mark={mark}
      data-tip={retry ? 'Not saved to your account yet. Press to retry now.' : mark === 'saved' ? 'Saved to your account. Press to save now.' : 'Press to save now'}
      aria-label={`${label}. ${retry ? 'Retry' : 'Save now'}`}
      disabled={pressed === 'waiting'}
      onClick={() => {
        if (retry) {
          void track({ name: 'save_retried' })
        }

        setPressed('waiting')
        void controller.settle().then(() => setPressed('done'))
      }}
      className={cn(
        CHIP_CLASS,
        // A phone's one header row (CI, 21 Dec: it wrapped and took 48 px from the stage): narrower, and under 380 px the mark alone.
        'w-[7.25rem] justify-center border-flv-field-line bg-white px-2.5 hover:border-flv-ink disabled:opacity-60 max-sm:w-24 max-sm:px-1.5 max-sm:text-[13px] max-[380px]:w-11! max-[380px]:px-0!',
        { 'border-flv-accent': mark === 'problem' || mark === 'offline' },
        className,
      )}
    >
      <SaveMark mark={mark} />
      <span className="truncate max-[380px]:sr-only">{label}</span>
    </button>
  )
}

/**
 * A guest's design is kept in this browser and saved there after every
 * change; the studio says so as it does for an account: "Saved", on this
 * device. A failed write (storage full or refused) says "Not saved".
 */
export function GuestSaveStatus({ className }: { className?: string }) {
  const status = useGuestSave((store) => store.status)
  const label = guestSaveLabel({ status })
  const mark: Mark = status === 'failed' ? 'problem' : status === 'saving' ? 'busy' : 'saved'

  return (
    <p
      role="status"
      data-testid="guest-save-status"
      data-save-mark={mark}
      data-tip={
        status === 'failed'
          ? 'This browser would not keep your design. Sign up to save it to an account.'
          : 'Saved in this browser. Sign up to keep it in an account.'
      }
      className={cn(CHIP_CLASS, 'min-w-0 gap-1.5 border-transparent px-1 leading-tight', className)}
    >
      <SaveMark mark={mark} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{label}</span>
        <span className="truncate text-[11px] font-normal text-flv-muted">on this device</span>
      </span>
    </p>
  )
}
