import { useNavigate } from '@tanstack/react-router'
import { LogOut, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { create } from 'zustand'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import { saveDraft } from '../../lib/design-draft'
import { adoptDesignStart, draftHasWork } from '../../lib/design-start'
import { useEditorStore } from '../../lib/editor-store'
import {
  busyForPrompt,
  dismissKeepPrompt,
  isTypingTarget,
  keepPromptDismissed,
  keepPromptDue,
  noteExitAfterSignUp,
  saveExitPlan,
} from '../../lib/guest-save'
import { currentGuestDraft } from '../../lib/guest-draft'
import { buttonClass } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { useCloudSaveStore } from './CloudSave'

/**
 * Sign-up is asked for at the moment it is worth something (owner's
 * decision, client review 21 Dec), never on entering the studio: at Save &
 * exit, at Publish, and after a guest's first few changes. Signing up takes
 * the guest's draft into the new account (`adoptGuestSketch` on the way back
 * to /create), so nothing designed so far is lost.
 */
export type SignUpReason = 'exit' | 'publish' | 'keep'

export const useSignUpDialog = create<{ reason: SignUpReason | null }>(() => ({ reason: null }))

export function openSignUp({ reason }: { reason: SignUpReason }) {
  useSignUpDialog.setState({ reason })
}

const COPY: Record<SignUpReason, { title: string; lead: string; stay: string }> = {
  exit: {
    title: 'Save your design to an account',
    lead: 'It is saved on this device only. Sign up with your email and it moves into your new account, in My Studio.',
    stay: 'Leave without signing up',
  },
  publish: {
    title: 'Sign up to publish',
    lead: 'Publishing needs an account, so people can vote for your design and you can find it again. Your design moves into the new account.',
    stay: 'Not now',
  },
  keep: {
    title: 'Keep this design',
    lead: 'It is saved on this device only. Sign up with your email and it moves into your new account, in My Studio.',
    stay: 'Not now',
  },
}

/** Where the studio picks up after signing up: My Studio after Save & exit, else the step the guest was on. */
export function signUpReturnPath({ reason, step }: { reason: SignUpReason; step: string }) {
  if (reason === 'exit') {
    return '/create'
  }

  return `/create?step=${reason === 'publish' ? 'share' : encodeURIComponent(step)}`
}

function useStartSignUp() {
  const navigate = useNavigate()

  return async ({ reason }: { reason: SignUpReason }) => {
    // The draft as it is this moment, so the account gets every change.
    await saveDraft(currentGuestDraft())

    if (reason === 'exit') {
      noteExitAfterSignUp()
    }

    void track({ name: 'sign_in_prompted', properties: { source: reason === 'exit' ? 'save-exit' : reason === 'keep' ? 'keep-prompt' : 'publish' } })
    useSignUpDialog.setState({ reason: null })
    await navigate({ to: '/sign-in', search: { returnTo: signUpReturnPath({ reason, step: useEditorStore.getState().createStep }) } })
  }
}

/** The one sign-up dialog, for Save & exit and Publish (the keep prompt is not modal). */
export function SignUpDialog() {
  const reason = useSignUpDialog((state) => state.reason)
  const navigate = useNavigate()
  const startSignUp = useStartSignUp()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const leadId = useId()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const node = dialog.current

    if (!node) {
      return
    }

    if (reason && !node.open) {
      node.showModal()
    } else if (!reason && node.open) {
      node.close()
    }
  }, [reason])

  const copy = reason ? COPY[reason] : null
  const close = () => useSignUpDialog.setState({ reason: null })

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={leadId}
      data-testid="sign-up-dialog"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-flv-line bg-flv-paper p-6 text-flv-ink shadow-[var(--shadow-flv)] backdrop:bg-black/50"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      {copy && reason ? (
        <>
          <h2 id={titleId} className="font-display text-2xl">
            {copy.title}
          </h2>
          <p id={leadId} className="mt-2 font-body text-sm text-flv-ink">
            {copy.lead}
          </p>
          <p className="mt-2 font-body text-xs text-flv-muted">
            No password: we email you a code. Already have an account? The same button signs you in, and the design comes with you.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              className={buttonClass({ wide: true })}
              disabled={busy}
              autoFocus
              onClick={() => {
                setBusy(true)
                void startSignUp({ reason }).finally(() => setBusy(false))
              }}
            >
              Sign up with email
            </button>
            <button
              type="button"
              className={buttonClass({ variant: 'secondary', wide: true })}
              disabled={busy}
              onClick={() => {
                close()

                if (reason === 'exit') {
                  // The draft stays in this browser: the studio opens it again next time.
                  void saveDraft(currentGuestDraft()).then(() => navigate({ to: '/', search: {} }))
                }
              }}
            >
              {copy.stay}
            </button>
          </div>
          {reason === 'exit' ? (
            <p className="mt-3 font-body text-xs text-flv-muted">Your design stays on this device either way.</p>
          ) : null}
        </>
      ) : null}
    </dialog>
  )
}

/**
 * Save & exit, beside Publish at every step (client review, 21 Dec).
 * Signed in: what is waiting is saved, then My Studio. A guest with work is
 * asked to sign up, which carries the design into the new account, then
 * My Studio. A fresh draft with no change just leaves. On a phone it is
 * the exit mark alone, the size the back arrow was (its whole name for a
 * reader and as its tip), so the one header row keeps the design's name,
 * the save state, Undo, Redo and Publish: with the word the row wrapped
 * and took 48 px from the stage (CI, 21 Dec).
 */
export function SaveAndExitButton({ className }: { className?: string }) {
  const navigate = useNavigate()
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const cloud = useEditorStore((state) => state.cloud !== null)
  const [busy, setBusy] = useState(false)
  const [unsaved, setUnsaved] = useState(false)

  const leave = () => navigate(signedIn ? { to: '/studio', search: {} } : { to: '/', search: {} })

  async function run() {
    const plan = saveExitPlan({ signedIn, cloud, hasWork: cloud || draftHasWork() })
    void track({ name: 'save_exit_pressed', properties: { plan } })

    if (plan === 'leave') {
      await leave()
      return
    }

    if (plan === 'sign-up') {
      openSignUp({ reason: 'exit' })
      return
    }

    setBusy(true)

    try {
      if (plan === 'create-then-leave') {
        const made = await adoptDesignStart()

        // Its message is under the header already (`DesignStart`).
        if (!made.ok) {
          return
        }

        await leave()
        return
      }

      const controller = useCloudSaveStore.getState().controller
      await controller?.settle()

      if (useCloudSaveStore.getState().state?.status === 'saved' || !controller) {
        await leave()
        return
      }

      setUnsaved(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Save & exit"
        data-tip="Save & exit"
        data-save-exit
        disabled={busy}
        onClick={() => void run()}
        className={cn(
          'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-flv-field-line bg-flv-paper px-3 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-60 max-sm:size-11 max-sm:px-0',
          className,
        )}
      >
        <LogOut aria-hidden className="size-4 sm:hidden" />
        <span className="max-sm:hidden">{busy ? 'Saving…' : 'Save & exit'}</span>
      </button>
      <ConfirmDialog
        open={unsaved}
        title="Your latest changes aren’t saved yet"
        confirmLabel="Leave anyway"
        cancelLabel="Stay"
        onCancel={() => setUnsaved(false)}
        onConfirm={() => {
          setUnsaved(false)
          void leave()
        }}
      >
        The save state in the header says why. Stay and the studio keeps trying; leave now and the changes since the last save are kept on this
        device only.
      </ConfirmDialog>
    </>
  )
}

/**
 * "Keep this design: sign up" (client review, 21 Dec): after a guest's
 * first few real changes, a small card over the top of the stage. It is not
 * a dialog and takes no focus, it waits while a stroke, a drag, a held press
 * or typing is under way, and once closed it stays closed for the visit.
 */
export function KeepDesignPrompt() {
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const revision = useEditorStore((state) => state.revision)
  const drawing = useEditorStore((state) => Boolean(state.activeStroke))
  const dragging = useEditorStore((state) => state.activeLayerEdit !== null)
  const startSignUp = useStartSignUp()
  const first = useRef<number | null>(null)
  const [changes, setChanges] = useState(0)
  const [dismissed, setDismissed] = useState(() => keepPromptDismissed())
  const [shown, setShown] = useState(false)
  const [pointerDown, setPointerDown] = useState(false)
  const [typing, setTyping] = useState(false)

  // Real changes since the studio opened: each new revision of the design.
  useEffect(() => {
    if (first.current === null) {
      first.current = revision
      return
    }

    setChanges((count) => count + 1)
  }, [revision])

  useEffect(() => {
    const down = () => setPointerDown(true)
    const up = () => setPointerDown(false)
    const focus = () => setTyping(isTypingTarget(document.activeElement))
    // After focus has moved on, so it reads where it went.
    const blur = () => window.setTimeout(focus, 0)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', blur)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', blur)
    }
  }, [])

  const due = keepPromptDue({ signedIn, changes, hasWork: draftHasWork(), dismissed })
  const busy = busyForPrompt({ drawing, dragging, pointerDown, typing })

  useEffect(() => {
    if (due && !busy && !shown) {
      setShown(true)
      void track({ name: 'sign_in_prompted', properties: { source: 'keep-prompt-shown' } })
    }
  }, [busy, due, shown])

  if (!shown || dismissed || signedIn) {
    return null
  }

  return (
    <section
      aria-label="Keep this design"
      data-testid="keep-design-prompt"
      data-stage-overlay
      className="pointer-events-auto absolute top-[calc(var(--studio-chrome-bottom,3.5rem)_+_0.5rem)] left-1/2 z-30 flex w-[min(22rem,calc(100%-1rem))] -translate-x-1/2 items-center gap-2 rounded-2xl border border-flv-line bg-flv-paper/95 py-1.5 pr-1 pl-3 shadow-[0_8px_24px_rgb(0_0_0/0.16)] backdrop-blur lg:left-[calc(50%_+_(var(--studio-left,26rem)_-_var(--studio-right,0px))_/_2)]"
    >
      <p role="status" className="min-w-0 flex-1 font-body text-xs leading-snug text-flv-ink">
        <span className="font-semibold">Keep this design: sign up.</span>{' '}
        <span className="text-flv-muted">It is saved on this device only.</span>
      </p>
      <button type="button" className={cn(buttonClass(), 'shrink-0 px-4!')} onClick={() => void startSignUp({ reason: 'keep' })}>
        Sign up
      </button>
      <button
        type="button"
        aria-label="Not now"
        data-tip="Not now"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-flv-muted hover:bg-flv-soft hover:text-flv-ink"
        onClick={() => {
          dismissKeepPrompt()
          setDismissed(true)
        }}
      >
        <X aria-hidden className="size-4" />
      </button>
    </section>
  )
}
