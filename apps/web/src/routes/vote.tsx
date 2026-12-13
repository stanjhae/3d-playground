import { createFileRoute } from '@tanstack/react-router'
import { Suspense, lazy } from 'react'

import { VoteFeed } from '../components/vote/VoteFeed'
import { waitForSession } from '../lib/auth/session-store'
import { AUTH_REQUIRED, getSupabaseClient } from '../lib/auth/supabase-client'
import { prefetchVoteFeed } from '../lib/vote-feed-prefetch'
import { pendingPick, type ComparePick } from '../lib/compare-pick'

// The guest board (sample looks, with three.js behind their recipes) loads
// only in guest builds. Imported here directly, it put 68 KiB of three.js in
// front of the feed's first pictures on every Vote visit.
const GuestBoard = lazy(() => import('../components/vote/GuestBoard').then((module) => ({ default: module.GuestBoard })))

export const Route = createFileRoute('/vote')({
  validateSearch: (search: Record<string, unknown>): { entered?: string; mode?: 'compare' } & Partial<ComparePick> => ({
    ...(typeof search.entered === 'string' && search.entered.length > 0 ? { entered: search.entered } : {}),
    ...(search.mode === 'compare' ? { mode: 'compare' as const } : {}),
    // A pick made signed out, back from sign-in to be recorded (compare-pick.ts).
    ...(search.mode === 'compare' ? (pendingPick({ search }) ?? {}) : {}),
  }),
  // The feed's first page starts with the page's code, not after it (vote-feed-prefetch.ts).
  loader: ({ location }) => {
    if (AUTH_REQUIRED && (location.search as { mode?: string }).mode !== 'compare') {
      void waitForSession({ client: getSupabaseClient() }).then(() => prefetchVoteFeed())
    }
  },
  // Where sign-in is required, Vote is the discover feed: designs that need
  // votes first, each with its own Vote button. The rankings are on
  // /ranking. Guest builds keep the read-only sample board.
  component: AUTH_REQUIRED ? VoteFeed : GuestVote,
})

function GuestVote() {
  const { entered } = Route.useSearch()
  return (
    <Suspense fallback={null}>
      <GuestBoard entered={entered} />
    </Suspense>
  )
}
