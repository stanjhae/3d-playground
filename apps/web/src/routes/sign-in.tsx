import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useReducer, useRef, useState } from 'react'

import {
  CODE_FLOW_MESSAGES,
  CODE_ENTRY_MAX,
  CODE_LENGTH,
  SESSION_ENDED_MESSAGE,
  codeFlowErrorFromAuth,
  codeFlowReducer,
  codeFieldValue,
  forgetCodeStep,
  isValidEmail,
  normalizeCode,
  normalizeEmail,
  rememberCodeStep,
  resendSecondsLeft,
  restoreCodeFlow,
  sendErrorFromAuth,
} from '../lib/auth/code-flow'
import { safeReturnPath } from '../lib/auth/return-path'
import { useSessionStore } from '../lib/auth/session-store'
import { getSupabaseClient } from '../lib/auth/supabase-client'
import { buttonClass } from '../components/ui/Button'
import { cn } from '../lib/cn'
import { trackAssumption } from '../lib/assumption-events'

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>) => ({
    returnTo: safeReturnPath({ value: search.returnTo }),
  }),
  component: SignIn,
})

// Focus is the site's one ring, in ink for a field (`flv-field`, styles.css).
// A red border inside a red ring read as an error (visual audit, 6 Dec); a
// red border now means only that, an error.
const fieldClass =
  'flv-field min-h-11 w-full rounded-xl border border-flv-line bg-white px-3 font-body text-base text-flv-ink hover:border-flv-muted/60'
const errorFieldClass = 'border-flv-accent'
const primaryButton = buttonClass({ wide: true })
const quietButton = buttonClass({ variant: 'quiet' })

/** Null where the browser refuses storage, as some private modes do. */
function tabStorage() {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function SignIn() {
  const router = useRouter()
  const { returnTo } = Route.useSearch()
  const status = useSessionStore((state) => state.status)
  const sessionExpired = useSessionStore((state) => state.sessionExpired)
  const [state, dispatch] = useReducer(codeFlowReducer, null, () =>
    restoreCodeFlow({ storage: tabStorage(), now: Date.now() }),
  )
  const [emailDraft, setEmailDraft] = useState('')
  const [codeDraft, setCodeDraft] = useState('')
  const [sendingLong, setSendingLong] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const emailRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const client = getSupabaseClient()
  const secondsLeft = resendSecondsLeft({ state, now })

  useEffect(() => {
    if (status === 'signed-in') {
      router.history.replace(returnTo)
    }
  }, [status, returnTo, router])

  useEffect(() => {
    if (state.resendAt === null || state.resendAt <= Date.now()) {
      return
    }

    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [state.resendAt])

  useEffect(() => {
    const target = state.step === 'code' ? codeRef.current : emailRef.current
    target?.focus()
  }, [state.step, state.error])

  // The code step waits for the email service. After a few seconds, say so
  // instead of leaving a frozen "Sending…".
  useEffect(() => {
    if (!state.busy || state.step !== 'email') {
      setSendingLong(false)
      return
    }

    const timer = window.setTimeout(() => setSendingLong(true), 3000)
    return () => window.clearTimeout(timer)
  }, [state.busy, state.step])

  async function requestCode({ email }: { email: string }) {
    if (!client) {
      return
    }

    dispatch({ type: 'request', email })
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    })

    if (error) {
      dispatch({
        type: 'failed',
        error: sendErrorFromAuth({ error }),
        now: Date.now(),
      })
      return
    }

    setCodeDraft('')
    setNow(Date.now())
    rememberCodeStep({ storage: tabStorage(), email, sentAt: Date.now() })
    dispatch({ type: 'requested', now: Date.now() })
  }

  async function verifyCode({ token }: { token: string }) {
    if (!client) {
      return
    }

    dispatch({ type: 'verify' })
    const { data, error } = await client.auth.verifyOtp({
      email: state.email,
      token,
      type: 'email',
    })

    if (error || !data.session) {
      setCodeDraft('')
      dispatch({ type: 'failed', error: codeFlowErrorFromAuth({ error }) })
      return
    }

    forgetCodeStep({ storage: tabStorage() })
    dispatch({ type: 'verified' })
    void trackAssumption({ name: 'signed_in' })
  }

  const errorMessage = state.error ? CODE_FLOW_MESSAGES[state.error] : null

  return (
    <section className="mx-auto flex min-h-[70dvh] w-full max-w-md flex-col justify-center gap-6 px-4 py-16">
      <header className="flex flex-col gap-2">
        <p className="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">
          Sign in
        </p>
        <h1 className="font-display text-4xl leading-tight">
          {state.step === 'code' ? 'Check your email' : 'Sign in with a code'}
        </h1>
        <p className="font-body text-sm text-flv-muted">
          {state.step === 'code'
            ? `If ${state.email} can receive email, a ${CODE_LENGTH}-digit code is on its way. It works once and expires in 10 minutes. Nothing after a minute? Check your spam or junk folder.`
            : 'We email you a one-time code. No password needed; new accounts are created on first sign-in.'}
        </p>
        <Link to="/privacy" className="font-body text-xs text-flv-muted underline hover:text-flv-accent">
          What we store and how to delete it
        </Link>
      </header>

      {sessionExpired ? (
        <p id="sign-in-session" className="border-l-2 border-flv-accent pl-3 font-body text-sm text-flv-ink">
          {SESSION_ENDED_MESSAGE}
        </p>
      ) : null}

      {!client ? (
        <p role="alert" className="font-body text-sm text-flv-accent">
          Sign-in is not configured in this environment.
        </p>
      ) : state.step === 'code' || state.step === 'done' ? (
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            const token = normalizeCode({ value: codeDraft })

            if (!token) {
              dispatch({ type: 'failed', error: 'invalid-code' })
              return
            }

            void verifyCode({ token })
          }}
        >
          <label htmlFor="sign-in-code" className="font-body text-sm">
            {CODE_LENGTH}-digit code
          </label>
          <input
            ref={codeRef}
            id="sign-in-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={CODE_ENTRY_MAX}
            value={codeDraft}
            onChange={(event) => setCodeDraft(codeFieldValue({ value: event.target.value }))}
            onPaste={(event) => {
              event.preventDefault()
              setCodeDraft(codeFieldValue({ value: event.clipboardData.getData('text') }))
            }}
            aria-invalid={state.error ? true : undefined}
            aria-describedby={errorMessage ? 'sign-in-error' : undefined}
            className={cn(fieldClass, 'tracking-[0.4em]', {
              [errorFieldClass]: Boolean(state.error),
            })}
          />
          {/* Under the field it is about, where the eye already is. */}
          <p id="sign-in-error" role="status" aria-live="polite" className="-mt-1 font-body text-sm text-flv-accent empty:-mt-3">
            {errorMessage}
          </p>
          <button type="submit" className={primaryButton} disabled={state.busy}>
            {state.busy ? 'Checking…' : 'Sign in'}
          </button>
          <div className="-mx-5 flex flex-wrap items-center justify-between gap-x-2">
            <button
              type="button"
              className={quietButton}
              disabled={state.busy || secondsLeft > 0}
              onClick={() => void requestCode({ email: state.email })}
            >
              {secondsLeft > 0 ? `Send a new code in ${secondsLeft}s` : 'Send a new code'}
            </button>
            <button
              type="button"
              className={quietButton}
              disabled={state.busy}
              onClick={() => {
                setEmailDraft(state.email)
                forgetCodeStep({ storage: tabStorage() })
                dispatch({ type: 'change-email' })
              }}
            >
              Use a different email
            </button>
          </div>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            const email = normalizeEmail({ value: emailDraft })

            if (!isValidEmail({ value: email })) {
              dispatch({ type: 'failed', error: 'invalid-email' })
              return
            }

            void requestCode({ email })
          }}
        >
          <label htmlFor="sign-in-email" className="font-body text-sm">
            Email
          </label>
          <input
            ref={emailRef}
            id="sign-in-email"
            name="email"
            type="email"
            autoComplete="email"
            value={emailDraft}
            onChange={(event) => setEmailDraft(event.target.value)}
            aria-invalid={state.error ? true : undefined}
            aria-describedby={[errorMessage ? 'sign-in-error' : null, sessionExpired ? 'sign-in-session' : null].filter(Boolean).join(' ') || undefined}
            className={cn(fieldClass, { [errorFieldClass]: Boolean(state.error) })}
          />
          {/* Under the field it is about, where the eye already is. */}
          <p id="sign-in-error" role="status" aria-live="polite" className="-mt-1 font-body text-sm text-flv-accent empty:-mt-3">
            {errorMessage}
          </p>
          <button
            type="submit"
            className={primaryButton}
            disabled={state.busy || secondsLeft > 0}
          >
            {state.busy ? (sendingLong ? 'Still sending…' : 'Sending…') : secondsLeft > 0 ? `Try again in ${secondsLeft}s` : 'Email me a code'}
          </button>
          {sendingLong ? (
            <p className="font-body text-sm text-flv-muted">The email service is still sending your code.</p>
          ) : null}
        </form>
      )}
    </section>
  )
}
