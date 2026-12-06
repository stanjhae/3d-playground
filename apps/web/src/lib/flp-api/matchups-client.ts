import { type FlpResult, call, publicRead } from './client.ts'
import type { MatchupSideKey, MatchupView } from './matchups.ts'

/**
 * Browser calls for this or that (`matchups.ts`). Kept apart from it, which
 * the API server loads: `client.ts` reads the browser's Supabase settings
 * on import.
 */
const matchupsPath = 'public/matchups'

export function createMatchup({ left, right, fetchImpl }: { left: string; right: string; fetchImpl?: typeof fetch }) {
  return call<{ slug: string }>({ path: matchupsPath, method: 'POST', body: { left, right }, fetchImpl })
}

export function getMatchup({ slug, fetchImpl }: { slug: string; fetchImpl?: typeof fetch }): Promise<FlpResult<MatchupView>> {
  return publicRead<MatchupView>({
    path: `${matchupsPath}/${encodeURIComponent(slug)}`,
    fetchImpl,
    notFound: 'This matchup isn’t available',
    failed: 'This matchup could not load',
  })
}

export function pickMatchup({ slug, side, fetchImpl }: { slug: string; side: MatchupSideKey; fetchImpl?: typeof fetch }) {
  return call<MatchupView>({ path: `${matchupsPath}/${encodeURIComponent(slug)}/pick`, method: 'POST', body: { side }, fetchImpl })
}

export function uploadMatchupCard({ slug, data, fetchImpl }: { slug: string; data: string; fetchImpl?: typeof fetch }) {
  return call<{ seqA: number; seqB: number }>({ path: `${matchupsPath}/${encodeURIComponent(slug)}/card`, method: 'POST', body: { data }, fetchImpl })
}
