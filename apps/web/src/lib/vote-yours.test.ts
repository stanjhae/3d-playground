import { describe, expect, test } from 'vitest'

import { rankActive } from './flp-api/compare'
import { UNRANKED_RULE, WAITING_FIRST_VOTE } from './flp-api/votes'
import { AUDIENCE_COPY } from './publish-audience'
import { YOURS_COPY, ownDesignNote } from './vote-yours'

describe('ownDesignNote', () => {
  test('a link-only design says it is not in Vote, whatever else holds', () => {
    expect(ownDesignNote({ listed: false, ready: true, votes: 0 })).toBe(YOURS_COPY.linkOnly)
    expect(ownDesignNote({ listed: false, ready: false, votes: 0 })).toBe(YOURS_COPY.linkOnly)
  })

  test('a listed design still missing a picture says it joins Vote once they are ready', () => {
    expect(ownDesignNote({ listed: true, ready: false, votes: 0 })).toBe(YOURS_COPY.notReady)
  })

  test('a listed design with no counted vote yet says when it joins Ranking', () => {
    expect(ownDesignNote({ listed: true, ready: true, votes: 0 })).toMatch(/first counted vote/)
  })

  test('a counted vote puts it in Ranking', () => {
    expect(ownDesignNote({ listed: true, ready: true, votes: 2 })).toBe(YOURS_COPY.ranked)
  })

  test('a matchup with no vote puts it in Ranking too, as Ranking itself ranks it (review of #556)', () => {
    const design = { slug: 'a', votes: 0, rank: 1, tied: false, picks: { won: 1, lost: 0 } }
    expect(rankActive({ designs: [design] }).ranked).toHaveLength(1)
    expect(ownDesignNote({ listed: true, ready: true, votes: 0, picks: { won: 0, lost: 1 } })).toBe(YOURS_COPY.ranked)
    expect(ownDesignNote({ listed: true, ready: true, votes: 0, picks: { won: 0, lost: 0 } })).toBe(YOURS_COPY.waiting)
  })

  test('every line that says when a design joins Ranking says the same', () => {
    expect(YOURS_COPY.waiting).toContain('first counted vote or matchup')
    expect(UNRANKED_RULE).toContain('first counted vote or matchup')
    expect(WAITING_FIRST_VOTE).toBe('Waiting for its first vote or matchup')
    expect(AUDIENCE_COPY.public.live).toContain('first counted vote or matchup')
  })
})
