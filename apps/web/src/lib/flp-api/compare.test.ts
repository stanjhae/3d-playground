import { describe, expect, test } from 'vitest'

import { GARMENTS } from '../garments'
import { garmentCategory } from '../landing-demo'
import { comparisonScore, garmentFamily, matchedPairs, matchupLabel, orderedPair, pickComparison, rankActive, tieLabel } from './compare'

describe('head-to-head ranking', () => {
  test('a single pick cannot outrank a longer record at the same rate', () => {
    const one = comparisonScore({ wins: 1, losses: 0 })
    const many = comparisonScore({ wins: 10, losses: 0 })

    expect(many).toBeGreaterThan(one)
    expect(comparisonScore({ wins: 0, losses: 0 })).toBe(0.5)
  })

  test('the next pair is the two least shown, newest first when the counts match', () => {
    expect(
      pickComparison({
        designs: [
          { slug: 'bbbbbbbbbbbbbbbb', impressions: 3, publishedAt: '2026-11-01T00:00:00.000Z' },
          { slug: 'aaaaaaaaaaaaaaaa', impressions: 1, publishedAt: '2026-11-02T00:00:00.000Z' },
          { slug: 'cccccccccccccccc', impressions: 1, publishedAt: '2026-11-20T00:00:00.000Z' },
        ],
      }),
    ).toEqual(['cccccccccccccccc', 'aaaaaaaaaaaaaaaa'])
    expect(pickComparison({ designs: [{ slug: 'aaaaaaaaaaaaaaaa', impressions: 0, publishedAt: '2026-11-01T00:00:00.000Z' }] })).toBeNull()
  })

  test('the next pair shares a garment, else a family, before it is the least shown two (expert review, 10 Dec)', () => {
    const at = '2026-11-01T00:00:00.000Z'
    const design = (slug: string, garmentId: string, impressions: number) => ({ slug, garmentId, impressions, publishedAt: at })

    // The least shown is a tee: it meets the other tee, not the gown seen as little.
    expect(pickComparison({ designs: [design('tee-1', 'tee', 0), design('gown', 'gown', 0), design('tee-2', 'tee', 5)] })).toEqual([
      'tee-1',
      'tee-2',
    ])
    // A lone gown waits while two tees can be compared.
    expect(pickComparison({ designs: [design('gown', 'gown', 0), design('tee-1', 'tee', 1), design('tee-2', 'tee', 2)] })).toEqual([
      'tee-1',
      'tee-2',
    ])
    // No garment in common: a dress meets the gown, its family.
    expect(pickComparison({ designs: [design('gown', 'gown', 0), design('tee', 'tee', 1), design('dress', 'dress', 2)] })).toEqual([
      'gown',
      'dress',
    ])
    // Nothing in common at all: still a pair.
    expect(pickComparison({ designs: [design('gown', 'gown', 0), design('tee', 'tee', 1)] })).toEqual(['gown', 'tee'])
  })

  test('every studio garment has the family its picker category gives it', () => {
    for (const garment of GARMENTS) {
      expect(garmentFamily({ garmentId: garment.id }), garment.id).toBe(garmentCategory({ garmentId: garment.id }))
    }
  })

  test('matched pairs use each design once', () => {
    const designs = ['a', 'b', 'c', 'd'].map((slug) => ({ slug, garmentId: 'tee' }))
    expect(matchedPairs({ designs }).map(([left, right]) => [left.slug, right.slug])).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
  })

  test('Ranking leaves off designs with no counted vote or matchup and numbers the rest among themselves', () => {
    const entry = (slug: string, votes: number, won: number, lost: number, rank: number) => ({ slug, votes, rank, tied: false, picks: { won, lost } })
    // The server's order: score first ((won + 2) / (played + 4)), then votes.
    const board = [
      entry('winner', 1, 3, 1, 1),
      entry('voted', 4, 0, 0, 2),
      entry('quiet-1', 0, 0, 0, 3),
      entry('quiet-2', 0, 0, 0, 3),
      entry('loser', 2, 1, 3, 5),
      entry('loser-twin', 2, 1, 3, 5),
    ]
    const { ranked, unranked } = rankActive({ designs: board })

    expect(ranked.map(({ slug, rank, tied }) => [slug, rank, tied])).toEqual([
      ['winner', 1, false],
      ['voted', 2, false],
      ['loser', 3, true],
      ['loser-twin', 3, true],
    ])
    expect(unranked.map(({ slug }) => slug)).toEqual(['quiet-1', 'quiet-2'])
    // A board read without records shows as it came.
    expect(rankActive({ designs: [{ slug: 'x', votes: 0, rank: 1, tied: false }] }).ranked).toHaveLength(1)
  })

  test('a ranking card says what its place rests on', () => {
    expect(matchupLabel({ picks: { won: 3, lost: 1 } })).toBe('won 3 of 4 matchups')
    expect(matchupLabel({ picks: { won: 0, lost: 1 } })).toBe('won 0 of 1 matchup')
    expect(matchupLabel({ picks: { won: 0, lost: 0 } })).toBeNull()
    expect(matchupLabel({})).toBeNull()
  })

  test('a tie is written as =3, and a pair is stored in slug order', () => {
    expect(tieLabel({ rank: 3 })).toBe('=3')
    expect(orderedPair({ left: 'bbbbbbbbbbbbbbbb', right: 'aaaaaaaaaaaaaaaa' })).toEqual({
      slugLow: 'aaaaaaaaaaaaaaaa',
      slugHigh: 'bbbbbbbbbbbbbbbb',
    })
    expect(orderedPair({ left: 'aaaaaaaaaaaaaaaa', right: 'aaaaaaaaaaaaaaaa' })).toBeNull()
  })
})
