import { beforeEach, describe, expect, test, vi } from 'vitest'

import { parseAssumptionEvent } from './assumption-events'
import { HOUSE_COPY } from './house-copy'
import { countingLimiter, outageLimiter } from './rate-limit.fake'
import { handleEventsRequest, handleWaitlistRequest } from './waitlist-handlers'
import {
  addWaitlistEmail,
  incrementAssumption,
  listAssumptionCounts,
  listWaitlistJoinTimes,
  parseStoredCounts,
  parseStoredList,
  parseWaitlistEmail,
  removeWaitlistEmail,
  resetWaitlistStore,
} from './waitlist-store'

describe('waitlist', () => {
  beforeEach(() => {
    resetWaitlistStore()
  })

  test('reads a Redis string as the current list', () => {
    expect(
      parseStoredList({ result: JSON.stringify(['max@house.test']) }),
    ).toEqual(['max@house.test'])
    expect(parseStoredList({ result: ['guest@house.test'] })).toEqual([
      'guest@house.test',
    ])
    expect(parseStoredCounts({ result: JSON.stringify({ voted: 3 }) })).toEqual({
      voted: 3,
    })
  })

  test('keeps prior Redis emails when GET returns a string', async () => {
    const store = { value: JSON.stringify(['a@house.test']) }
    const other: unknown[][] = []

    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const command = JSON.parse(String(init?.body ?? '[]')) as unknown[]

      if (command[0] === 'GET') {
        return {
          ok: true,
          json: async () => ({ result: store.value }),
        }
      }

      if (command[0] !== 'SET') {
        other.push(command)
        return { ok: true, json: async () => ({ result: 1 }) }
      }

      store.value = String(command[2] ?? '[]')
      return {
        ok: true,
        json: async () => ({ result: 'OK' }),
      }
    })

    await addWaitlistEmail({
      email: 'b@house.test',
      env: {
        KV_REST_API_URL: 'https://kv.test',
        KV_REST_API_TOKEN: 'token',
      },
    })

    expect(JSON.parse(store.value)).toEqual(['a@house.test', 'b@house.test'])
    // The join time, once, under the address; the admin reads only the times.
    expect(other).toEqual([['HSETNX', 'flv:waitlist:joined', 'b@house.test', expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/)]])
    vi.unstubAllGlobals()
  })

  test('removes one address from Redis on request, and a dry run changes nothing', async () => {
    const store = { value: JSON.stringify(['a@house.test', 'b@house.test']), sets: 0 }
    const env = { KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 'token' }
    const other: unknown[][] = []

    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const command = JSON.parse(String(init?.body ?? '[]')) as unknown[]

      if (command[0] === 'GET') {
        return { ok: true, json: async () => ({ result: store.value }) }
      }

      if (command[0] !== 'SET') {
        other.push(command)
        return { ok: true, json: async () => ({ result: 1 }) }
      }

      store.sets += 1
      store.value = String(command[2] ?? '[]')
      return { ok: true, json: async () => ({ result: 'OK' }) }
    })

    expect(await removeWaitlistEmail({ email: ' A@House.test ', env, dryRun: true })).toEqual({ ok: true, found: true, count: 2 })
    expect(store.sets).toBe(0)

    expect(await removeWaitlistEmail({ email: 'A@House.test', env })).toEqual({ ok: true, found: true, count: 1 })
    expect(JSON.parse(store.value)).toEqual(['b@house.test'])

    expect(await removeWaitlistEmail({ email: 'a@house.test', env })).toEqual({ ok: true, found: false, count: 1 })
    expect(store.sets).toBe(1)
    expect(other).toEqual([['HDEL', 'flv:waitlist:joined', 'a@house.test']])
    expect(await removeWaitlistEmail({ email: 'not an email', env })).toEqual({ ok: false })
    vi.unstubAllGlobals()
  })

  test('removes an address kept in memory, with its join time', async () => {
    await addWaitlistEmail({ email: 'max@house.test' })
    await addWaitlistEmail({ email: 'ann@house.test' })
    expect(listWaitlistJoinTimes()).toHaveLength(2)

    expect(await removeWaitlistEmail({ email: 'max@house.test' })).toEqual({ ok: true, found: true, count: 1 })
    expect(await removeWaitlistEmail({ email: 'max@house.test' })).toEqual({ ok: true, found: false, count: 1 })
    expect(listWaitlistJoinTimes()).toHaveLength(1)
  })

  test('accepts a real address and rejects a fake one', () => {
    expect(parseWaitlistEmail({ value: 'max@house.test' })).toBe('max@house.test')
    expect(parseWaitlistEmail({ value: 'not-an-email' })).toBeNull()
  })

  test('stores an address in memory', async () => {
    const result = await addWaitlistEmail({ email: 'guest@house.test' })
    expect(result.ok).toBe(true)
  })

  test('caps public waitlist writes', async () => {
    const limiter = countingLimiter()
    const join = () =>
      handleWaitlistRequest({
        limiter,
        request: new Request('http://local/api/waitlist', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '9.9.9.9',
          },
          body: JSON.stringify({ email: 'cap@house.test' }),
        }),
      })

    for (let index = 0; index < 8; index += 1) {
      const response = await join()
      expect(response.status).toBe(201)
    }

    const blocked = await join()
    expect(blocked.status).toBe(429)
    const body = (await blocked.json()) as { ok?: boolean; count?: number }
    expect(body.ok).toBeUndefined()
    expect(body.count).toBeUndefined()
  })

  test('turns sign-ups away when the limiter is down (fails closed)', async () => {
    const response = await handleWaitlistRequest({
      limiter: outageLimiter({ allowed: false, reason: 'unavailable' }),
      request: new Request('http://local/api/waitlist', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'down@house.test' }),
      }),
    })

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: HOUSE_COPY.waitlistBusy })
  })

  test('caps anonymous counts per client', async () => {
    const limiter = countingLimiter({ limits: { events: { limit: 1 } } })
    const count = () =>
      handleEventsRequest({
        limiter,
        request: new Request('http://local/api/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.8' },
          body: JSON.stringify({ name: 'design_saved' }),
        }),
      })

    expect((await count()).status).toBe(201)
    expect((await count()).status).toBe(429)
  })
})

describe('assumptions', () => {
  beforeEach(() => {
    resetWaitlistStore()
  })

  test('increments Redis counts when GET returns a string', async () => {
    const store = { value: JSON.stringify({ viewed_demo: 4 }) }

    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const command = JSON.parse(String(init?.body ?? '[]')) as unknown[]

      if (command[0] === 'GET') {
        return {
          ok: true,
          json: async () => ({ result: store.value }),
        }
      }

      store.value = String(command[2] ?? '{}')
      return {
        ok: true,
        json: async () => ({ result: 'OK' }),
      }
    })

    await incrementAssumption({
      name: 'viewed_demo',
      env: {
        KV_REST_API_URL: 'https://kv.test',
        KV_REST_API_TOKEN: 'token',
      },
    })

    expect(JSON.parse(store.value)).toEqual({ viewed_demo: 5 })
    vi.unstubAllGlobals()
  })

  test('only counts named events', () => {
    expect(parseAssumptionEvent({ value: 'started_drawing' })).toBe(
      'started_drawing',
    )
    expect(parseAssumptionEvent({ value: 'vibes' })).toBeNull()
  })

  test('increments a named count', async () => {
    await incrementAssumption({ name: 'viewed_demo' })
    expect(listAssumptionCounts().viewed_demo).toBeGreaterThan(0)
  })
})
