import { createFileRoute } from '@tanstack/react-router'
import { Suspense, lazy } from 'react'

import { NotInAlpha } from '../components/ui/NotInAlpha'
import { AUTH_REQUIRED } from '../lib/auth/supabase-client'

// The look page, its 3D stage and the editor store (about 750 KiB of code)
// load only where the page shows: where sign-in is required it is "Not part
// of this alpha", which needs none of them (beta audit P2-6).
const LookPage = lazy(() => import('../components/look/LookPage'))

export const Route = createFileRoute('/look/$lookId')({
  // The guest board is retired where sign-in is required (F09 #144).
  component: AUTH_REQUIRED ? NotInAlpha : LookRoute,
})

function LookRoute() {
  const { lookId } = Route.useParams()

  return (
    <Suspense fallback={null}>
      <LookPage lookId={lookId} />
    </Suspense>
  )
}
