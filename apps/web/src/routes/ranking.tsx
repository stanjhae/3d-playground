import { createFileRoute } from '@tanstack/react-router'
import { Suspense, lazy } from 'react'

import { PublicationBoard } from '../components/vote/PublicationBoard'
import { AUTH_REQUIRED } from '../lib/auth/supabase-client'

// Guest builds only; it brings three.js with it (see vote.tsx).
const GuestBoard = lazy(() => import('../components/vote/GuestBoard').then((module) => ({ default: module.GuestBoard })))

export const Route = createFileRoute('/ranking')({
  // Where sign-in is required the board ranks published designs by counted
  // votes, by period and garment (V2). Guest builds keep the sample board.
  component: AUTH_REQUIRED
    ? PublicationBoard
    : () => (
        <Suspense fallback={null}>
          <GuestBoard />
        </Suspense>
      ),
})
