import { describe, expect, test } from 'vitest'

import { keptThumbnail, pickThumbnail, thumbnailKey } from './design-thumbnail'
import type { DesignSummary } from './flp-api/client'

const design: DesignSummary = { id: 'd1', title: 'Crest', visibility: 'published', headSeq: 3, updatedAt: '2026-11-03T10:00:00.000Z' }

describe('a card thumbnail while its key changes (tester pass 3)', () => {
  const render = { kind: 'render' as const, src: '/api/flp/public/0123456789abcdef/image?seq=3' }

  test('unpublishing keeps the picture until the new one is ready, not the placeholder', () => {
    const before = thumbnailKey({ design })
    const after = thumbnailKey({ design: { ...design, visibility: 'private' } })

    expect(after).not.toBe(before)
    expect(keptThumbnail({ loaded: { key: before, thumbnail: render }, key: after })).toEqual(render)
  })

  test('the new picture replaces it once loaded', () => {
    const still = { kind: 'still' as const, src: 'data:image/png;base64,AAAA' }
    const key = thumbnailKey({ design: { ...design, visibility: 'private' } })

    expect(keptThumbnail({ loaded: { key, thumbnail: still }, key })).toEqual(still)
  })

  test('another design’s picture is never shown, and nothing loaded is the placeholder', () => {
    const other = thumbnailKey({ design: { ...design, id: 'd2' } })

    expect(keptThumbnail({ loaded: { key: other, thumbnail: render }, key: thumbnailKey({ design }) })).toBeNull()
    expect(keptThumbnail({ loaded: null, key: thumbnailKey({ design }) })).toBeNull()
  })
})

describe('which picture a card shows (collaborator point 13)', () => {
  const published = (seq: number | null) => ({ slug: 'crest-tee-a1b2', status: 'published' as const, seq })
  const draft = (seq: number | null) => ({ seq, url: seq === null ? null : `https://storage.test/thumbs/v${seq}.webp?token=t` })

  test('the published front view, when the published version is the latest', () => {
    expect(pickThumbnail({ headSeq: 3, publication: published(3), draft: draft(3) })).toEqual({
      kind: 'render',
      src: '/api/flp/public/crest-tee-a1b2/image?seq=3',
    })
  })

  test('the stored 3D still of a draft, or of a design edited since it was published', () => {
    expect(pickThumbnail({ headSeq: 5, publication: null, draft: draft(5) })).toEqual({ kind: 'draft', src: draft(5).url })
    expect(pickThumbnail({ headSeq: 5, publication: published(3), draft: draft(5) })).toEqual({ kind: 'draft', src: draft(5).url })
    expect(pickThumbnail({ headSeq: 5, publication: { ...published(5), status: 'revoked' }, draft: draft(5) })?.kind).toBe('draft')
  })

  test('an earlier version’s 3D still beats a flat drawing until the next one is taken', () => {
    expect(pickThumbnail({ headSeq: 6, publication: null, draft: draft(4) })).toEqual({ kind: 'draft', src: draft(4).url })
  })

  test('the flat still for a design never opened since stills began, or when the stored one can’t be right', () => {
    expect(pickThumbnail({ headSeq: 2, publication: null, draft: draft(null) })).toEqual({ kind: 'still' })
    expect(pickThumbnail({ headSeq: 2, publication: null, draft: null })).toEqual({ kind: 'still' })
    // A still of a version this design doesn't have.
    expect(pickThumbnail({ headSeq: 2, publication: null, draft: draft(3) })).toEqual({ kind: 'still' })
    expect(pickThumbnail({ headSeq: 2, publication: published(1), draft: null })).toEqual({ kind: 'still' })
  })

  test('nothing saved, no picture', () => {
    expect(pickThumbnail({ headSeq: null, publication: null, draft: draft(1) })).toBeNull()
  })
})
