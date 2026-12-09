import { describe, expect, test } from 'vitest'

import { initialAudience, otherAudience } from './publish-audience'

describe('publish audience', () => {
  test('a first publish, or one after unpublishing, starts link-only', () => {
    expect(initialAudience({ status: null })).toBe('link')
    expect(initialAudience({ status: 'revoked' })).toBe('link')
  })

  test('a republish keeps who can find it now', () => {
    expect(initialAudience({ status: 'published' })).toBe('public')
    expect(initialAudience({ status: 'unlisted' })).toBe('link')
  })

  test('the live switch offers the other audience', () => {
    expect(otherAudience({ audience: 'link' })).toBe('public')
    expect(otherAudience({ audience: 'public' })).toBe('link')
  })
})
