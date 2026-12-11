import { type FormEvent, useId, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { authConfigured, getSupabaseClient } from '../../lib/auth/supabase-client'
import { chromeKickerClass, chromeMutedClass } from '../../lib/studio-chrome'
import { FEEDBACK_COPY, FEEDBACK_TOPICS, type FeedbackTopic, MESSAGE_MAX, type SendResult, feedbackRow, sendFeedback } from './app-feedback'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

type Status = { state: 'editing' } | { state: 'sending' } | { state: 'sent' } | { state: 'error'; result: Exclude<SendResult, 'sent'> }

/**
 * A feature's own question, asked beside it (client feedback, 11 Dec):
 * words only, sent to `app_feedback` with the topic, so the admin's
 * Validation view reads each feature's answers apart from the Feedback
 * tab's. The question is the topic's (`FEEDBACK_TOPICS`), kept in one place.
 */
export function TopicFeedback({ topic }: { topic: FeedbackTopic }) {
  const id = useId()
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState<Status>({ state: 'editing' })
  const [empty, setEmpty] = useState(false)

  if (!authConfigured() || !SUPABASE_URL || !PUBLISHABLE_KEY) {
    return null
  }

  const { question } = FEEDBACK_TOPICS[topic]

  async function submit(event: FormEvent) {
    event.preventDefault()

    if (!message.trim()) {
      setEmpty(true)
      document.getElementById(`${id}-message`)?.focus()
      return
    }

    setStatus({ state: 'sending' })
    const session = signedIn ? ((await getSupabaseClient()?.auth.getSession())?.data.session ?? null) : null
    const row = feedbackRow({
      rating: null,
      topic,
      message,
      contactOk: false,
      pathname: window.location.pathname,
      garmentId: null,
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
      setStatus({ state: 'sent' })
      setMessage('')
      void track({ name: 'feedback_sent', properties: { route: row.route, kind: 'topic' } })
    } else {
      setStatus({ state: 'error', result })
    }
  }

  const busy = status.state === 'sending'

  return (
    <form className="flex flex-col gap-2 border-t border-flv-line pt-3" aria-labelledby={`${id}-question`} onSubmit={(event) => void submit(event)} data-testid="topic-feedback">
      <p className={chromeKickerClass()}>Tell us</p>
      <label id={`${id}-question`} htmlFor={`${id}-message`} className="font-body text-sm font-medium text-flv-ink">
        {question}
      </label>
      {status.state === 'sent' ? (
        <p role="status" className={chromeMutedClass()}>
          {FEEDBACK_COPY.thanks}
        </p>
      ) : (
        <>
          <textarea
            id={`${id}-message`}
            value={message}
            maxLength={MESSAGE_MAX}
            rows={3}
            aria-invalid={empty || undefined}
            aria-describedby={empty ? `${id}-empty` : undefined}
            onChange={(event) => {
              setMessage(event.target.value)
              setEmpty(false)
            }}
            className="min-h-20 w-full resize-y border border-flv-line bg-white p-2 font-body text-base text-flv-ink focus:border-flv-ink focus:outline-none"
          />
          {empty ? (
            <p id={`${id}-empty`} className="font-body text-sm text-flv-accent">
              Write a few words first.
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <p className={chromeMutedClass()}>{signedIn ? 'Sent with your account, nothing else.' : 'Sent anonymously.'}</p>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 shrink-0 items-center justify-center border border-flv-line bg-white px-4 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-40"
            >
              {busy ? FEEDBACK_COPY.sending : FEEDBACK_COPY.send}
            </button>
          </div>
          {status.state === 'error' ? (
            <p role="alert" className="font-body text-sm text-flv-accent">
              {status.result === 'limited' ? FEEDBACK_COPY.limited : FEEDBACK_COPY.failed}
            </p>
          ) : null}
        </>
      )}
    </form>
  )
}
