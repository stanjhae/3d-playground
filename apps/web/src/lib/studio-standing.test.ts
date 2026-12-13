import { describe, expect, test } from 'vitest'

import { ordinal, standingLabel, standingLine, standingsFromBoard } from './studio-standing'

describe('studio standing', () => {
  test('says a place as people do', () => {
    expect([1, 2, 3, 4, 5, 10, 11, 12, 13, 21, 22, 23, 101, 111, 112].map((rank) => ordinal({ rank }))).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '5th',
      '10th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
      '112th',
    ])
  })

  test('says a tie in words, not "=5" (beta audit, 10 Dec)', () => {
    expect(standingLabel({ rank: 5, tied: true })).toBe('Tied 5th')
    expect(standingLabel({ rank: 5, tied: false })).toBe('5th')
    expect(standingLabel({ rank: 1, tied: false })).toBe('1st')
  })
})

describe('a My Studio card’s place, by Ranking’s rule (beta check, 13 Dec)', () => {
  const row = (slug: string, votes: number, extra: { rank?: number; tied?: boolean; pending?: number; picks?: { won: number; lost: number } } = {}) => ({
    slug,
    votes,
    rank: extra.rank ?? 1,
    tied: extra.tied ?? false,
    pending: extra.pending ?? 0,
    ...(extra.picks ? { picks: extra.picks } : {}),
  })
  // The server numbers every design, the vote-less ones tied at the bottom.
  const board = [
    row('voted', 3, { rank: 1, picks: { won: 0, lost: 0 } }),
    row('one-vote', 1, { rank: 2, picks: { won: 0, lost: 0 } }),
    row('fresh', 0, { rank: 3, tied: true, picks: { won: 0, lost: 0 } }),
    row('held', 0, { rank: 3, tied: true, pending: 2, picks: { won: 0, lost: 0 } }),
    row('lost-a-matchup', 0, { rank: 3, tied: true, picks: { won: 0, lost: 1 } }),
  ]
  const standings = standingsFromBoard({ board })
  const line = (slug: string, visibility = 'published') => standingLine({ visibility, standing: standings.get(slug) })

  test('no votes and no matchups: waiting, with no place (it read "Tied 4th · 0 votes")', () => {
    expect(standings.get('fresh')).toEqual({ rank: null, tied: false, votes: 0, pending: 0 })
    expect(line('fresh')).toBe('Waiting for its first vote or matchup')
  })

  test('held votes only (accounts under a day old): still waiting, the held votes kept for the tally', () => {
    expect(standings.get('held')).toEqual({ rank: null, tied: false, votes: 0, pending: 2 })
    expect(line('held')).toBe('Waiting for its first vote or matchup')
  })

  test('a matchup with no votes: ranked, as on Ranking', () => {
    expect(standings.get('lost-a-matchup')?.rank).not.toBeNull()
    expect(line('lost-a-matchup')).toMatch(/^\d+(st|nd|rd|th)$/)
  })

  test('one counted vote: a place, numbered among the ranked only', () => {
    expect(line('voted')).toBe('1st')
    expect(line('one-vote')).toBe('2nd')
  })

  test('the vote-less are never tied for a place', () => {
    const solo = standingsFromBoard({ board: [row('a', 0, { rank: 1, tied: true, picks: { won: 0, lost: 0 } }), row('b', 0, { rank: 1, tied: true, picks: { won: 0, lost: 0 } })] })
    expect([...solo.values()].map((each) => each.rank)).toEqual([null, null])
  })

  test('an older server with no matchup records: votes alone decide, as Ranking’s rule', () => {
    const old = standingsFromBoard({ board: [row('a', 2, { rank: 1 }), row('b', 0, { rank: 2 })] })
    expect(old.get('a')).toMatchObject({ rank: 1 })
    expect(old.get('b')).toMatchObject({ rank: null })
  })

  test('link-only or private: no place at all, it can’t be ranked', () => {
    expect(line('voted', 'unlisted')).toBeNull()
    expect(line('voted', 'private')).toBeNull()
    expect(standingLine({ visibility: 'published', standing: undefined })).toBeNull()
  })
})
