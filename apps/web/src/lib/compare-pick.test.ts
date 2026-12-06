import { describe, expect, it } from 'vitest'

import { safeReturnPath } from './auth/return-path'
import { guestPair, pendingPick, pickReturnPath } from './compare-pick'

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
  const designs = ['a', 'b', 'c', 'd', 'e'].map((slug) => ({ slug }))

  it('takes the first two, then the next two', () => {
    expect(guestPair({ designs })).toEqual({ left: { slug: 'a' }, right: { slug: 'b' } })
    expect(guestPair({ designs, round: 1 })).toEqual({ left: { slug: 'c' }, right: { slug: 'd' } })
    expect(guestPair({ designs, round: 2 })).toEqual({ left: { slug: 'e' }, right: { slug: 'a' } })
  })

  it('needs two designs', () => {
    expect(guestPair({ designs: [{ slug: 'a' }] })).toBeNull()
  })
})
