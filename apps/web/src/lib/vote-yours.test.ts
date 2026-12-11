import { describe, expect, test } from 'vitest'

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
})
