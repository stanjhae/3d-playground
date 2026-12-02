import { type FlpResult, call, publicRead } from './client.ts'
import type { ColourwayPickView } from './colourway-picks.ts'

/**
 * Browser calls for the favourite colourway. Kept apart from
 * `colourway-picks.ts`, which the API server loads: `client.ts` reads the
 * browser's Supabase settings on import.
 */
const pickPath = ({ slug }: { slug: string }) => `public/${encodeURIComponent(slug)}/colourway`

export function getColourwayPicks({ slug, fetchImpl }: { slug: string; fetchImpl?: typeof fetch }): Promise<FlpResult<ColourwayPickView>> {
  return publicRead<ColourwayPickView>({
    path: pickPath({ slug }),
    fetchImpl,
    notFound: 'This design is not available',
    failed: 'Colourway picks could not load',
  })
}

export function pickColourway({ slug, colourwayId, fetchImpl }: { slug: string; colourwayId: string; fetchImpl?: typeof fetch }) {
  return call<ColourwayPickView>({ path: pickPath({ slug }), method: 'POST', body: { colourwayId }, fetchImpl })
}

export function unpickColourway({ slug, fetchImpl }: { slug: string; fetchImpl?: typeof fetch }) {
  return call<ColourwayPickView>({ path: pickPath({ slug }), method: 'DELETE', fetchImpl })
}
