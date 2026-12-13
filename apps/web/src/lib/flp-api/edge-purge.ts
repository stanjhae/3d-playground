import { dangerouslyDeleteByTag } from '@vercel/functions'
import type { SupabaseClient } from '@supabase/supabase-js'

import { publicImageCacheTag } from './edge-cache.ts'

// Takes a publication's pictures off Vercel's edge (`edge-cache.ts`). Server
// only: `@vercel/functions` must stay out of the browser bundle, so only
// `server.ts` imports this.

/** Vercel takes at most this many tags in one purge. */
const TAGS_PER_PURGE = 16

type Purge = (tags: string[]) => Promise<void>

/** Deletes now, with no grace period in which the old picture is still served. */
const vercelPurge: Purge = (tags) => dangerouslyDeleteByTag(tags, { revalidationDeadlineSeconds: 0 })

/**
 * Removes these publications' pictures from Vercel's edge. Outside a Vercel
 * Function (dev, tests) there is no edge and this does nothing. It never
 * throws: the publication change has already happened, and a purge that
 * fails leaves the picture up for at most `PUBLIC_IMAGE_EDGE_SECONDS` (`edge-cache.ts`).
 */
export async function purgePublicImages({ slugs, purge = vercelPurge }: { slugs: readonly (string | null | undefined)[]; purge?: Purge }) {
  const tags = [...new Set(slugs.filter((slug): slug is string => Boolean(slug)))].map((slug) => publicImageCacheTag({ slug }))

  for (let start = 0; start < tags.length; start += TAGS_PER_PURGE) {
    try {
      await purge(tags.slice(start, start + TAGS_PER_PURGE))
    } catch (error) {
      console.error('flp edge purge failed', { tags: tags.length, error: error instanceof Error ? error.message : String(error) })
    }
  }
}

/** The links a design or an account has ever published under, read before they change. Empty when it can't be read. */
export async function publicationSlugs({
  admin,
  designId,
  ownerId,
}: { admin: SupabaseClient } & ({ designId: string; ownerId?: undefined } | { ownerId: string; designId?: undefined })) {
  try {
    const query = admin.from('publications').select('slug')
    const { data, error } = await (designId ? query.eq('design_id', designId) : query.eq('owner_id', ownerId!))

    return error || !data ? [] : (data as { slug: string }[]).map((row) => row.slug)
  } catch {
    return []
  }
}
