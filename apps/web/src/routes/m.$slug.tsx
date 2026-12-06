import { createFileRoute, notFound } from '@tanstack/react-router'

import { MatchupPage } from '../components/vote/MatchupPage'
import { isMatchupSlug } from '../lib/flp-api/matchups'

/**
 * This or that: two published designs head to head under a short link
 * (`MatchupPage`). Public, like a share page; picking needs an account.
 * On Vercel, `api/og-matchup.ts` serves this page's shell with the
 * matchup's own link preview.
 */
export const Route = createFileRoute('/m/$slug')({
  validateSearch: (search: Record<string, unknown>): { made?: boolean } =>
    search.made === true || search.made === 'true' || search.made === '1' ? { made: true } : {},
  beforeLoad: ({ params }) => {
    if (!isMatchupSlug(params.slug)) {
      throw notFound()
    }
  },
  component: MatchupRoute,
})

function MatchupRoute() {
  const { slug } = Route.useParams()
  const { made } = Route.useSearch()
  return <MatchupPage slug={slug} made={made === true} />
}
