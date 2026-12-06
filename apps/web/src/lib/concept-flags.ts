import { isUpcomingGarment, type GarmentId } from './design-schema'
import { templateForGarment } from './template-manifest'

/**
 * FLP scope gate (E01 #152). Every garment with a template runs on the
 * canonical v2 document and is in the studio for everyone (real models
 * everywhere). `VITE_FLP_CONCEPT=true` still shows the remaining concept
 * pieces: the hidden house jacket and the landing's community and
 * coming-soon sections.
 */
export const CONCEPT_FEATURES = import.meta.env.VITE_FLP_CONCEPT === 'true'

/**
 * The buying questions after a vote ("What would you pay?", "Your size"),
 * off in the consumer version (collaborator feedback, 5 Dec, point 12).
 * `VITE_FLP_BUY_INTENT=true` brings them back for the pro product. The API
 * and stored answers don't change either way.
 */
export const BUY_INTENT = import.meta.env.VITE_FLP_BUY_INTENT === 'true'

/**
 * This or that (collaborator feedback, 5 Dec, point 11): put two published
 * designs head to head under a short link (`/m/:slug`), from Compare two
 * or a design's share page. Off until the owner decides;
 * `VITE_FLP_MATCHUPS=true` shows the ways in and the page. Off, `/m/:slug`
 * is a 404 and none of its code is in the build; the API answers either way.
 * The lazy imports of the matchup UI read the env var directly (see
 * `routes/m.$slug.tsx`), so the build can drop them.
 */
export const MATCHUPS = import.meta.env.VITE_FLP_MATCHUPS === 'true'

/**
 * True for garments whose design is stored as the canonical v2 document:
 * those with a template (`template-manifest.ts`).
 */
export function isCanonicalGarment({ garmentId }: { garmentId: GarmentId }) {
  return Boolean(templateForGarment({ garmentId }))
}

/** An upcoming garment needs its template first, concept build or not. */
export function showsGarmentInStudio({ garmentId }: { garmentId: GarmentId }) {
  if (isCanonicalGarment({ garmentId })) {
    return true
  }

  return CONCEPT_FEATURES && !isUpcomingGarment({ garmentId })
}
