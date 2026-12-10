import { describe, expect, test } from 'vitest'

import { describeEvent, designFromHash, designHash, designPath, feedPath, hiddenByLabel, operatorHid, searchFromHash, searchHash } from './explore-view.ts'
import { FEED_KINDS } from './server/explore-shared.ts'

const ID = '11111111-1111-4111-8111-111111111111'

describe('360° view helpers', () => {
  test('design links in the hash, by id or by link', () => {
    expect(designHash(ID)).toBe(`#design/${ID}`)
    expect(designFromHash(`#design/${ID}`)).toEqual({ id: ID })
    expect(designFromHash('#design/red-tee-ab12')).toEqual({ slug: 'red-tee-ab12' })
    expect(designFromHash('#design/<script>')).toBeNull()
    expect(designFromHash('#designs')).toBeNull()
    expect(designPath({ id: ID })).toBe(`/api/design?id=${ID}`)
    expect(designPath({ slug: 'red-tee-ab12' })).toBe('/api/design?slug=red-tee-ab12')
  })

  test('search in the hash survives any text', () => {
    expect(searchFromHash(searchHash('  ann@example.com '))).toBe('ann@example.com')
    expect(searchFromHash(searchHash('50% off & #1'))).toBe('50% off & #1')
    expect(searchFromHash('#search/%E0%A4%A')).toBeNull()
    expect(searchFromHash('#search/')).toBeNull()
    expect(searchFromHash(`#search/${'x'.repeat(300)}`)).toHaveLength(200)
    expect(searchFromHash('#users')).toBeNull()
  })

  test('every feed kind reads as a sentence', () => {
    for (const kind of FEED_KINDS) {
      expect(describeEvent({ kind, detail: {} }).verb, kind).toBeTruthy()
    }
  })

  test('feed events carry what matters after the title', () => {
    expect(describeEvent({ kind: 'vote', detail: {} })).toEqual({ verb: 'voted for', subject: true, note: null })
    expect(describeEvent({ kind: 'comment', detail: { body: 'Love it', hidden: true } }).note).toBe('(hidden) “Love it”')
    expect(describeEvent({ kind: 'report', detail: { reason: 'spam', status: 'open', onComment: true } })).toMatchObject({ verb: 'reported a comment on', note: 'spam · open' })
    expect(describeEvent({ kind: 'unpublish', detail: { by: 'owner' } }).note).toBeNull()
    expect(describeEvent({ kind: 'unpublish', detail: { by: 'admin: boss@example.com' } })).toEqual({ verb: 'Taken off the board:', subject: true, note: 'by admin: boss@example.com' })
    expect(describeEvent({ kind: 'ai', detail: { model: 'claude-haiku-5-5', outcome: 'answered', costMicros: 4600 } }).note).toBe('claude-haiku-5-5 · answered · $0.005')
    expect(describeEvent({ kind: 'upload', detail: { mime: 'image/png', bytes: 2048, status: 'rejected' } }).note).toBe('image/png · 2.0 KB · rejected')
    expect(describeEvent({ kind: 'feedback', detail: { rating: 2, message: 'Slow', route: '/create' } }).note).toBe('2/5 · “Slow” · /create')
    expect(describeEvent({ kind: 'deletion', detail: { what: 'account', by: 'operator' } })).toMatchObject({ verb: 'An account was deleted', note: 'by an operator' })
    expect(describeEvent({ kind: 'publish', detail: { status: 'unlisted' } }).verb).toBe('shared by link only')
    expect(describeEvent({ kind: 'admin', detail: { action: 'hold', targetType: 'design', targetId: ID } })).toEqual({ verb: 'took a design down and held it:', subject: true, note: null })
    expect(describeEvent({ kind: 'admin', detail: { action: 'comment_hide', targetType: 'comment', targetId: ID } })).toEqual({ verb: 'hid a comment', subject: false, note: ID })
  })

  test('feed paths', () => {
    expect(feedPath({ kinds: [], before: null })).toBe('/api/feed')
    expect(feedPath({ kinds: ['vote', 'comment'], before: '2026-12-10T00:00:00.000Z' })).toBe('/api/feed?kinds=vote%2Ccomment&before=2026-12-10T00%3A00%3A00.000Z')
  })

  test('who hid a comment, and whether an admin may show it again', () => {
    expect(hiddenByLabel('author')).toBe('its author')
    expect(hiddenByLabel('owner')).toBe('the design’s owner')
    expect(hiddenByLabel('operator: admin: boss@example.com')).toBe('admin: boss@example.com')
    expect(hiddenByLabel(null)).toBeNull()
    expect(operatorHid('operator: admin: boss@example.com')).toBe(true)
    expect(operatorHid('author')).toBe(false)
    expect(operatorHid(null)).toBe(false)
  })
})
