import { Link, useSearch } from '@tanstack/react-router'
import { ArrowLeft, Columns2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { comparePromoDismissed, rememberComparePromoDismissed } from '../../lib/compare-promo'

import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import type { FeedEntry } from '../../lib/flp-api/publication'
import { VOTE_RULE, getVoteFeed } from '../../lib/flp-api/votes'
import { takePrefetchedVoteFeed } from '../../lib/vote-feed-prefetch'
import { getGarment } from '../../lib/garments'
import { feedGarments } from '../../lib/vote-feed-garments'
import { ComparePair } from './ComparePair'
import { HowVotesCount } from './HowVotesCount'
import { VoteButton } from '../share/VoteButton'
import { VoteTally } from '../share/VoteTally'
import { GownCredit } from '../editor/GownCredit'
import { buttonClass, chipClass } from '../ui/Button'

/** Top of the list feed: "Can't choose?" with a way into Compare two. Dismissed once, gone for good. */
function ComparePromo({ onDismiss }: { onDismiss: () => void }) {
  return (
    <aside aria-label="Compare two" data-testid="compare-promo" className="flv-panel flex items-start gap-3 p-4 pr-2 sm:items-center">
      <Columns2 aria-hidden className="mt-1 size-6 shrink-0 text-flv-accent sm:mt-0" />
      {/* Text over the button on a phone, side by side from sm up. */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="font-display text-xl text-flv-ink">Can’t choose?</p>
          <p className="font-body text-sm text-flv-muted">Put two designs head to head and pick the one you’d wear.</p>
        </div>
        <Link
          to="/vote"
          search={{ mode: 'compare' }}
          className={cn(buttonClass({ variant: 'secondary' }), 'w-fit shrink-0')}
          onClick={() => void track({ name: 'compare_opened', properties: { source: 'promo' } })}
        >
          Compare two
        </Link>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        data-tip="Dismiss"
        onClick={onDismiss}
        className="-mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-flv-muted hover:bg-flv-soft hover:text-flv-ink sm:mt-0"
      >
        <X aria-hidden className="size-4" />
      </button>
    </aside>
  )
}

type Feed =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; designs: FeedEntry[]; next: string | null; more: 'idle' | 'loading' | 'failed' }

/**
 * Vote: the discover feed. Designs that need votes come first, then the
 * rest, newest first in each (`flp_vote_feed`), so a new design is seen
 * before it has any. Signed in, the viewer's own designs are left out and
 * each card has its own Vote button. The rankings are on /ranking.
 */
export function VoteFeed() {
  const status = useSessionStore((state) => state.status)
  const accountEpoch = useSessionStore((state) => state.accountEpoch)
  const [garmentId, setGarmentId] = useState<string | null>(null)
  const [feed, setFeed] = useState<Feed>({ state: 'loading' })
  // Only garments among the designs listed here (`feedGarments`).
  const [garments, setGarments] = useState<string[]>([])
  // Each read belongs to one account and filter; a late answer is dropped.
  const readId = useRef(0)
  const signedIn = status === 'signed-in'
  const { mode } = useSearch({ from: '/vote' })
  const comparing = mode === 'compare'
  // Read after mount: the prerendered page has no storage.
  const [promoDismissed, setPromoDismissed] = useState(true)

  useEffect(() => {
    setPromoDismissed(comparePromoDismissed())
  }, [])

  useEffect(() => {
    if (status === 'loading') {
      return
    }

    const id = ++readId.current
    setFeed({ state: 'loading' })

    void (takePrefetchedVoteFeed({ garmentId }) ?? getVoteFeed({ garmentId })).then((result) => {
      if (id === readId.current) {
        setFeed(result.ok ? { state: 'ready', designs: result.data.designs, next: result.data.next, more: 'idle' } : { state: 'failed' })

        if (result.ok) {
          setGarments((known) => feedGarments({ known, designs: result.data.designs, fresh: garmentId === null }))
        }
      }
    })
  }, [garmentId, status, accountEpoch])

  async function loadMore() {
    if (feed.state !== 'ready' || !feed.next || feed.more === 'loading') {
      return
    }

    const id = readId.current
    const before = feed
    setFeed({ ...before, more: 'loading' })
    const result = await getVoteFeed({ garmentId, cursor: before.next })

    if (id !== readId.current) {
      return
    }

    if (!result.ok) {
      setFeed({ ...before, more: 'failed' })
      return
    }

    // A design whose group changed since the last page may come round again.
    const seen = new Set(before.designs.map((design) => design.slug))
    setGarments((known) => feedGarments({ known, designs: result.data.designs, fresh: false }))
    setFeed({
      state: 'ready',
      designs: [...before.designs, ...result.data.designs.filter((design) => !seen.has(design.slug))],
      next: result.data.next,
      more: 'idle',
    })
  }

  const designs = feed.state === 'ready' ? feed.designs : []

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-16">
      <header className="flex flex-col gap-2">
        <p className="font-body text-xs tracking-[0.16em] text-flv-muted uppercase">Fashion Leader Vote</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-display text-4xl">Vote</h1>
          <Link
            to="/vote"
            search={comparing ? {} : { mode: 'compare' }}
            data-testid="compare-toggle"
            className={chipClass({ selected: false })}
            onClick={() => {
              if (!comparing) {
                void track({ name: 'compare_opened', properties: { source: 'vote_header' } })
              }
            }}
          >
            {comparing ? <ArrowLeft aria-hidden className="mr-2 size-4" /> : <Columns2 aria-hidden className="mr-2 size-4 text-flv-accent" />}
            {comparing ? 'Back to the list' : 'Compare two'}
          </Link>
        </div>
        <p className="max-w-2xl font-body text-sm text-flv-muted">
          Vote for the designs you like. Designs that need votes come first.
        </p>
        <HowVotesCount>
          <li>
            Designs that need votes (fewer than three this week) come first, then the rest, newest first, so new designs
            get seen too.
          </li>
          <li>{VOTE_RULE}</li>
          <li>
            The top designs are on{' '}
            <Link to="/ranking" className="underline">
              Ranking
            </Link>
            .
          </li>
        </HowVotesCount>
        {signedIn ? (
          // Without this, your own design seems to vanish from here (tester pass 3).
          <p data-testid="own-designs-note" className="max-w-2xl font-body text-sm text-flv-muted">
            Your own designs are in{' '}
            <Link to="/studio" className="underline">
              My Studio
            </Link>
            .
          </p>
        ) : null}
        {status === 'signed-out' ? (
          <Link
            to="/sign-in"
            search={{ returnTo: '/vote' }}
            className={cn(buttonClass(), 'w-fit')}
          >
            Sign in to vote
          </Link>
        ) : null}
      </header>

      {comparing ? <ComparePair /> : null}

      {comparing || promoDismissed ? null : (
        <ComparePromo
          onDismiss={() => {
            rememberComparePromoDismissed()
            setPromoDismissed(true)
            void track({ name: 'compare_promo_dismissed' })
          }}
        />
      )}

      {comparing || garments.length === 0 ? null : (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by garment">
          {[null, ...garments].map((id) => (
            <button
              key={id ?? 'all'}
              type="button"
              aria-pressed={garmentId === id}
              onClick={() => setGarmentId(id)}
              className={chipClass({ selected: garmentId === id })}
            >
              {id ? getGarment({ garmentId: id }).label : 'All garments'}
            </button>
          ))}
        </div>
      )}

      {!comparing && feed.state === 'loading' ? <p className="font-body text-sm text-flv-muted">Loading designs…</p> : null}
      {!comparing && feed.state === 'failed' ? (
        <p className="font-body text-sm text-flv-muted">The designs aren’t available right now. Try again shortly.</p>
      ) : null}
      {!comparing && feed.state === 'ready' && designs.length === 0 ? (
        <p className="font-body text-sm text-flv-muted">
          {garmentId ? 'No designs on this garment to vote on yet.' : 'No designs to vote on yet.'} Publish one from{' '}
          <Link to="/studio" className="underline">
            My Studio
          </Link>
          .
        </p>
      ) : null}

      {comparing ? null : <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {designs.map((design, index) => (
          <li key={design.slug} className="flv-panel flex flex-col gap-3 p-4">
            <Link to="/s/$slug" params={{ slug: design.slug }} className="flex flex-col gap-3">
              <div className="relative overflow-hidden rounded-xl border border-flv-line bg-flv-soft">
                {design.needsVotes ? (
                  <span className="absolute top-2 left-2 z-10 rounded-full bg-flv-accent px-2.5 py-1 font-body text-xs font-medium text-white">
                    Needs votes
                  </span>
                ) : null}
                <img
                  src={design.image}
                  alt={`${design.title}, front view`}
                  loading={index < 3 ? 'eager' : 'lazy'}
                  className="aspect-[4/5] w-full object-contain"
                />
              </div>
              <h2 className="font-display text-2xl text-flv-ink [overflow-wrap:anywhere]">{design.title}</h2>
              <p className="font-body text-sm text-flv-muted">
                {design.displayName && !design.ownerHandle ? `By ${design.displayName} · ` : ''}
                {getGarment({ garmentId: design.garmentId }).label}
              </p>
            </Link>
            {design.ownerHandle ? (
              <Link
                to="/u/$handle"
                params={{ handle: design.ownerHandle }}
                className="font-body text-sm text-flv-muted underline-offset-2 hover:text-flv-accent hover:underline"
              >
                By {design.displayName ?? `@${design.ownerHandle}`}
              </Link>
            ) : null}
            {signedIn ? (
              <VoteButton
                // A new account is a new button: "voted" belongs to one account.
                key={accountEpoch}
                slug={design.slug}
                initial={{
                  count: design.votes,
                  voted: design.voted,
                  pending: design.pending,
                  ...(design.countsFrom ? { countsFrom: design.countsFrom } : {}),
                  ...(design.votesCountFrom ? { votesCountFrom: design.votesCountFrom } : {}),
                }}
              />
            ) : (
              <p className="font-body text-sm text-flv-muted">
                <VoteTally count={design.votes} pending={design.pending} />
              </p>
            )}
            {/* After the vote, so Vote lines up across a row whether a card has a credit or not. */}
            <GownCredit garmentId={design.garmentId} />
          </li>
        ))}
      </ul>}

      {!comparing && feed.state === 'ready' && feed.next ? (
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            disabled={feed.more === 'loading'}
            onClick={() => void loadMore()}
            className={buttonClass({ variant: 'secondary' })}
          >
            {feed.more === 'loading' ? 'Loading…' : 'Load more'}
          </button>
          {feed.more === 'failed' ? (
            <p role="status" className="font-body text-xs text-flv-accent">
              More designs could not load. Try again.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
