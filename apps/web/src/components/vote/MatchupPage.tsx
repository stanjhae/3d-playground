import { Link, useNavigate } from '@tanstack/react-router'
import { Box, Check, Image as ImageIcon, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import { acceptTerms } from '../../lib/flp-api/client'
import { type MatchupSideKey, type MatchupView, matchupCardPath, matchupPath, matchupPickLabel } from '../../lib/flp-api/matchups'
import { getMatchup, pickMatchup } from '../../lib/flp-api/matchups-client'
import { getGarment } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { rememberPendingPick, takePendingPick } from '../../lib/matchup-pending'
import { pageTitle } from '../../lib/page-title'
import { prefersReducedMotion } from '../../lib/prefers-reduced-motion'
import { leadPicture } from '../../lib/published-pictures'
import { TERMS_VERSION } from '../../lib/terms'
import { ShareButtons } from '../share/ShareButtons'
import { ShareStage } from '../share/ShareStage'
import { buttonClass } from '../ui/Button'
import { MatchupMaker } from './MatchupMaker'

/**
 * `/m/:slug`, this or that (collaborator feedback, 5 Dec, point 11): two
 * published designs side by side (stacked on a phone). Tap one to pick
 * it; the counts animate in only after the pick, so they can't sway it.
 * Then "Make your own" and the share buttons. Signed out, a tap is kept
 * while the visitor signs in, and sent when they come back. A design that
 * was unpublished ends the matchup: no more picks, the results for all.
 */

/** How often the counts refresh while they are on screen. */
const LIVE_REFRESH_MS = 15_000

const CALL = 'This or that?'

type PageState =
  | { status: 'loading' }
  | { status: 'missing' | 'outage' | 'offline' }
  | { status: 'ready'; view: MatchupView }

const FAILURES = {
  missing: { heading: 'This matchup isn’t available', detail: 'The link may be wrong.' },
  outage: { heading: 'This matchup can’t load right now', detail: 'The problem is on our side. Try again in a moment.' },
  offline: { heading: 'This matchup can’t load right now', detail: 'Check your connection and try again.' },
} as const

const FAILURE_BY_CODE: Record<string, keyof typeof FAILURES> = { not_found: 'missing', network: 'offline' }

/** A number that counts up to `target` once shown; straight to it under reduced motion. */
function useCountUp({ target, run }: { target: number; run: boolean }) {
  const [value, setValue] = useState(run && !prefersReducedMotion() ? 0 : target)
  // A live refresh counts on from where the number is, not from 0 again.
  const last = useRef(value)

  useEffect(() => {
    if (!run || prefersReducedMotion()) {
      last.current = target
      setValue(target)
      return
    }

    let frame = 0
    const start = performance.now()
    const from = last.current
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 700)
      // Ease out, so the bar and the number settle together.
      const next = Math.round(from + (target - from) * (1 - (1 - t) ** 3))
      last.current = next
      setValue(next)

      if (t < 1) {
        frame = requestAnimationFrame(step)
      }
    }

    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, run])

  return value
}

function ResultBar({ percent, count, chosen, label }: { percent: number; count: number; chosen: boolean; label: string }) {
  const [grown, setGrown] = useState(false)
  const shown = useCountUp({ target: percent, run: true })

  // One frame at 0 first, so the width transition has somewhere to start.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div className="flex flex-col gap-1" data-testid="matchup-result">
      <div className="flex items-baseline justify-between gap-2 font-body">
        <span className="font-display text-3xl text-flv-ink tabular-nums" aria-hidden>
          {shown}%
        </span>
        <span className="text-sm text-flv-muted" data-testid="matchup-count">
          {matchupPickLabel({ count })}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%, ${matchupPickLabel({ count })}`}
        className="h-3 w-full overflow-hidden rounded-full bg-flv-soft"
      >
        <div
          className={cn('h-full rounded-full motion-safe:transition-[width] motion-safe:duration-700 motion-safe:ease-out', chosen ? 'bg-flv-accent' : 'bg-flv-ink/60')}
          style={{ width: grown ? `${percent}%` : '0%' }}
        />
      </div>
    </div>
  )
}

function Side({
  view,
  side,
  busy,
  signedOut,
  threeD,
  onToggle3d,
  onPick,
}: {
  view: MatchupView
  side: MatchupSideKey
  busy: boolean
  signedOut: boolean
  threeD: boolean
  onToggle3d: () => void
  onPick: (args: { via: 'tap' | 'button' }) => void
}) {
  const { design, own } = view[side]
  const chosen = view.picked === side
  const result = view.results?.[side]
  // Signed out, picking starts sign-in; signed in, only while the matchup takes picks.
  const pickable = Boolean(design) && !own && (view.canPick || (signedOut && !view.ended))

  if (!design) {
    return (
      <article data-testid={`matchup-side-${side}`} className="flv-panel flex flex-col gap-3 p-3 sm:p-4">
        <div className="flex aspect-[4/5] max-h-[42vh] w-full items-center justify-center rounded-xl border border-dashed border-flv-line bg-flv-soft p-6 text-center sm:max-h-[56vh]">
          <p className="font-body text-sm text-flv-muted">This design isn’t published any more.</p>
        </div>
        {result ? <ResultBar percent={result.percent} count={result.count} chosen={chosen} label="A design no longer published" /> : null}
      </article>
    )
  }

  const picture = leadPicture({ renders: design.renders })

  return (
    <article
      data-testid={`matchup-side-${side}`}
      aria-label={design.title}
      className={cn('flv-panel flex min-w-0 flex-col gap-3 p-3 sm:p-4', { 'ring-2 ring-flv-accent': chosen })}
    >
      <div className="relative">
        {threeD ? (
          <ShareStage slug={design.slug} seq={design.seq} poster={picture} />
        ) : (
          // The picture picks too; the button below is the one a keyboard or screen reader uses.
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            disabled={!pickable || busy}
            onClick={() => onPick({ via: 'tap' })}
            className={cn(
              'mx-auto block w-fit max-w-full overflow-hidden rounded-xl border border-flv-line bg-flv-soft',
              pickable ? 'cursor-pointer hover:border-flv-accent motion-safe:transition-transform motion-safe:active:scale-[0.98]' : 'cursor-default',
            )}
          >
            <img src={picture} alt={`${design.title}, front view`} className="block aspect-[4/5] max-h-[42vh] w-auto max-w-full object-cover sm:max-h-[56vh]" />
          </button>
        )}
        {chosen ? (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-flv-accent px-3 py-1 font-body text-xs font-medium text-white">
            <Check aria-hidden className="size-3.5" />
            Your pick
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        <h2 className="font-display text-2xl leading-tight text-flv-ink [overflow-wrap:anywhere]">{design.title}</h2>
        <p className="font-body text-sm text-flv-muted">
          {design.displayName ? `By ${design.displayName} · ` : ''}
          {getGarment({ garmentId: design.garmentId }).label}
        </p>
      </div>
      {result ? <ResultBar percent={result.percent} count={result.count} chosen={chosen} label={`Picks for ${design.title}`} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {pickable ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onPick({ via: 'button' })}
            // Named after its design, so the two buttons differ for a screen reader or voice control.
            aria-label={`Pick this one: ${design.title}`}
            className={buttonClass()}
          >
            Pick this one
          </button>
        ) : own && !view.results ? (
          <span className="font-body text-sm text-flv-muted">Your design: pick the other one, or share the link.</span>
        ) : null}
        <button
          type="button"
          aria-pressed={threeD}
          onClick={onToggle3d}
          aria-label={`See in 3D: ${design.title}`}
          className={buttonClass({ variant: 'secondary' })}
        >
          {threeD ? <ImageIcon aria-hidden className="size-4" /> : <Box aria-hidden className="size-4" />}
          {/* The same words either way: aria-pressed says whether the 3D view is on. */}
          See in 3D
        </button>
        <Link to="/s/$slug" params={{ slug: design.slug }} aria-label={`Open design: ${design.title}`} className={buttonClass({ variant: 'quiet' })}>
          Open design
        </Link>
      </div>
    </article>
  )
}

export function MatchupPage({ slug, made }: { slug: string; made: boolean }) {
  const status = useSessionStore((state) => state.status)
  const accountEpoch = useSessionStore((state) => state.accountEpoch)
  const navigate = useNavigate()
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [termsFor, setTermsFor] = useState<MatchupSideKey | null>(null)
  // One 3D view at a time: two would mean two WebGL contexts on a phone.
  const [threeD, setThreeD] = useState<MatchupSideKey | null>(null)
  const viewed = useRef(false)
  const heading = useRef<HTMLHeadingElement | null>(null)

  useEffect(() => {
    document.title = pageTitle({ label: CALL })
  }, [])

  useEffect(() => {
    if (status === 'loading') {
      return
    }

    let cancelled = false

    void getMatchup({ slug }).then((result) => {
      if (cancelled) {
        return
      }

      if (!result.ok) {
        setState({ status: FAILURE_BY_CODE[result.code] ?? 'outage' })
        return
      }

      setState({ status: 'ready', view: result.data })

      if (!viewed.current) {
        viewed.current = true
        void track({
          name: 'matchup_viewed',
          properties: { result: result.data.ended ? 'ended' : 'open', step: status === 'signed-in' ? 'signed_in' : 'signed_out' },
        })
      }
    })

    return () => {
      cancelled = true
    }
  }, [slug, status, accountEpoch, attempt])

  const view = state.status === 'ready' ? state.view : null

  // Back from signing in with a tap waiting: send it.
  useEffect(() => {
    if (!view || status !== 'signed-in' || !view.canPick) {
      return
    }

    const pending = takePendingPick({ storage: typeof sessionStorage === 'undefined' ? null : sessionStorage, slug })

    if (pending) {
      void pick({ side: pending, via: 'after_sign_in' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per loaded view
  }, [view?.slug, view?.canPick, status])

  // Live counts: refreshed while they're shown and the tab is in front.
  const showingResults = Boolean(view?.results) && !view?.ended

  useEffect(() => {
    if (!showingResults) {
      return
    }

    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') {
        return
      }

      void getMatchup({ slug }).then((result) => {
        if (result.ok) {
          setState({ status: 'ready', view: result.data })
        }
      })
    }, LIVE_REFRESH_MS)

    return () => clearInterval(timer)
  }, [showingResults, slug])

  async function pick({ side, via }: { side: MatchupSideKey; via: 'tap' | 'button' | 'after_sign_in' }) {
    if (!view || busy) {
      return
    }

    if (status !== 'signed-in') {
      rememberPendingPick({ storage: typeof sessionStorage === 'undefined' ? null : sessionStorage, slug, side })
      await navigate({ to: '/sign-in', search: { returnTo: matchupPath({ slug }) } })
      return
    }

    setBusy(true)
    setMessage(null)
    const result = await pickMatchup({ slug, side })
    setBusy(false)

    if (result.ok) {
      setTermsFor(null)
      setState({ status: 'ready', view: result.data })
      void track({ name: 'matchup_picked', properties: { via } })
      const chosen = result.data[side]
      const share = result.data.results?.[side]

      if (chosen.design && share && result.data.picked === side) {
        const others = share.count - 1
        setMessage({
          text:
            others === 0
              ? `You picked “${chosen.design.title}”. You’re the first to pick it.`
              : `You picked “${chosen.design.title}”, like ${share.percent}% of everyone.`,
          error: false,
        })
      }

      return
    }

    if (result.code === 'terms_required') {
      setTermsFor(side)
    } else if (result.code === 'own_design') {
      setMessage({ text: 'You can’t pick your own design.', error: true })
    } else if (result.code === 'conflict') {
      setMessage({ text: result.message, error: true })
      setAttempt((count) => count + 1)
    } else if (result.code !== 'account-changed') {
      setMessage({ text: `Your pick wasn’t counted. ${result.message}`, error: true })
    }
  }

  async function acceptAndPick() {
    if (!termsFor) {
      return
    }

    setBusy(true)
    const accepted = await acceptTerms({ version: TERMS_VERSION })
    setBusy(false)

    if (accepted.ok) {
      await pick({ side: termsFor, via: 'button' })
    } else if (accepted.code !== 'account-changed') {
      setMessage({ text: `The terms were not accepted. ${accepted.message}`, error: true })
    }
  }

  if (state.status === 'loading') {
    return (
      <p role="status" className="mx-auto max-w-4xl px-4 py-24 font-body text-sm text-flv-muted">
        Opening the matchup…
      </p>
    )
  }

  if (state.status !== 'ready') {
    const failure = FAILURES[state.status]

    return (
      <section className="mx-auto max-w-xl px-4 py-24">
        <h1 ref={heading} tabIndex={-1} data-focus-target className="font-display text-3xl">
          {failure.heading}
        </h1>
        <p className="mt-2 font-body text-sm text-flv-muted">{failure.detail}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {state.status === 'missing' ? null : (
            <button type="button" className={buttonClass({ variant: 'secondary' })} onClick={() => setAttempt((count) => count + 1)}>
              {HOUSE_COPY.tryAgain}
            </button>
          )}
          <Link to="/vote" className={buttonClass()}>
            Vote on designs
          </Link>
        </div>
      </section>
    )
  }

  const { view: current } = state
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const url = `${origin}${matchupPath({ slug })}`
  const left = current.left.design
  const right = current.right.design
  const shareTitle = left && right ? `${CALL} “${left.title}” or “${right.title}”` : CALL
  const cardImage =
    left && right ? `${origin}${matchupCardPath({ slug, seqA: left.seq, seqB: right.seq })}` : null
  const signedOut = status !== 'signed-in'
  const share = (
    <ShareButtons
      url={url}
      title={shareTitle}
      image={cardImage}
      source="matchup"
      onShared={(via) => void track({ name: 'matchup_shared', properties: { via } })}
    >
      <MatchupMaker
        source="matchup"
        label="Make your own"
        variant="primary"
        onOpen={() => void track({ name: 'matchup_make_your_own', properties: { source: 'matchup' } })}
      />
    </ShareButtons>
  )

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-12 sm:py-16">
      <header className="flex flex-col gap-2">
        <p className="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">This or that</p>
        <h1 ref={heading} tabIndex={-1} data-focus-target className="font-display text-4xl leading-tight">
          {current.ended ? 'This matchup has ended' : 'Which would you wear?'}
        </h1>
        <p className="max-w-2xl font-body text-sm text-flv-muted">
          {current.ended
            ? 'One of the designs isn’t published any more, so picks have closed. Here’s how they went.'
            : current.results
              ? 'Here’s how everyone picked so far.'
              : signedOut
                ? 'Tap the one you’d rather wear. You’ll sign in so your pick counts once, then see how everyone picked.'
                : 'Tap the one you’d rather wear. You’ll see how everyone picked after you pick.'}
        </p>
      </header>

      {made ? (
        <aside aria-label="Your link" className="flv-panel flex flex-col gap-3 p-4" data-testid="matchup-made">
          <p className="font-body text-sm text-flv-ink">Your link is ready. Share it, and the results show here as picks come in.</p>
          <ShareButtons
            url={url}
            title={shareTitle}
            image={cardImage}
            source="matchup"
            onShared={(via) => void track({ name: 'matchup_shared', properties: { via } })}
          />
        </aside>
      ) : null}

      <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-4">
        <Side
          view={current}
          side="left"
          busy={busy}
          signedOut={signedOut}
          threeD={threeD === 'left'}
          onToggle3d={() => setThreeD((shown) => (shown === 'left' ? null : 'left'))}
          onPick={({ via }) => void pick({ side: 'left', via })}
        />
        <div aria-hidden className="flex items-center justify-center sm:h-full">
          <span className="inline-flex size-12 items-center justify-center rounded-full bg-flv-ink font-display text-lg text-white">or</span>
        </div>
        <Side
          view={current}
          side="right"
          busy={busy}
          signedOut={signedOut}
          threeD={threeD === 'right'}
          onToggle3d={() => setThreeD((shown) => (shown === 'right' ? null : 'right'))}
          onPick={({ via }) => void pick({ side: 'right', via })}
        />
      </div>

      {termsFor ? (
        <div className="flex flex-wrap items-center gap-2 font-body text-xs text-flv-ink">
          <span>
            To pick, accept the{' '}
            <Link to="/terms" className="underline" target="_blank">
              terms of use
            </Link>
            .
          </span>
          <button type="button" disabled={busy} onClick={() => void acceptAndPick()} className={buttonClass()}>
            Accept and pick
          </button>
        </div>
      ) : null}

      <p role="status" className={message ? cn('font-body text-sm', message.error ? 'text-flv-accent' : 'text-flv-ink') : 'sr-only'}>
        {message?.text ?? (busy ? 'Counting your pick…' : '')}
      </p>

      {current.results ? (
        <div className="flex flex-col gap-3" data-testid="matchup-after-pick">
          <p className="font-body text-sm text-flv-muted">
            {matchupPickLabel({ count: current.results.total })} so far. Make one of your own, or send this one on.
          </p>
          {share}
        </div>
      ) : (
        <p className="font-body text-sm text-flv-muted">
          <Sparkles aria-hidden className="mr-1 inline size-4 text-flv-accent" />
          Results show after you pick, so nobody’s swayed by the count.
        </p>
      )}
    </section>
  )
}
