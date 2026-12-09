import { describe, expect, test } from 'vitest'

import {
  type MatchupStateRow,
  currentMatchupCard,
  isMatchupSlug,
  matchupCardPath,
  matchupCardStoragePath,
  matchupPath,
  matchupPickLabel,
  matchupResults,
  matchupView,
  parseCreateMatchup,
  parseMatchupCard,
  parseMatchupPick,
  resultsVisible,
  slugFromMatchupPath,
} from './matchups'
import type { PublicDesign } from './publication'

const design = (slug: string): PublicDesign => ({
  slug,
  title: `Design ${slug}`,
  displayName: null,
  seq: 2,
  publishedAt: '2026-12-01T00:00:00.000Z',
  garmentId: 'tee',
  renders: { view_front: `/api/flp/public/${slug}/image?seq=2` } as PublicDesign['renders'],
  licence: 'all_rights_reserved',
})

const row = (overrides: Partial<MatchupStateRow> = {}): MatchupStateRow => ({
  slug: 'k3f9mn2p',
  slug_a: 'midnight-bloom-k3f9',
  slug_b: 'a1b2c3d4e5f60718',
  created_at: '2026-12-06T00:00:00.000Z',
  live_a: true,
  live_b: true,
  own_a: false,
  own_b: false,
  picks_a: 3,
  picks_b: 1,
  picked: null,
  card_path: null,
  card_sha256: null,
  card_seq_a: null,
  card_seq_b: null,
  seq_a: 2,
  seq_b: 5,
  ...overrides,
})

describe('matchup slugs and links', () => {
  test('a slug is 8 characters without look-alikes', () => {
    expect(isMatchupSlug('k3f9mn2p')).toBe(true)
    expect(isMatchupSlug('k3f9mn2')).toBe(false)
    expect(isMatchupSlug('k3f9mn2pq')).toBe(false)
    // i, l, o, 0 and 1 are left out, so a slug read aloud can't be mistyped.
    expect(isMatchupSlug('k3f9mn2l')).toBe(false)
    expect(isMatchupSlug('k3f9mn20')).toBe(false)
    expect(isMatchupSlug('K3F9MN2P')).toBe(false)
    expect(isMatchupSlug(null)).toBe(false)
  })

  test('the page lives at /m/<slug>', () => {
    expect(matchupPath({ slug: 'k3f9mn2p' })).toBe('/m/k3f9mn2p')
    expect(slugFromMatchupPath('/m/k3f9mn2p')).toBe('k3f9mn2p')
    expect(slugFromMatchupPath('/m/k3f9mn2p/')).toBe('k3f9mn2p')
    expect(slugFromMatchupPath('/m/nope')).toBeNull()
    expect(slugFromMatchupPath('/s/k3f9mn2p')).toBeNull()
  })

  test('the card URL changes when either design is republished', () => {
    expect(matchupCardPath({ slug: 'k3f9mn2p', seqA: 2, seqB: 5 })).toBe('/api/flp/public/matchups/k3f9mn2p/card?v=2.5')
  })

  test('the card is stored in the creator’s own folder', () => {
    expect(matchupCardStoragePath({ creatorId: 'u1', slug: 'k3f9mn2p', sha256: 'ab'.repeat(32), mimeType: 'image/jpeg' })).toBe(
      'u1/matchups/k3f9mn2p/og-abababababababab.jpg',
    )
  })
})

describe('matchup results', () => {
  test('percentages are whole and add up to 100', () => {
    expect(matchupResults({ left: 1, right: 2 })).toEqual({
      left: { count: 1, percent: 33 },
      right: { count: 2, percent: 67 },
      total: 3,
    })
    expect(matchupResults({ left: 1, right: 1 }).left.percent + matchupResults({ left: 1, right: 1 }).right.percent).toBe(100)
    expect(matchupResults({ left: 2, right: 0 })).toEqual({ left: { count: 2, percent: 100 }, right: { count: 0, percent: 0 }, total: 2 })
  })

  test('no picks is 0 and 0, not a divide by zero', () => {
    expect(matchupResults({ left: 0, right: 0 })).toEqual({ left: { count: 0, percent: 0 }, right: { count: 0, percent: 0 }, total: 0 })
  })

  test('results wait for a pick, unless the viewer can’t pick', () => {
    expect(resultsVisible({ picked: null, ended: false, ownLeft: false, ownRight: false })).toBe(false)
    expect(resultsVisible({ picked: 'left', ended: false, ownLeft: false, ownRight: false })).toBe(true)
    expect(resultsVisible({ picked: null, ended: true, ownLeft: false, ownRight: false })).toBe(true)
    expect(resultsVisible({ picked: null, ended: false, ownLeft: true, ownRight: true })).toBe(true)
    // One side of their own: they can still pick the other, so no peeking.
    expect(resultsVisible({ picked: null, ended: false, ownLeft: true, ownRight: false })).toBe(false)
  })

  test('pick labels', () => {
    expect(matchupPickLabel({ count: 1 })).toBe('1 pick')
    expect(matchupPickLabel({ count: 0 })).toBe('0 picks')
  })
})

describe('the matchup view', () => {
  const left = design('midnight-bloom-k3f9')
  const right = design('a1b2c3d4e5f60718')

  test('before a pick, the API hands over no counts', () => {
    const view = matchupView({ row: row(), left, right, signedIn: true })
    expect(view.results).toBeNull()
    expect(view.canPick).toBe(true)
    expect(view.picked).toBeNull()
    expect(JSON.stringify(view)).not.toMatch(/"count"/)
  })

  test('signed out, there is nothing to pick yet and no counts', () => {
    const view = matchupView({ row: row(), left, right, signedIn: false })
    expect(view.canPick).toBe(false)
    expect(view.results).toBeNull()
  })

  test('after a pick, the counts and the side picked', () => {
    const view = matchupView({ row: row({ picked: 'a1b2c3d4e5f60718' }), left, right, signedIn: true })
    expect(view.picked).toBe('right')
    expect(view.canPick).toBe(false)
    expect(view.results).toEqual({ left: { count: 3, percent: 75 }, right: { count: 1, percent: 25 }, total: 4 })
  })

  test('an unpublished design ends the matchup and shows the results', () => {
    const view = matchupView({ row: row({ live_b: false }), left, right: null, signedIn: true })
    expect(view.ended).toBe(true)
    expect(view.right.design).toBeNull()
    expect(view.right.slug).toBe('a1b2c3d4e5f60718')
    expect(view.canPick).toBe(false)
    expect(view.results?.total).toBe(4)
  })

  test('a design that is live but can’t be shown (a missing view) ends it too', () => {
    expect(matchupView({ row: row(), left, right: null, signedIn: true }).ended).toBe(true)
  })

  test('both designs your own: no pick, the results instead', () => {
    const view = matchupView({ row: row({ own_a: true, own_b: true }), left, right, signedIn: true })
    expect(view.canPick).toBe(false)
    expect(view.results).not.toBeNull()
  })
})

describe('the stored card', () => {
  const card = { card_path: 'u1/matchups/k3f9mn2p/og-x.jpg', card_sha256: 'ab'.repeat(32), card_seq_a: 2, card_seq_b: 5 }

  test('is used while it shows both live versions', () => {
    expect(currentMatchupCard({ row: row(card) })).toEqual({ path: card.card_path, sha256: card.card_sha256 })
  })

  test('not after either design is republished or unpublished, or with none', () => {
    expect(currentMatchupCard({ row: row({ ...card, seq_b: 6 }) })).toBeNull()
    expect(currentMatchupCard({ row: row({ ...card, live_a: false }) })).toBeNull()
    expect(currentMatchupCard({ row: row() })).toBeNull()
  })
})

describe('request bodies', () => {
  test('a matchup names two different published designs', () => {
    expect(parseCreateMatchup({ value: { left: 'midnight-bloom-k3f9', right: 'a1b2c3d4e5f60718' } })).toEqual({
      ok: true,
      left: 'midnight-bloom-k3f9',
      right: 'a1b2c3d4e5f60718',
    })
    expect(parseCreateMatchup({ value: { left: 'midnight-bloom-k3f9', right: 'midnight-bloom-k3f9' } }).ok).toBe(false)
    expect(parseCreateMatchup({ value: { left: 'not a slug', right: 'a1b2c3d4e5f60718' } }).ok).toBe(false)
    expect(parseCreateMatchup({ value: [] }).ok).toBe(false)
    expect(parseCreateMatchup({ value: null }).ok).toBe(false)
  })

  test('a pick is left or right', () => {
    expect(parseMatchupPick({ value: { side: 'left' } })).toEqual({ ok: true, side: 'left' })
    expect(parseMatchupPick({ value: { side: 'middle' } }).ok).toBe(false)
    expect(parseMatchupPick({ value: undefined }).ok).toBe(false)
  })

  test('a card is base64 data', () => {
    expect(parseMatchupCard({ value: { data: 'AAAA' } })).toEqual({ ok: true, data: 'AAAA' })
    expect(parseMatchupCard({ value: { data: '' } }).ok).toBe(false)
  })
})
