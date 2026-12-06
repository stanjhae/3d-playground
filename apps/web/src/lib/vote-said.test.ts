import { describe, expect, test } from 'vitest'

import { voteSaid } from './vote-said'

describe('voteSaid', () => {
  test('says a vote counted, with the count now', () => {
    expect(voteSaid({ voted: true, count: 3 })).toBe('Vote counted. 3 votes.')
  })

  test('says a held vote counts later', () => {
    const now = new Date('2026-12-06T10:00:00Z')
    expect(voteSaid({ voted: true, count: 0, countsFrom: '2026-12-07T09:30:00Z', now })).toBe(
      'Your vote is saved. It counts once your account is a day old, in about 24 hours. 0 votes counted so far.',
    )
  })

  test('says a vote was taken back', () => {
    expect(voteSaid({ voted: false, count: 1 })).toBe('Vote taken back. 1 vote.')
  })
})
