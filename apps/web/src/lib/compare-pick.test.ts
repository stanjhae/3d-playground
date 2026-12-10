import { describe, expect, it } from 'vitest'

import { safeReturnPath } from './auth/return-path'
import { guestPair, guestPairCount, pendingPick, pickReturnPath } from './compare-pick'

describe('pendingPick', () => {
  it('reads a whole pick', () => {
    expect(pendingPick({ search: { mode: 'compare', left: 'a-1', right: 'b_2', chosen: 'b_2' } })).toEqual({
      left: 'a-1',
      right: 'b_2',
      chosen: 'b_2',
    })
  })

  it('drops a partial, odd or self-contradicting pick', () => {
    expect(pendingPick({ search: { left: 'a', right: 'b' } })).toBeNull()
    expect(pendingPick({ search: { left: 'a', right: 'b', chosen: 'c' } })).toBeNull()
    expect(pendingPick({ search: { left: 'a', right: 'a', chosen: 'a' } })).toBeNull()
    expect(pendingPick({ search: { left: '../x', right: 'b', chosen: 'b' } })).toBeNull()
    expect(pendingPick({ search: { left: 1, right: 'b', chosen: 'b' } })).toBeNull()
  })
})

describe('pickReturnPath', () => {
  it('survives sign-in’s return-path check and reads back as the same pick', () => {
    const pick = { left: 'midnight-bold', right: 'oxblood', chosen: 'oxblood' }
    const path = pickReturnPath({ pick })

    expect(safeReturnPath({ value: path })).toBe(path)
    const search = Object.fromEntries(new URL(path, 'https://x.test').searchParams)
    expect(search.mode).toBe('compare')
    expect(pendingPick({ search })).toEqual(pick)
  })
})

describe('guestPair', () => {
  const tee = (slug: string) => ({ slug, garmentId: 'tee' })
  const slugs = (pair: { left: { slug: string }; right: { slug: string } } | null) => (pair ? [pair.left.slug, pair.right.slug] : null)

  it('takes the feed in order, a pair at a time, and comes round again', () => {
    const designs = ['a', 'b', 'c', 'd', 'e'].map(tee)

    expect(slugs(guestPair({ designs }))).toEqual(['a', 'b'])
    expect(slugs(guestPair({ designs, round: 1 }))).toEqual(['c', 'd'])
    expect(slugs(guestPair({ designs, round: 2 }))).toEqual(['a', 'b'])
    expect(guestPairCount({ designs })).toBe(2)
  })

  it('pairs a tee with a tee, not with the gown between them (expert review, 10 Dec)', () => {
    const designs = [tee('a'), { slug: 'gown', garmentId: 'gown' }, tee('b'), { slug: 'dress', garmentId: 'dress' }]

    expect(slugs(guestPair({ designs }))).toEqual(['a', 'b'])
    // The gown and the dress share a family, so they come next.
    expect(slugs(guestPair({ designs, round: 1 }))).toEqual(['gown', 'dress'])
  })

  it('falls back to any two when no two share a garment or family', () => {
    expect(slugs(guestPair({ designs: [tee('a'), { slug: 'gown', garmentId: 'gown' }] }))).toEqual(['a', 'gown'])
  })

  it('needs two designs', () => {
    expect(guestPair({ designs: [tee('a')] })).toBeNull()
    expect(guestPair({ designs: [tee('a'), tee('a')] })).toBeNull()
  })
})
