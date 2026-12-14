import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, test, vi } from 'vitest'

const deleted = vi.hoisted(() => [] as Array<{ tags: string[]; options: unknown }>)

vi.mock('@vercel/functions', () => ({
  dangerouslyDeleteByTag: async (tags: string[], options: unknown) => {
    deleted.push({ tags, options })
  },
}))

import { PUBLIC_IMAGE_EDGE_SECONDS, publicImageCacheTag, publicImageEdgeHeaders } from './edge-cache'
import { publicationSlugs, purgePublicImages } from './edge-purge'

afterEach(() => {
  deleted.length = 0
  vi.restoreAllMocks()
})

/** Just enough of a Supabase client: `publications` slugs. */
function admin({ slugs = ['tee-abcd'], readFails = false } = {}) {
  const eq = vi.fn(async () => (readFails ? { data: null, error: { message: 'down' } } : { data: slugs.map((slug) => ({ slug })), error: null }))
  return { eq, client: { from: () => ({ select: () => ({ eq }) }) } as unknown as SupabaseClient }
}

describe('public pictures on Vercel’s edge (unpublishing purges: link-only.integration.test.ts)', () => {
  test('the edge keeps a listed picture five minutes at most, with no stale copy, and the browser none', () => {
    expect(PUBLIC_IMAGE_EDGE_SECONDS).toBe(300)
    expect(publicImageEdgeHeaders({ slug: 'tee-abcd' })).toEqual({
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Vercel-CDN-Cache-Control': 'max-age=300',
      'Vercel-Cache-Tag': 'flp-public-image-tee-abcd',
    })
  })

  test('a purge deletes at once (no grace period), once per link, in batches Vercel accepts', async () => {
    const slugs = Array.from({ length: 20 }, (_, index) => `tee-${index}`)
    await purgePublicImages({ slugs: [...slugs, 'tee-0', null, undefined] })

    expect(deleted.map((call) => call.tags.length)).toEqual([16, 4])
    expect(deleted.flatMap((call) => call.tags)).toEqual(slugs.map((slug) => publicImageCacheTag({ slug })))
    expect(deleted.every((call) => (call.options as { revalidationDeadlineSeconds: number }).revalidationDeadlineSeconds === 0)).toBe(true)
  })

  test('nothing to purge makes no call', async () => {
    await purgePublicImages({ slugs: [] })
    expect(deleted).toEqual([])
  })

  test('a failed purge is logged, not thrown: the unpublish has already happened', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const purge = vi.fn(async () => {
      throw new Error('429')
    })

    await expect(purgePublicImages({ slugs: ['tee-abcd'], purge })).resolves.toBeUndefined()
    expect(purge).toHaveBeenCalledOnce()
    expect(logged).toHaveBeenCalledWith('flp edge purge failed', { tags: 1, error: '429' })
  })

  test('slugs are read by design or by owner; a failed read is none', async () => {
    const byDesign = admin({ slugs: ['a', 'b'] })
    expect(await publicationSlugs({ admin: byDesign.client, designId: 'd1' })).toEqual(['a', 'b'])
    expect(byDesign.eq).toHaveBeenCalledWith('design_id', 'd1')

    const byOwner = admin({ slugs: ['c'] })
    expect(await publicationSlugs({ admin: byOwner.client, ownerId: 'o1' })).toEqual(['c'])
    expect(byOwner.eq).toHaveBeenCalledWith('owner_id', 'o1')

    expect(await publicationSlugs({ admin: admin({ readFails: true }).client, designId: 'd1' })).toEqual([])
  })
})
