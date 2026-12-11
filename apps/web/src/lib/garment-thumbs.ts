import { GARMENT_THUMBS } from './garment-thumbs.gen'

/**
 * A garment's baked picture (client photo 2, 11 Dec: real silhouettes in
 * the picker), from `scripts/bake-garment-thumbs.mjs`; null for a garment
 * without one, which keeps its drawn outline (`FormGlyph`).
 */
export function garmentThumbSrc({ garmentId, baked = GARMENT_THUMBS }: { garmentId: string; baked?: readonly string[] }) {
  return baked.includes(garmentId) ? `/garments/${garmentId}.webp` : null
}
