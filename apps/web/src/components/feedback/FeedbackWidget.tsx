import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

import { routeOfPath } from '../../lib/analytics'
import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { authConfigured, getSupabaseClient } from '../../lib/auth/supabase-client'
import { loadedEditorStore } from '../../lib/editor-store-handle'
import { FEEDBACK_COPY, MESSAGE_MAX, type SendResult, feedbackRow, sendFeedback } from './app-feedback'
import { type FeedbackEntry, feedbackAvailable, onFeedbackOpen } from './feedback-entry'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

// Button.tsx's primary and secondary looks, copied: importing it (and its
// icon) into the entry would pull lucide into a shared chunk every route
// loads, about 3 KiB of gzip across the build.
const PRIMARY = 'flv-cta inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 font-body text-sm font-medium disabled:opacity-50'
const SECONDARY =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-flv-line bg-white px-5 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-50'

type Status = { state: 'editing' } | { state: 'sending' } | { state: 'sent'; contact: boolean } | { state: 'error'; result: Exclude<SendResult, 'sent'> }

/**
 * The Feedback button on every page (MVP validation, collaborator 5 Dec):
 * a small tab on the right edge that opens a short form, "How's it going?"
 * (1 to 5) and "What would make it better?". Mounted once beside the
 * router (main.tsx), so it is there on the landing, the studio and every
 * other page. It reads the page from the address bar at send time.
 *
 * From md up, halfway down the right edge is the one place clear of the
 * studio's controls: the rail and its Hide button (bottom left), Publish
 * (top right), and the view buttons under the 3D garment (bottom right).
 * On other pages it covers at most the last few pixels of a card's edge.
 *
 * Below md there is no such place: on a 375 px phone the tab sat over the
 * garment on the share page, the studio's stage and the Vote cards. There
 * the tab is hidden and Feedback is a row in the menu already on screen,
 * the header's menu (SiteMenu) or the studio's More, which ask for the
 * dialog through feedback-entry.ts.
 */
export function FeedbackWidget() {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  // A menu's own button when a menu opened it: the menu row is gone by the time the dialog closes.
  const returnFocus = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)
  const available = feedbackAvailable() && authConfigured()

  // Back to whatever opened it once the dialog has closed, as a dialog
  // should. Not in onClose: until the modal has closed, the page behind it
  // is inert and can't take focus.
  useEffect(() => {
    if (wasOpen.current && !open) {
      const back = returnFocus.current?.isConnected ? returnFocus.current : opener.current
      back?.focus()
      returnFocus.current = null
    }

    wasOpen.current = open
  }, [open])

  // The phone's menus open it from wherever they are (feedback-entry.ts).
  useEffect(() => {
    if (!available) {
      return
    }

    return onFeedbackOpen({
      onOpen: ({ returnFocus: element }) => {
        returnFocus.current = element
        showFeedback({ setOpen, entry: 'menu' })
      },
    })
  }, [available])

  if (!available || !SUPABASE_URL || !PUBLISHABLE_KEY) {
    return null
  }

  return (
    <>
      <button
        ref={opener}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-feedback-button
        // A narrow tab on the right edge, read bottom to top. From md only:
        // below it, Feedback is in the page's menu instead.
        className={[
          'fixed top-1/2 right-0 z-40 hidden min-h-24 w-9 -translate-y-1/2 rotate-180 items-center justify-center rounded-r-xl border border-l-0 border-flv-line bg-white/95 py-3 font-body text-xs font-medium text-flv-muted shadow-sm backdrop-blur-sm [writing-mode:vertical-rl] md:flex',
          'hover:text-flv-ink focus-visible:text-flv-ink print:hidden',
        ].join(' ')}
        onClick={() => {
          returnFocus.current = null
          showFeedback({ setOpen, entry: 'tab' })
        }}
      >
        {FEEDBACK_COPY.button}
      </button>
      {open ? (
        <FeedbackDialog
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

const currentRoute = () => routeOfPath({ pathname: window.location.pathname })

/** Opens the dialog and counts it, with where it was opened from (the tab or a phone's menu). */
function showFeedback({ setOpen, entry }: { setOpen: (open: boolean) => void; entry: FeedbackEntry }) {
  setOpen(true)
  void track({ name: 'feedback_opened', properties: { route: currentRoute(), entry } })
}

function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeAfterSent = useRef<HTMLButtonElement>(null)
  const ids = useId()
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const [rating, setRating] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [contactOk, setContactOk] = useState(false)
  const [status, setStatus] = useState<Status>({ state: 'editing' })
  const [missingRating, setMissingRating] = useState(false)

  useEffect(() => {
    const node = dialog.current

    if (node && !node.open) {
      // Modal: focus moves in, the page behind is inert, Escape closes.
      node.showModal()
    }

    return () => node?.close()
  }, [])

  useEffect(() => {
    if (status.state === 'sent') {
      closeAfterSent.current?.focus()
    }
  }, [status.state])

  async function submit(event: FormEvent) {
    event.preventDefault()

    if (rating === null) {
      setMissingRating(true)
      document.getElementById(`${ids}-rating-1`)?.focus()
      return
    }

    setStatus({ state: 'sending' })
    // The freshest token: getSession refreshes one that has run out.
    const session = signedIn ? (await getSupabaseClient()?.auth.getSession())?.data.session ?? null : null
    const row = feedbackRow({
      rating,
      message,
      contactOk,
      pathname: window.location.pathname,
      // Through the handle: the widget is on every page, the store only on pages that edit.
      garmentId: loadedEditorStore()?.getState().garmentId ?? null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      accountId: session?.user.id ?? null,
    })
    const result = await sendFeedback({
      row,
      supabaseUrl: SUPABASE_URL as string,
      publishableKey: PUBLISHABLE_KEY as string,
      accessToken: session?.access_token ?? null,
    })

    if (result === 'sent') {
      setStatus({ state: 'sent', contact: row.contact_ok })
      void track({
        name: 'feedback_sent',
        properties: { rating: row.rating, route: row.route, garment: row.garment, kind: row.message ? 'words' : 'rating_only' },
      })
    } else {
      setStatus({ state: 'error', result })
    }
  }

  const busy = status.state === 'sending'

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${ids}-title`}
      data-feedback-dialog
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-flv-line bg-white p-5 text-flv-ink shadow-[var(--shadow-flv)] backdrop:bg-black/40 sm:p-6"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      {status.state === 'sent' ? (
        <div className="space-y-4" role="status">
          <h2 id={`${ids}-title`} className="font-display text-2xl">
            {status.contact ? FEEDBACK_COPY.thanksContact : FEEDBACK_COPY.thanks}
          </h2>
          <div className="flex justify-end">
            <button ref={closeAfterSent} type="button" className={SECONDARY} onClick={onClose}>
              {FEEDBACK_COPY.close}
            </button>
          </div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <h2 id={`${ids}-title`} className="font-display text-2xl">
            {FEEDBACK_COPY.title}
          </h2>
          <fieldset aria-describedby={missingRating ? `${ids}-rating-error` : undefined}>
            <legend className="sr-only">{FEEDBACK_COPY.ratingLegend}</legend>
            <div className="grid grid-cols-5 gap-1.5">
              {FEEDBACK_COPY.ratings.map((label, index) => {
                const value = index + 1
                const id = `${ids}-rating-${value}`
                return (
                  <div key={value}>
                    <input
                      id={id}
                      type="radio"
                      name={`${ids}-rating`}
                      value={value}
                      checked={rating === value}
                      className="peer sr-only"
                      onChange={() => {
                        setRating(value)
                        setMissingRating(false)
                      }}
                    />
                    <label
                      htmlFor={id}
                      className={[
                        'flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border border-flv-line bg-white px-1 py-1.5 text-center font-body',
                        'peer-checked:border-flv-ink peer-checked:bg-flv-ink peer-checked:text-white hover:border-flv-ink',
                        'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-flv-ink',
                      ].join(' ')}
                    >
                      <span className="text-base leading-none font-medium">{value}</span>
                      <span className="text-[10px] leading-tight">{label}</span>
                    </label>
                  </div>
                )
              })}
            </div>
            {missingRating ? (
              <p id={`${ids}-rating-error`} role="alert" className="mt-2 font-body text-sm text-flv-accent">
                {FEEDBACK_COPY.pickRating}
              </p>
            ) : null}
          </fieldset>
          <div className="space-y-1">
            <label htmlFor={`${ids}-message`} className="flex items-baseline justify-between gap-2 font-body text-sm">
              <span>{FEEDBACK_COPY.messageLabel}</span>
              <span className="text-xs text-flv-muted">{FEEDBACK_COPY.messageHint}</span>
            </label>
            <textarea
              id={`${ids}-message`}
              rows={4}
              maxLength={MESSAGE_MAX}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className="w-full resize-y rounded-xl border border-flv-line bg-white px-3 py-2 font-body text-sm text-flv-ink focus:border-flv-ink focus:outline-none"
            />
          </div>
          {signedIn ? (
            <label className="flex min-h-11 items-center gap-2 font-body text-sm">
              <input type="checkbox" className="size-4 accent-flv-ink" checked={contactOk} onChange={(event) => setContactOk(event.target.checked)} />
              {FEEDBACK_COPY.contactLabel}
            </label>
          ) : null}
          <p className="font-body text-xs text-flv-muted">{FEEDBACK_COPY.captured}</p>
          {status.state === 'error' ? (
            <p role="alert" className="font-body text-sm text-flv-accent">
              {status.result === 'limited' ? FEEDBACK_COPY.limited : FEEDBACK_COPY.failed}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className={SECONDARY} onClick={onClose} disabled={busy}>
              {FEEDBACK_COPY.cancel}
            </button>
            <button type="submit" className={PRIMARY} disabled={busy}>
              {busy ? FEEDBACK_COPY.sending : FEEDBACK_COPY.send}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
