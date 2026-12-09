import { describe, expect, test } from 'vitest'

import { voteSaid } from './vote-said'

describe('voteSaid', () => {
  test('thanks the voter, with the count now', () => {
    expect(voteSaid({ voted: true, count: 3 })).toBe('Voted, thanks! 3 votes.')
  })

  test('thanks a held vote too, and says in brief when it counts', () => {
    const tomorrow = new Date(Date.now() + 20 * 60 * 60 * 1000)
    expect(voteSaid({ voted: true, count: 0, countsFrom: tomorrow.toISOString() })).toMatch(/^Voted, thanks! Counts on the ranking (from tomorrow|later today)\.$/)
  })

  test('says a vote was taken back', () => {
    expect(voteSaid({ voted: false, count: 1 })).toBe('Vote taken back. 1 vote.')
  })
})
