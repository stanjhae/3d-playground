import { Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'

import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import { COMMUNITY, getFollowingBoard } from '../../lib/community'
import { BOARD_WINDOWS, type BoardWindow } from '../../lib/flp-api/contract'
import { getBoard } from '../../lib/flp-api/public-read'
import type { BoardEntry } from '../../lib/flp-api/publication'
import { matchupLabel, rankActive, tieLabel } from '../../lib/flp-api/compare'
import { RANK_RULE, TIE_RULE, UNRANKED_RULE, VOTE_RULE, WAITING_FIRST_VOTE } from '../../lib/flp-api/votes'
import { BOARD_WINDOW_LABEL } from '../../lib/board-view'
import { getGarment } from '../../lib/garments'
import { VoteTally } from '../share/VoteTally'
import { chipClass } from '../ui/Button'
import { FeedFailed, FeedLoading } from './FeedStates'
import { DesignTile, designTileGridClass, listingPageClass } from './DesignTile'
import { HowVotesCount } from './HowVotesCount'

type Load = { state: 'loading' } | { state: 'ready'; designs: BoardEntry[] } | { state: 'failed' }

/**
 * Ranking (V2): every published design, ranked by head-to-head picks and
 * then counted votes this week, this month or of all time (RANK_RULE), and
 * within one garment when filtered. Each card opens the design's share
 * page. Finding designs to vote on is Vote (/vote).
 */
export function PublicationBoard() {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  // Bumped by "Try again" after a failed read.
  const [attempt, setAttempt] = useState(0)
  const [garmentId, setGarmentId] = useState<string | null>(null)
  const [chosen, setSort] = useState<'top' | 'following'>('top')
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  // Following needs a session: signed out (even mid-visit), it's Rankings again.
  const sort = chosen === 'following' && !(COMMUNITY && signedIn) ? 'top' : chosen
  const following = sort === 'following'
  const [window, setWindow] = useState<BoardWindow>('all')
  // Every garment seen on the board, so the filter keeps its chips while filtered.
  const [garments, setGarments] = useState<string[]>([])
  const shownWindow = following ? 'all' : window

  useEffect(() => {
    let cancelled = false
    setLoad({ state: 'loading' })

    const read = following
      ? getFollowingBoard().then((result) => (result.ok ? { ok: true as const, data: result.data.designs } : { ok: false as const }))
      : getBoard({ window: shownWindow, garmentId })

    void read.then((result) => {
      if (cancelled) return
      setLoad(result.ok ? { state: 'ready', designs: result.data } : { state: 'failed' })

      if (result.ok && !following) {
        setGarments((known) => [...new Set([...known, ...result.data.map((design) => design.garmentId)])])
      }
    })

    return () => {
      cancelled = true
    }
  }, [shownWindow, garmentId, following, attempt])

  const tabs = [
    { id: 'top', label: 'Rankings', hint: 'Head-to-head picks first, then votes' },
    ...(COMMUNITY && signedIn ? [{ id: 'following', label: 'Following', hint: 'Designers you follow, newest first' } as const] : []),
  ] as const

  // The server ranks (ties share a place); a design with no counted vote or
  // matchup yet is listed below, waiting for its first vote, instead of as
  // "=5 Tied" (beginner audit, 10 Dec). Following is newest first, all of it.
  const { ranked, unranked } = useMemo(
    () => (load.state !== 'ready' ? { ranked: [], unranked: [] } : following ? { ranked: load.designs, unranked: [] } : rankActive({ designs: load.designs })),
    [load, following],
  )
  const designs = ranked

  return (
    <section className={cn(listingPageClass(), 'gap-3 pt-4 pb-12 sm:gap-4 sm:pt-8')}>
      <header className="flex flex-col gap-1">
        <p className="hidden font-body text-xs tracking-[0.16em] text-flv-muted uppercase sm:block">Fashion Leader Vote</p>
        <h1 className="font-display text-3xl sm:text-4xl">Ranking</h1>
        <p className="font-body text-sm text-flv-muted">
          The top designs, ranked by head-to-head picks first, then by votes. New designs that need votes are on{' '}
          <Link to="/vote" search={{}} className="underline">
            Vote
          </Link>
          .
        </p>
        <HowVotesCount>
          <li data-testid="rank-rule">{RANK_RULE}</li>
          <li>{VOTE_RULE}</li>
          <li data-testid="tie-rule">{TIE_RULE}</li>
          <li>{UNRANKED_RULE}</li>
        </HowVotesCount>
      </header>

      {/* One tab is no choice: the bar shows only once Following joins Rankings (visual audit, 6 Dec). */}
      {tabs.length > 1 ? (
        <div role="tablist" aria-label="Board order" className="flex gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={sort === tab.id}
              title={tab.hint}
              onClick={() => setSort(tab.id)}
              className={cn('min-h-11 border-b-2 px-3 font-body text-sm', {
                'border-flv-accent font-medium text-flv-accent': sort === tab.id,
                'border-transparent text-flv-muted hover:text-flv-accent': sort !== tab.id,
              })}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}

      {sort === 'top' ? (
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="group" aria-label="Ranking period">
          {BOARD_WINDOWS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={window === id}
              onClick={() => setWindow(id)}
              className={cn(chipClass({ selected: window === id }), 'shrink-0')}
            >
              {BOARD_WINDOW_LABEL[id]}
            </button>
          ))}
        </div>
      ) : null}

      {garments.length > 0 && !following ? (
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
      ) : null}

      {load.state === 'loading' ? <FeedLoading gridClass={designTileGridClass()} /> : null}
      {load.state === 'failed' ? (
        <FeedFailed message="The ranking didn’t load. Check your connection and try again." onRetry={() => setAttempt((count) => count + 1)} />
      ) : null}
      {load.state === 'ready' && designs.length === 0 && following ? (
        <p className="font-body text-sm text-flv-muted">
          Nothing here yet. Follow designers from their profile pages to see their new designs here. Find them on{' '}
          <Link to="/vote" className="text-flv-ink underline underline-offset-2">
            Vote
          </Link>{' '}
          or in the rankings: their name on a design opens their profile.
        </p>
      ) : null}
      {load.state === 'ready' && designs.length === 0 && unranked.length === 0 && !following && (garmentId || shownWindow !== 'all') ? (
        <p className="font-body text-sm text-flv-muted">No designs here for this {garmentId ? 'garment' : 'period'} yet.</p>
      ) : null}
      {load.state === 'ready' && designs.length === 0 && unranked.length === 0 && !following && !garmentId && shownWindow === 'all' ? (
        <p className="font-body text-sm text-flv-muted">
          Nothing is published yet. {signedIn ? 'Publish a design from' : 'Make a design in'}{' '}
          <Link to={signedIn ? '/studio' : '/create'} className="underline">
            {signedIn ? 'My Studio' : 'the studio'}
          </Link>{' '}
          to put it here.
        </p>
      ) : null}

      <ul className={designTileGridClass()}>
        {designs.map((design, index) => (
          <DesignTile
            key={design.slug}
            design={design}
            eager={index < 3}
            priority={index === 0}
            badge={
              following ? null : (
                // One neutral marker; a tie reads "=2 tied", the rule on hover.
                <span
                  aria-label={design.tied ? `Tied for rank ${design.rank}` : `Rank ${design.rank}`}
                  title={design.tied ? TIE_RULE : undefined}
                  className={cn('rounded-full px-2.5 py-1 font-body text-xs font-medium', {
                    'bg-flv-ink text-white': !design.tied,
                    'border border-flv-line bg-white/95 text-flv-ink': design.tied,
                  })}
                >
                  {design.tied ? `${tieLabel({ rank: design.rank })} tied` : `#${design.rank}`}
                </span>
              )
            }
            votes={
              // What the place rests on, beside the votes: "1 vote · won 3 of 4 matchups" (beginner audit, 10 Dec).
              <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
                <VoteTally
                  count={design.votes}
                  pending={design.pending}
                  suffix={sort === 'top' && shownWindow !== 'all' ? ` ${BOARD_WINDOW_LABEL[shownWindow].toLowerCase()}` : ''}
                />
                {!following && matchupLabel({ picks: design.picks }) ? (
                  <span data-testid="matchup-record">· {matchupLabel({ picks: design.picks })}</span>
                ) : null}
              </span>
            }
          />
        ))}
      </ul>

      {/*
        Unranked designs are listed at the foot, not only counted, so a
        newly published design can be found here (client clip 15, 11 Dec).
      */}
      {load.state === 'ready' && unranked.length > 0 ? (
        <section aria-labelledby="unranked-heading" data-testid="unranked" className="flex flex-col gap-3 pt-4">
          <div className="flex flex-col gap-1">
            <h2 id="unranked-heading" className="font-display text-2xl">
              {WAITING_FIRST_VOTE}
            </h2>
            <p data-testid="unranked-note" className="font-body text-sm text-flv-muted">
              {unranked.length === 1 ? 'This design isn’t' : `These ${unranked.length} designs aren’t`} ranked yet. {UNRANKED_RULE} Vote for{' '}
              {unranked.length === 1 ? 'it' : 'them'} on{' '}
              <Link to="/vote" search={{}} className="text-flv-ink underline underline-offset-2 hover:text-flv-accent">
                Vote
              </Link>
              .
            </p>
          </div>
          <ul className={designTileGridClass()}>
            {unranked.map((design) => (
              <DesignTile
                key={design.slug}
                design={design}
                votes={
                  <span data-testid="waiting-first-vote" className="font-body text-sm text-flv-muted">
                    {WAITING_FIRST_VOTE}
                  </span>
                }
              />
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  )
}
