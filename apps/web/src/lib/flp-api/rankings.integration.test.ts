import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import type { ProfileResponse } from './contract'
import { type Account, acceptTermsFor, createAccount, setAccountAge, withImageAsset } from './integration-harness'
import { type BoardEntry, PUBLIC_RENDER_KINDS, type PublicDesign, type PublicProfile } from './publication'
import { flpServerEnv, handleFlpRequest } from './server'

/**
 * Rankings by window and garment, public profiles and reports against a
 * real local Supabase. Opt-in: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

const DOCUMENT = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const RENDERS = PUBLIC_RENDER_KINDS.map((kind) => ({
  kind,
  data: btoa(String.fromCharCode(...TINY_JPEG)),
}))

type Method = 'GET' | 'POST' | 'DELETE'

describe.skipIf(!env)('rankings, profiles and reports against local Supabase', () => {
  const serverEnv = env!
  let admin: SupabaseClient
  let owner: Account
  let voter: Account
  // Accounts a test makes for itself, deleted with the rest.
  const extra: Account[] = []
  let slug = ''
  // Unique per run, so reruns against the same database don't collide.
  const handle = `it-${crypto.randomUUID().slice(0, 8)}`

  function api({ path, method = 'GET', token, body }: { path: string; method?: Method; token?: string; body?: unknown }) {
    return handleFlpRequest({
      env: serverEnv,
      request: new Request(`http://localhost/api/flp/${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    })
  }

  async function ok<T>({ path, method, token, body }: { path: string; method?: Method; token?: string; body?: unknown }) {
    const response = await api({ path, method, token, body })
    expect(response.status, `${method ?? 'GET'} ${path}`).toBeLessThan(300)
    return (response.status === 204 ? null : await response.json()) as T
  }

  async function board(query = '') {
    return (await ok<{ designs: BoardEntry[] }>({ path: `public${query}` })).designs
  }

  async function publish({ account, title }: { account: Account; title: string }) {
    const created = await ok<{ designId: string }>({
      path: 'designs',
      method: 'POST',
      token: account.token,
      body: { mutationKey: crypto.randomUUID(), title, content: DOCUMENT },
    })
    await ok({ path: `designs/${created.designId}/renders`, method: 'POST', token: account.token, body: { seq: 1, renders: RENDERS } })
    return (await ok<{ slug: string }>({ path: `designs/${created.designId}/publication`, method: 'POST', token: account.token, body: { seq: 1 } })).slug
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'rank-owner' })
    voter = await createAccount({ admin, env: serverEnv, label: 'rank-voter' })
    await acceptTermsFor({ admin, account: voter })

    slug = await publish({ account: owner, title: 'Ranked tee' })
    await ok({ path: `public/${slug}/vote`, method: 'POST', token: voter.token })
  })

  afterAll(async () => {
    for (const account of [owner, voter, ...extra]) {
      if (account) await admin.auth.admin.deleteUser(account.id)
    }
  })

  test('the board ranks by window and garment', async () => {
    for (const query of ['', '?window=week', '?window=month', '?garment=tee', '?window=week&garment=tee']) {
      const entry = (await board(query)).find((design) => design.slug === slug)
      expect(entry, query).toMatchObject({ votes: 1, garmentId: 'tee', ownerHandle: null })
      expect(entry!.rank, query).toBeGreaterThanOrEqual(1)
    }

    expect((await board('?garment=hoodie')).some((design) => design.slug === slug)).toBe(false)
  })

  test('designs with the same count share a rank and say they are tied (tester pass 3)', async () => {
    const designs = await board('')
    const byCount = new Map<number, number>()
    designs.forEach((design) => byCount.set(design.votes, (byCount.get(design.votes) ?? 0) + 1))

    for (const design of designs) {
      expect(design.tied, design.slug).toBe(byCount.get(design.votes)! > 1)
      // Standard competition ranking: one more than the designs with more votes.
      expect(design.rank, design.slug).toBe(designs.filter((other) => other.votes > design.votes).length + 1)
      expect(design.pending).toBeGreaterThanOrEqual(0)
    }
  })

  test('an unknown window or garment is refused', async () => {
    for (const query of ['?window=year', '?garment=cape']) {
      expect((await api({ path: `public${query}` })).status, query).toBe(400)
    }
  })

  test('a profile is private until it is turned on, then the board links to it', async () => {
    const saved = await ok<ProfileResponse>({
      path: 'profile',
      method: 'POST',
      token: owner.token,
      body: { handle: handle.toUpperCase(), profilePublic: false },
    })
    expect(saved).toMatchObject({ handle, profilePublic: false })
    expect((await api({ path: `public/u/${handle}` })).status).toBe(404)
    // The share page's byline links to the profile only while it is public.
    expect(await ok<PublicDesign>({ path: `public/${slug}` })).not.toHaveProperty('ownerHandle')

    await ok({ path: 'profile', method: 'POST', token: owner.token, body: { handle, profilePublic: true } })
    const profile = await ok<PublicProfile>({ path: `public/u/${handle}` })
    expect(profile.handle).toBe(handle)
    expect(profile.designs.map((design) => [design.slug, design.votes])).toEqual([[slug, 1]])
    expect((await board()).find((design) => design.slug === slug)?.ownerHandle).toBe(handle)
    expect((await ok<PublicDesign>({ path: `public/${slug}` })).ownerHandle).toBe(handle)

    // Setting the name alone leaves the profile as it was.
    const named = await ok<ProfileResponse>({ path: 'profile', method: 'POST', token: owner.token, body: { displayName: 'Atelier' } })
    expect(named).toMatchObject({ displayName: 'Atelier', handle, profilePublic: true })
    // A design published without a name takes the public profile's on the board, so one designer has one byline.
    expect((await board()).find((design) => design.slug === slug)?.displayName).toBe('Atelier')
  })

  test('a handle in use, a reserved one, or a public profile without one is refused', async () => {
    const taken = await api({ path: 'profile', method: 'POST', token: voter.token, body: { handle, profilePublic: false } })
    expect(taken.status).toBe(409)
    const reserved = await api({ path: 'profile', method: 'POST', token: voter.token, body: { handle: 'admin', profilePublic: false } })
    expect(reserved.status).toBe(409)
    const noHandle = await api({ path: 'profile', method: 'POST', token: voter.token, body: { handle: null, profilePublic: true } })
    expect(noHandle.status).toBe(422)
    const malformed = await api({ path: 'profile', method: 'POST', token: voter.token, body: { handle: 'no spaces', profilePublic: false } })
    expect(malformed.status).toBe(422)
    const half = await api({ path: 'profile', method: 'POST', token: voter.token, body: { handle: 'only-handle' } })
    expect(half.status).toBe(422)
  })

  test('a report is recorded once while open', async () => {
    expect((await api({ path: `public/${slug}/report`, method: 'POST', body: { reason: 'spam' } })).status).toBe(401)
    expect((await api({ path: `public/${slug}/report`, method: 'POST', token: voter.token, body: { reason: 'rude' } })).status).toBe(422)

    for (const reason of ['spam', 'other']) {
      const response = await api({ path: `public/${slug}/report`, method: 'POST', token: voter.token, body: { reason, note: 'Copied' } })
      expect(response.status, reason).toBe(202)
    }

    const { data } = await admin.from('publication_reports').select('reason, note, status').eq('slug', slug)
    expect(data).toEqual([{ reason: 'spam', note: 'Copied', status: 'open' }])
    expect((await api({ path: '0000000000000000/report'.replace(/^/, 'public/'), method: 'POST', token: voter.token, body: { reason: 'spam' } })).status).toBe(404)
  })

  // Last: until its picks are removed, the board is no longer in vote order.
  test('a head-to-head pick counts once the account is a day old, and only in its window', async () => {
    const rivalOwner = await createAccount({ admin, env: serverEnv, label: 'rank-rival' })
    const picker = await createAccount({ admin, env: serverEnv, label: 'rank-picker', young: true })
    extra.push(rivalOwner, picker)
    const rival = await publish({ account: rivalOwner, title: 'Rival tee' })

    async function ranks(query: string) {
      const designs = await board(query)
      const rankOf = (wanted: string) => designs.find((design) => design.slug === wanted)?.rank
      return { voted: rankOf(slug)!, rival: rankOf(rival)! }
    }

    // What each card says its rank rests on: the same counted picks the ranking scores.
    async function records(query: string) {
      const designs = await board(query)
      const picksOf = (wanted: string) => designs.find((design) => design.slug === wanted)?.picks
      return { voted: picksOf(slug), rival: picksOf(rival) }
    }

    // No picks yet: the design with a vote ranks above the one without.
    const before = await ranks('')
    expect(before.voted).toBeLessThan(before.rival)

    // A day-young account picks the rival in Compare two: the board is unchanged.
    await ok({ path: 'public/compare', method: 'POST', token: picker.token, body: { left: slug, right: rival, chosen: rival } })
    const { count } = await admin.from('publication_comparisons').select('*', { count: 'exact', head: true }).eq('voter_id', picker.id)
    expect(count).toBe(1)

    for (const query of ['', '?window=week']) {
      const young = await ranks(query)
      expect(young.voted, query).toBeLessThan(young.rival)
      expect(await records(query), query).toEqual({ voted: { won: 0, lost: 0 }, rival: { won: 0, lost: 0 } })
    }

    // A day on, the pick counts by itself, as the account's vote would.
    setAccountAge({ id: picker.id, age: '2 days' })

    for (const query of ['', '?window=week', '?window=month']) {
      const aged = await ranks(query)
      expect(aged.rival, query).toBeLessThan(aged.voted)
      expect(await records(query), query).toEqual({ voted: { won: 0, lost: 1 }, rival: { won: 1, lost: 0 } })
    }

    // A pick made ten days ago counts all time and this month, not this week.
    const backdated = await admin
      .from('publication_comparisons')
      .update({ created_at: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString() })
      .eq('voter_id', picker.id)
    expect(backdated.error).toBeNull()

    for (const query of ['', '?window=month']) {
      const earlier = await ranks(query)
      expect(earlier.rival, query).toBeLessThan(earlier.voted)
    }

    const week = await ranks('?window=week')
    expect(week.voted).toBeLessThan(week.rival)
    expect((await records('?window=week')).rival).toEqual({ won: 0, lost: 0 })
    expect((await records('?window=month')).rival).toEqual({ won: 1, lost: 0 })

    await admin.from('publication_comparisons').delete().eq('voter_id', picker.id)
  })
})
