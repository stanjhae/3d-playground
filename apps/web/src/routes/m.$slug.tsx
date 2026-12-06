import { createFileRoute, notFound } from '@tanstack/react-router'
import { Suspense, lazy } from 'react'

import { MATCHUPS } from '../lib/concept-flags'
import { isMatchupSlug } from '../lib/flp-api/matchups'

/**
 * This or that: two published designs head to head under a short link
 * (`MatchupPage`). Public, like a share page; picking needs an account.
 * On Vercel, `api/og-matchup.ts` serves this page's shell with the
 * matchup's own link preview.
 *
 * Only in a build with `VITE_FLP_MATCHUPS=true`: without it the page is a
 * 404 and its code is left out of the build altogether (the all-JS budget).
 */
// A dynamic import, so a build without the flag drops the page and everything it pulls in.
// `MATCHUPS` (concept-flags.ts), written out: only the literal env read is folded at build time, so a
// build without the flag emits no matchup chunks at all (the all-JS budget).
const MatchupPage = import.meta.env.VITE_FLP_MATCHUPS === 'true' ? lazy(() => import('../components/vote/MatchupPage').then((module) => ({ default: module.MatchupPage }))) : null

export const Route = createFileRoute('/m/$slug')({
  validateSearch: (search: Record<string, unknown>): { made?: boolean } =>
    search.made === true || search.made === 'true' || search.made === '1' ? { made: true } : {},
  beforeLoad: ({ params }) => {
    if (!MATCHUPS || !isMatchupSlug(params.slug)) {
      throw notFound()
    }
  },
  component: MatchupRoute,
})

function MatchupRoute() {
  const { slug } = Route.useParams()
  const { made } = Route.useSearch()
  return MatchupPage ? (
    <Suspense fallback={null}>
      <MatchupPage slug={slug} made={made === true} />
    </Suspense>
  ) : null
}
