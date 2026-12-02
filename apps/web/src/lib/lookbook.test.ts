import { describe, expect, test } from 'vitest'

import { type ProfileDesign, orderLookbook } from './lookbook'

function design(slug: string, publishedAt: string, votes: number): ProfileDesign {
  return { slug, title: slug, garmentId: 'tee', votes, publishedAt, image: `/api/flp/public/${slug}/image` }
}

const DESIGNS = [
  design('old-loved-aaaa', '2026-11-01T00:00:00.000Z', 9),
  design('new-quiet-bbbb', '2026-12-01T00:00:00.000Z', 0),
  design('mid-loved-cccc', '2026-11-15T00:00:00.000Z', 9),
]

describe('the lookbook', () => {
  test('newest first', () => {
    expect(orderLookbook({ designs: DESIGNS, order: 'newest' }).map((d) => d.slug)).toEqual([
      'new-quiet-bbbb',
      'mid-loved-cccc',
      'old-loved-aaaa',
    ])
  })

  test('most voted first, newest first within a tie', () => {
    expect(orderLookbook({ designs: DESIGNS, order: 'votes' }).map((d) => d.slug)).toEqual([
      'mid-loved-cccc',
      'old-loved-aaaa',
      'new-quiet-bbbb',
    ])
  })

  test('leaves the profile as it was', () => {
    orderLookbook({ designs: DESIGNS, order: 'votes' })
    expect(DESIGNS[0]!.slug).toBe('old-loved-aaaa')
  })
})
