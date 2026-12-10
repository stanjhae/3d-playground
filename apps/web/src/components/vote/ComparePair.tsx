import { useNavigate, useSearch } from '@tanstack/react-router'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import { guestPair, guestPairCount, pendingPick, pickReturnPath, type ComparePick } from '../../lib/compare-pick'
import type { ComparisonPair, FeedEntry } from '../../lib/flp-api/publication'
import { chooseComparison, getComparison, getVoteFeed } from '../../lib/flp-api/votes'
import { getGarment } from '../../lib/garments'
import { buttonClass } from '../ui/Button'

// This or that, only in a build with it on: left out of the bundle otherwise.
// `MATCHUPS` (concept-flags.ts), written out: only the literal env read is folded at build time, so a
// build without the flag emits no matchup chunks at all (the all-JS budget).
const CompareMatchupActions = import.meta.env.VITE_FLP_MATCHUPS === 'true' ? lazy(() => import('./MatchupMaker').then((module) => ({ default: module.CompareMatchupActions }))) : null

/**
 * Two designs, the ones this account has seen least. Choosing one records
 * the pick and loads the next pair.
 *
 * Signed out (growth review, 6 Dec) the pair is still shown, the same
 * pictures and layout, from the public feed: "which would you wear?" is how
 * a visitor gets drawn in, so it isn't hidden behind sign-in. Picking asks
 * them to sign in, and the pick comes back with them to be recorded. The
 * server still only counts picks from an account.
 */
export function ComparePair() {
  const status = useSessionStore((state) => state.status)
  const search = useSearch({ from: '/vote' })
  const navigate = useNavigate()
  const [pair, setPair] = useState<ComparisonPair | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'failed'>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Each pick says it counted: with few designs the next pair can look the same.
  // No title for a pick carried through sign-in: the feed it was made from is gone by then.
  const [picked, setPicked] = useState<{ title: string | null; count: number } | null>(null)
  // Signed out: the public feed, and which two of it are showing.
  const [guestDesigns, setGuestDesigns] = useState<FeedEntry[]>([])
  const [round, setRound] = useState(0)
  // The pick carried back from sign-in, read once: it's recorded, then dropped from the address.
  const carried = useRef<ComparePick | null>(pendingPick({ search }))

  useEffect(() => {
    if (status === 'loading') {
      return
    }

    let cancelled = false
    setState('loading')

    if (status === 'signed-out') {
      void getVoteFeed().then((result) => {
        if (cancelled) return
        if (!result.ok) {
          setState('failed')
          return
        }
        setGuestDesigns(result.data.designs)
        setState(result.data.designs.length >= 2 ? 'ready' : 'empty')
      })

      return () => {
        cancelled = true
      }
    }

    // Kept until an answer is used: a cancelled run (a remount) sends it again, which the server's upsert absorbs.
    const pick = carried.current

    void (pick ? chooseComparison(pick) : getComparison()).then(async (result) => {
      if (cancelled) {
        return
      }

      if (pick) {
        carried.current = null
        void navigate({ to: '/vote', search: { mode: 'compare' }, replace: true })
      }

      if (pick && result.ok) {
        void track({ name: 'compare_chosen' })
        setPicked({ title: null, count: 1 })
      }

      // A carried pick the server won't take (your own design, gone since): say so, and show a fresh pair.
      const settled = pick && !result.ok ? await getComparison() : result

      if (cancelled) {
        return
      }

      if (pick && !result.ok) {
        setError(`Your pick didn’t count: ${result.message}`)
      }

      if (!settled.ok) {
        setState('failed')
        return
      }

      setPair(settled.data.pair)
      setState(settled.data.pair ? 'ready' : 'empty')
    })

    return () => {
      cancelled = true
    }
  }, [status, navigate])

  const guest = status === 'signed-out'
  const shown = guest ? guestPair({ designs: guestDesigns, round }) : pair

  async function choose({ slug }: { slug: string }) {
    if (!shown || busy) {
      return
    }

    const pick = { left: shown.left.slug, right: shown.right.slug, chosen: slug }

    if (guest) {
      // Sign in first; the pick comes back in the return path and is recorded then.
      void navigate({ to: '/sign-in', search: { returnTo: pickReturnPath({ pick }) } })
      return
    }

    setBusy(true)
    setError(null)
    const result = await chooseComparison(pick)
    setBusy(false)

    if (!result.ok) {
      setError(result.message)
      return
    }

    void track({ name: 'compare_chosen' })
    const title = (shown.left.slug === slug ? shown.left : shown.right).title
    setPicked((current) => ({ title, count: (current?.count ?? 0) + 1 }))
    setPair(result.data.pair)
    setState(result.data.pair ? 'ready' : 'empty')
  }

  if (status === 'loading' || state === 'loading') {
    return <p className="font-body text-sm text-flv-muted">Finding two designs…</p>
  }

  if (state === 'failed') {
    return <p className="font-body text-sm text-flv-muted">Comparisons aren’t available right now.</p>
  }

  if (state === 'empty' || !shown) {
    return (
      <div className="flex flex-col gap-2">
        {error ? <p role="status" className="font-body text-xs text-flv-accent">{error}</p> : null}
        <p className="font-body text-sm text-flv-muted">There aren’t two designs to compare yet.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <p role="status" className={error ? 'font-body text-xs text-flv-accent' : picked ? 'font-body text-sm text-flv-ink' : 'sr-only'}>
        {error ??
          (picked
            ? `${picked.title ? `Picked “${picked.title}”.` : 'Your pick counted.'} ${picked.count === 1 ? '1 pick' : `${picked.count} picks`} so far. Here’s the next pair.`
            : '')}
      </p>
      {/*
        Side by side at every width (beginner audit, 10 Dec: stacked on a
        phone, the second option was below the fold), so a phone card is
        the picture and the name; the garment shows from sm up.
      */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {[shown.left, shown.right].map((design) => (
          <article key={design.slug} className="flv-panel flex min-w-0 flex-col p-2 sm:p-4">
            {/*
              The whole card is the one button: the picture, the name and the
              Pick label all choose it. Named by what it shows, the design's
              name then "Pick this one", so the two differ for a screen reader
              and voice control finds either by its words (WCAG 2.5.3).
            */}
            <button
              type="button"
              disabled={busy}
              onClick={() => void choose({ slug: design.slug })}
              className="group flex min-w-0 flex-1 flex-col gap-2 rounded-xl text-left disabled:cursor-not-allowed disabled:opacity-60 sm:gap-3"
            >
              {/* Capped so both pictures fit one screen; the frame hugs the picture, so the still's backdrop fills it. */}
              <span className="mx-auto block w-full max-w-[34vh] overflow-hidden rounded-xl border border-flv-line bg-flv-soft group-hover:border-flv-accent">
                <img src={design.image} alt="" className="block aspect-[4/5] w-full object-cover" />
              </span>
              <span className="line-clamp-2 font-display text-base leading-tight text-flv-ink [overflow-wrap:anywhere] sm:text-2xl">
                {design.title}
              </span>
              <span className="hidden font-body text-sm text-flv-muted sm:block">{getGarment({ garmentId: design.garmentId }).label}</span>
              <span className={cn(buttonClass(), 'mt-auto min-h-9 w-full px-3 sm:min-h-11')}>
                Pick this one
              </span>
            </button>
          </article>
        ))}
      </div>
      {guest ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p data-testid="compare-guest-note" className="font-body text-sm text-flv-muted">
            You’ll sign in to make your pick count. It takes an email and a code.
          </p>
          {guestPairCount({ designs: guestDesigns }) > 1 ? (
            <button type="button" onClick={() => setRound((current) => current + 1)} className={buttonClass({ variant: 'secondary' })}>
              Show two others
            </button>
          ) : null}
        </div>
      ) : null}
      {CompareMatchupActions && !guest ? (
        <Suspense fallback={null}>
          <CompareMatchupActions left={shown.left} right={shown.right} />
        </Suspense>
      ) : null}
    </div>
  )
}
