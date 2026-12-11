import { describe, expect, test } from 'vitest'

import { FEEDBACK_TOPICS, MESSAGE_MAX, feedbackRow, sendFeedback } from './app-feedback'

const base = {
  rating: 4,
  message: '  Bigger handles please  ',
  contactOk: true,
  pathname: '/create',
  garmentId: 'tee',
  viewport: { width: 1366, height: 768 },
  accountId: 'acc-1',
}

describe('feedbackRow', () => {
  test('keeps the answer, the route, the garment and the viewport', () => {
    expect(feedbackRow(base)).toEqual({
      account_id: 'acc-1',
      rating: 4,
      message: 'Bigger handles please',
      contact_ok: true,
      route: '/create',
      garment: 'tee',
      viewport_width: 1366,
      viewport_height: 768,
    })
  })

  test('a shared page is its route, never its slug', () => {
    expect(feedbackRow({ ...base, pathname: '/s/abc123def4567890?from=x#y' }).route).toBe('/s/:slug')
    expect(feedbackRow({ ...base, pathname: '/u/someone' }).route).toBe('/u/:handle')
    expect(feedbackRow({ ...base, pathname: '/whatever/else' }).route).toBe('/:other')
  })

  test('the garment only on the studio page, and only a catalogue id', () => {
    expect(feedbackRow({ ...base, pathname: '/vote' }).garment).toBeNull()
    expect(feedbackRow({ ...base, garmentId: 'My Shirt <3' }).garment).toBeNull()
  })

  test('signed out: no account, so no email back', () => {
    expect(feedbackRow({ ...base, accountId: null })).toMatchObject({ account_id: null, contact_ok: false })
  })

  test('an empty message is no message, and a long one is cut to the limit', () => {
    expect(feedbackRow({ ...base, message: '   ' }).message).toBeNull()
    expect(feedbackRow({ ...base, message: 'x'.repeat(MESSAGE_MAX + 50) }).message).toHaveLength(MESSAGE_MAX)
  })

  test('the rating and viewport stay inside what the table accepts', () => {
    expect(feedbackRow({ ...base, rating: 9 }).rating).toBe(5)
    expect(feedbackRow({ ...base, rating: 0 }).rating).toBe(1)
    expect(feedbackRow({ ...base, viewport: { width: 0, height: Number.NaN } })).toMatchObject({ viewport_width: null, viewport_height: null })
  })
})

describe('a feature’s own question', () => {
  test('Draw a garment asks one question, kept in one place', () => {
    expect(FEEDBACK_TOPICS['draw-a-garment'].question).toBe('Would you use this in your design process, and what would you change?')
  })

  test('its answer carries the topic and no rating', () => {
    expect(feedbackRow({ ...base, rating: null, topic: 'draw-a-garment', pathname: '/studio' })).toMatchObject({
      rating: null,
      topic: 'draw-a-garment',
      message: 'Bigger handles please',
      route: '/studio',
    })
  })

  test('the Feedback tab’s row has no topic key, so it still sends before the topic column exists', () => {
    expect(feedbackRow(base)).not.toHaveProperty('topic')
  })
})

describe('sendFeedback', () => {
  const row = feedbackRow(base)

  function recorder(status: number) {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(null, { status })
    }) as unknown as typeof fetch
    return { calls, fetchImpl }
  }

  test('inserts with the session token, asking for nothing back', async () => {
    const { calls, fetchImpl } = recorder(201)
    expect(await sendFeedback({ row, supabaseUrl: 'http://db.example/', publishableKey: 'pk', accessToken: 'tok', fetchImpl })).toBe('sent')
    expect(calls[0].url).toBe('http://db.example/rest/v1/app_feedback')
    expect(calls[0].init.headers).toMatchObject({ apikey: 'pk', Authorization: 'Bearer tok', Prefer: 'return=minimal' })
    expect(JSON.parse(calls[0].init.body as string)).toEqual(row)
  })

  test('signed out, only the publishable key', async () => {
    const { calls, fetchImpl } = recorder(201)
    await sendFeedback({ row, supabaseUrl: 'http://db.example', publishableKey: 'pk', accessToken: null, fetchImpl })
    expect(calls[0].init.headers).not.toHaveProperty('Authorization')
  })

  test('the limit and failures are told apart', async () => {
    expect(await sendFeedback({ row, supabaseUrl: 'http://db', publishableKey: 'pk', accessToken: null, fetchImpl: recorder(429).fetchImpl })).toBe('limited')
    expect(await sendFeedback({ row, supabaseUrl: 'http://db', publishableKey: 'pk', accessToken: null, fetchImpl: recorder(400).fetchImpl })).toBe('failed')
    const offline = (async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    expect(await sendFeedback({ row, supabaseUrl: 'http://db', publishableKey: 'pk', accessToken: null, fetchImpl: offline })).toBe('failed')
  })
})
