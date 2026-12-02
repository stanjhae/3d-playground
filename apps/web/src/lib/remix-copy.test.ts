import { describe, expect, test } from 'vitest'

import { safeReturnPath } from './auth/return-path'
import { remixByline, remixCount, remixReturnPath } from './remix-copy'

describe('remix copy', () => {
  test('names the designer only when they show a public name', () => {
    expect(remixByline({ link: { slug: 'a'.repeat(16), title: 'Sunset tee', displayName: 'Ana' } })).toBe(' by Ana')
    expect(remixByline({ link: { slug: 'a'.repeat(16), title: 'Sunset tee', displayName: null } })).toBe('')
  })

  test('counts remixes in plain words', () => {
    expect(remixCount({ count: 1 })).toBe('1 remix')
    expect(remixCount({ count: 0 })).toBe('0 remixes')
    expect(remixCount({ count: 12 })).toBe('12 remixes')
  })

  test('the sign-in return path survives the return-path check', () => {
    const path = remixReturnPath({ slug: '0123456789abcdef' })
    expect(safeReturnPath({ value: path })).toBe(path)
  })
})
