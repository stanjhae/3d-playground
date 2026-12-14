// Caching a listed design's pictures on Vercel's edge (docs/decisions.md,
// 13 Dec). Pure helpers, safe in the browser bundle; the purge itself is
// `edge-purge.ts`, server only.

/**
 * Vercel's edge keeps a listed design's tile pictures for this long, and no
 * longer (docs/decisions.md, 13 Dec). It is the worst case after a design
 * stops being public when nothing purges it: an operator takedown, a purge
 * that failed, or a picture fetched while the unpublish was committing.
 * There is no stale-while-revalidate, so an expired copy is never served.
 */
export const PUBLIC_IMAGE_EDGE_SECONDS = 300

/**
 * Headers for a listed design's picture. The browser may not reuse it
 * without asking again (`max-age=0`), so a viewer's own device keeps no
 * usable copy; only Vercel's edge holds it, for `PUBLIC_IMAGE_EDGE_SECONDS`,
 * tagged by slug so publishing, unpublishing or deleting purges it at once.
 * `Vercel-CDN-Cache-Control` is read by Vercel alone and never sent on.
 */
export function publicImageEdgeHeaders({ slug }: { slug: string }) {
  return {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Vercel-CDN-Cache-Control': `max-age=${PUBLIC_IMAGE_EDGE_SECONDS}`,
    'Vercel-Cache-Tag': publicImageCacheTag({ slug }),
  }
}

/** One tag per publication: every view and version of its pictures. */
export function publicImageCacheTag({ slug }: { slug: string }) {
  return `flp-public-image-${slug}`
}
