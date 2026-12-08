import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test, vi } from 'vitest'

import { isQuotaRefusal, recordRefusal, routeLabel } from './refusals.ts'

function client(answer: () => Promise<{ error: { code: string } | null }>) {
  const rpc = vi.fn(() => ({ abortSignal: answer }))
  return { admin: { rpc } as unknown as SupabaseClient, rpc }
}

describe('refusal records', () => {
  test('counts by account, or by the limiter hash when signed out', async () => {
    const { admin, rpc } = client(async () => ({ error: null }))
    await recordRefusal({ admin, kind: 'rate_limited', bucket: 'save', ownerId: 'u1' })
    await recordRefusal({ admin, kind: 'quota', bucket: 'x'.repeat(60), subject: 'ip:abc' })
    expect(rpc.mock.calls).toEqual([
      ['flp_record_refusal', { p_kind: 'rate_limited', p_bucket: 'save', p_owner_id: 'u1', p_subject: null }],
      ['flp_record_refusal', { p_kind: 'quota', p_bucket: 'x'.repeat(40), p_owner_id: null, p_subject: 'ip:abc' }],
    ])
  })

  test('never throws: a failed or broken record is only logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(recordRefusal({ admin: client(async () => ({ error: { code: '500' } })).admin, kind: 'quota', bucket: 'b' })).resolves.toBeUndefined()
    await expect(recordRefusal({ admin: client(() => Promise.reject(new Error('down'))).admin, kind: 'quota', bucket: 'b' })).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })

  test('route labels keep the collection and action, never ids or junk', () => {
    expect(routeLabel(['designs', '11111111-1111-4111-8111-111111111111', 'versions'])).toBe('designs/versions')
    expect(routeLabel(['assets'])).toBe('assets')
    expect(routeLabel(['public', 'some-slug', 'remix'])).toBe('public/remix')
    expect(routeLabel(['Designs<script>', undefined, undefined])).toBe('unknown')
  })

  test('only a 409 quota_exceeded is a quota refusal, and the answer stays readable', async () => {
    const quota = Response.json({ error: { code: 'quota_exceeded' } }, { status: 409 })
    expect(await isQuotaRefusal(quota)).toBe(true)
    expect(await quota.json()).toEqual({ error: { code: 'quota_exceeded' } })
    expect(await isQuotaRefusal(Response.json({ error: { code: 'conflict' } }, { status: 409 }))).toBe(false)
    expect(await isQuotaRefusal(Response.json({}, { status: 200 }))).toBe(false)
  })
})
