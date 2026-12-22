import { Link, useSearch } from '@tanstack/react-router'
import { ArrowLeft, Columns2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { comparePromoDismissed, rememberComparePromoDismissed } from '../../lib/compare-promo'

import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import type { FeedEntry, OwnFeedEntry } from '../../lib/flp-api/publication'
import { YOURS_COPY, ownDesignNote } from '../../lib/vote-yours'
import { VOTE_RULE, getVoteFeed } from '../../lib/flp-api/votes'
import { takePrefetchedVoteFeed } from '../../lib/vote-feed-prefetch'
import { getGarment } from '../../lib/garments'
import { DesignTile, designTileGridClass, listingPageClass } from './DesignTile'
import { feedGarments } from '../../lib/vote-feed-garments'
import { ComparePair } from './ComparePair'
import { HowVotesCount } from './HowVotesCount'
import { VoteButton } from '../share/VoteButton'
import { VoteTally } from '../share/VoteTally'
import { buttonClass, chipClass, flareChipClass } from '../ui/Button'
import { FeedFailed, FeedLoading } from './FeedStates'

/** Top of the list feed: "Can't choose?" with a way into Compare two. Dismissed once, gone for good. */
function ComparePromo({ onDismiss }: { onDismiss: () => void }) {
  return (
    <aside aria-label="Compare two" data-testid="compare-promo" className="flv-panel flex items-center gap-3 py-2 pr-1 pl-4">
      <Columns2 aria-hidden className="size-5 shrink-0 text-flv-accent" />
      {/*
        One short row, so the designs start on the first screen (visual
        audit, 6 Dec). Its button says what it does rather than repeating
        "Compare two" from beside the heading.
      */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-56 font-body text-sm text-flv-muted">
          <strong className="font-medium text-flv-ink">Can’t choose?</strong> Put two designs head to head and pick the one
          you’d wear.
        </p>
        <Link
          to="/vote"
          search={{ mode: 'compare' }}
          className={cn(buttonClass({ variant: 'secondary' }), 'w-fit shrink-0')}
          onClick={() => void track({ name: 'compare_opened', properties: { source: 'promo' } })}
        >
          Try it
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

/** How often, and how many times, a design of yours still being made is read again (about two minutes). */
const YOURS_RECHECK_MS = 5000
const YOURS_RECHECK_TRIES = 24

type Feed =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; designs: FeedEntry[]; next: string | null; more: 'idle' | 'loading' | 'failed'; yours: OwnFeedEntry[] }

/**
 * Your own live designs, above the list (client clip 15, 11 Dec): marked,
 * not votable, each saying whether it is in Vote and Ranking yet.
 */
function YoursRow({ designs }: { designs: OwnFeedEntry[] }) {
  return (
    <section aria-labelledby="yours-heading" data-testid="yours-row" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="yours-heading" className="font-display text-2xl">
          {YOURS_COPY.heading}
        </h2>
        <p className="font-body text-sm text-flv-muted">{YOURS_COPY.intro}</p>
      </div>
      <ul className="-mx-3 grid auto-cols-[10.5rem] grid-flow-col grid-rows-[repeat(5,auto)] gap-x-2 gap-y-1 overflow-x-auto px-3 pb-2 snap-x sm:-mx-6 sm:auto-cols-[14rem] sm:gap-x-3 sm:px-6">
        {designs.map((design, index) => (
            <DesignTile
              key={design.slug}
              className="snap-start"
              design={design}
              // The row is above the list, so its first picture is the page's largest paint.
              eager={index < 2}
              priority={index === 0}
              picturePending={!design.ready}
              badge={<span className="rounded-full bg-flv-ink px-2.5 py-1 font-body text-xs font-medium text-white">Yours</span>}
              votes={
                <div className="relative z-10 flex flex-col gap-1">
                  {design.listed && design.ready ? <VoteTally count={design.votes} pending={design.pending} /> : null}
                  <p data-own-note className="font-body text-xs text-flv-muted">
                    {ownDesignNote(design)}{' '}
                    {design.listed ? null : (
                      <Link to="/studio" className="underline">
                        {YOURS_COPY.linkOnlyAction}
                      </Link>
                    )}
                  </p>
                </div>
              }
            />
        ))}
      </ul>
    </section>
  )
}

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
  // Bumped by "Try again" after a failed read.
  const [attempt, setAttempt] = useState(0)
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
        setFeed(
          result.ok
            ? { state: 'ready', designs: result.data.designs, next: result.data.next, more: 'idle', yours: result.data.yours ?? [] }
            : { state: 'failed' },
        )

        if (result.ok) {
          setGarments((known) => feedGarments({ known, designs: result.data.designs, fresh: garmentId === null }))
        }
      }
    })
  }, [garmentId, status, accountEpoch, attempt])

  // A design of yours whose pictures are still being made (just published):
  // read again now and then until they are, so its picture and note replace
  // the placeholder without a reload (review of #556).
  const yoursPending = feed.state === 'ready' && feed.yours.some((design) => !design.ready)

  useEffect(() => {
    if (!yoursPending) {
      return
    }

    const id = readId.current
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const check = () => {
      timer = setTimeout(() => {
        tries += 1
        void getVoteFeed({ garmentId }).then((result) => {
          if (id !== readId.current) {
            return
          }

          if (result.ok) {
            const fresh = result.data.yours ?? []
            setFeed((current) => (current.state === 'ready' ? { ...current, yours: fresh } : current))

            if (!fresh.some((design) => !design.ready)) {
              return
            }
          }

          if (tries < YOURS_RECHECK_TRIES) {
            check()
          }
        })
      }, YOURS_RECHECK_MS)
    }

    check()

    return () => {
      if (timer !== null) {
        clearTimeout(timer)
      }
    }
  }, [yoursPending, garmentId])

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
      ...before,
      designs: [...before.designs, ...result.data.designs.filter((design) => !seen.has(design.slug))],
      next: result.data.next,
      more: 'idle',
    })
  }

  const designs = feed.state === 'ready' ? feed.designs : []
  const yours = feed.state === 'ready' && signedIn ? feed.yours : []

  return (
    <section className={cn(listingPageClass(), 'gap-3 pt-4 pb-12 sm:gap-4 sm:pt-8')}>
      {/*
        A short header, so the first row of designs starts on a 768 px
        laptop and on a phone's first screen (visual audit, 6 Dec): the
        heading and Compare share a row with Sign in to vote, and the intro
        shares one with How votes count.
      */}
      <header className="flex flex-col gap-1">
        {/* The logo already says it on a phone. */}
        <p className="hidden font-body text-xs tracking-[0.16em] text-flv-muted uppercase sm:block">Fashion Leader Vote</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-display text-3xl sm:text-4xl">Vote</h1>
          <Link
            to="/vote"
            search={comparing ? {} : { mode: 'compare' }}
            data-testid="compare-toggle"
            // The orange accent (client mockup, 11 Dec): it reads as the way in.
            className={comparing ? chipClass({ selected: false }) : flareChipClass()}
            data-accent={comparing ? undefined : 'flare'}
            onClick={() => {
              if (!comparing) {
                void track({ name: 'compare_opened', properties: { source: 'vote_header' } })
              }
            }}
          >
            {comparing ? <ArrowLeft aria-hidden className="mr-2 size-4" /> : <Columns2 aria-hidden className="mr-2 size-4" />}
            {comparing ? 'Back to the list' : 'Compare two'}
          </Link>
          {/* Compare asks for sign-in when a design is picked, so it has no prompt of its own up here. */}
          {status === 'signed-out' && !comparing ? (
            <Link to="/sign-in" search={{ returnTo: '/vote' }} className={cn(buttonClass(), 'w-fit sm:ml-auto')}>
              Sign in to vote
            </Link>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4">
          <p className="font-body text-sm text-flv-muted">
            {comparing
              ? 'Pick the one you would rather wear. Picks count toward the ranking as well as votes.'
              : 'Vote for the designs you like. Designs that need votes come first.'}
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
        </div>
        {signedIn && !comparing && yours.length === 0 ? (
          // Without this, your own design seems to vanish from here (tester pass 3).
          <p data-testid="own-designs-note" className="max-w-2xl font-body text-sm text-flv-muted">
            Your own designs are in{' '}
            <Link to="/studio" className="underline">
              My Studio
            </Link>
            .
          </p>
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
        // One row that scrolls sideways on a phone, where the chips wrapped to three (owner, 22 Dec).
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="group" aria-label="Filter by garment">
          {[null, ...garments].map((id) => (
            <button
              key={id ?? 'all'}
              type="button"
              aria-pressed={garmentId === id}
              onClick={() => setGarmentId(id)}
              className={cn(chipClass({ selected: garmentId === id }), 'shrink-0')}
            >
              {id ? getGarment({ garmentId: id }).label : 'All garments'}
            </button>
          ))}
        </div>
      )}

      {!comparing && yours.length > 0 ? <YoursRow designs={yours} /> : null}

      {!comparing && feed.state === 'loading' ? <FeedLoading gridClass={designTileGridClass()} /> : null}
      {!comparing && feed.state === 'failed' ? (
        <FeedFailed message="The designs didn’t load. Check your connection and try again." onRetry={() => setAttempt((count) => count + 1)} />
      ) : null}
      {!comparing && feed.state === 'ready' && designs.length === 0 ? (
        <p className="font-body text-sm text-flv-muted">
          {garmentId ? 'No designs on this garment to vote on yet.' : 'No designs to vote on yet.'} {signedIn ? 'Publish one from' : 'Make the first one in'}{' '}
          <Link to={signedIn ? '/studio' : '/create'} className="underline">
            {signedIn ? 'My Studio' : 'the studio'}
          </Link>
          .
        </p>
      ) : null}

      {comparing ? null : (
        <ul className={designTileGridClass()}>
          {designs.map((design, index) => (
            <DesignTile
              key={design.slug}
              design={design}
              eager={index < 3}
              // The top picture, unless your own row is above it (`YoursRow`).
              priority={index === 0 && yours.length === 0}
              badge={
                design.needsVotes ? (
                  <span className="rounded-full bg-flv-accent px-2.5 py-1 font-body text-xs font-medium text-white">
                    Needs votes
                  </span>
                ) : null
              }
              votes={
                signedIn ? (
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
                  <VoteTally count={design.votes} pending={design.pending} />
                )
              }
            />
          ))}
        </ul>
      )}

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
