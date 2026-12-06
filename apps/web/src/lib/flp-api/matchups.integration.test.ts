import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import { type Account, acceptTermsFor, createAccount, withImageAsset } from './integration-harness'
import type { MatchupView } from './matchups'
import { PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'

/**
 * This or that, through the API against a real local Supabase: make a
 * matchup, open it signed out and signed in, pick once, and see it end
 * when a design is unpublished. Opt-in: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

const DOCUMENT = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const RENDERS = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: btoa(String.fromCharCode(...TINY_JPEG)) }))

describe.skipIf(!env)('matchups against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let ownerA: Account
  let ownerB: Account
  let creator: Account
  let voter: Account
  const designs: Record<'a' | 'b', { designId: string; slug: string }> = {
    a: { designId: '', slug: '' },
    b: { designId: '', slug: '' },
  }
  let matchup = ''

  function api({ path, method = 'GET', token, body }: { path: string; method?: string; token?: string; body?: unknown }) {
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

  async function publish({ owner, title }: { owner: Account; title: string }) {
    const created = await api({ path: 'designs', method: 'POST', token: owner.token, body: { mutationKey: crypto.randomUUID(), title, content: DOCUMENT } })
    const { designId } = (await created.json()) as { designId: string }
    await api({ path: `designs/${designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: RENDERS } })
    const published = await api({ path: `designs/${designId}/publication`, method: 'POST', token: owner.token, body: { seq: 1 } })
    return { designId, slug: ((await published.json()) as { slug: string }).slug }
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    ownerA = await createAccount({ admin, env: serverEnv, label: 'matchup-owner-a' })
    ownerB = await createAccount({ admin, env: serverEnv, label: 'matchup-owner-b' })
    creator = await createAccount({ admin, env: serverEnv, label: 'matchup-creator' })
    voter = await createAccount({ admin, env: serverEnv, label: 'matchup-voter' })

    for (const account of [ownerA, ownerB, creator, voter]) {
      await acceptTermsFor({ admin, account })
    }

    designs.a = await publish({ owner: ownerA, title: 'Left tee' })
    designs.b = await publish({ owner: ownerB, title: 'Right tee' })
  })

  afterAll(async () => {
    for (const account of [ownerA, ownerB, creator, voter]) {
      if (account) await admin.auth.admin.deleteUser(account.id)
    }
  })

  test('a signed-in account makes a matchup; the same pair gives the same link', async () => {
    const made = await api({ path: 'public/matchups', method: 'POST', token: creator.token, body: { left: designs.a.slug, right: designs.b.slug } })
    expect(made.status).toBe(201)
    matchup = ((await made.json()) as { slug: string }).slug
    expect(matchup).toMatch(/^[a-z2-9]{8}$/)

    const again = await api({ path: 'public/matchups', method: 'POST', token: creator.token, body: { left: designs.b.slug, right: designs.a.slug } })
    expect(((await again.json()) as { slug: string }).slug).toBe(matchup)
  })

  test('refuses a signed-out maker, one design twice and an unknown design', async () => {
    const signedOut = await api({ path: 'public/matchups', method: 'POST', body: { left: designs.a.slug, right: designs.b.slug } })
    const twice = await api({ path: 'public/matchups', method: 'POST', token: creator.token, body: { left: designs.a.slug, right: designs.a.slug } })
    const unknown = await api({ path: 'public/matchups', method: 'POST', token: creator.token, body: { left: designs.a.slug, right: 'ffffffffffffffff' } })
    expect([signedOut.status, twice.status, unknown.status]).toEqual([401, 422, 404])
  })

  test('signed out, the two designs and no counts', async () => {
    const response = await api({ path: `public/matchups/${matchup}` })
    expect(response.status).toBe(200)
    const view = (await response.json()) as MatchupView
    expect(view.left.design?.title).toBe('Left tee')
    expect(view.right.design?.title).toBe('Right tee')
    expect(view.results).toBeNull()
    expect(view.canPick).toBe(false)
    expect((await api({ path: 'public/matchups/nnnnnnnn' })).status).toBe(404)
  })

  test('a pick shows the counts, and a second pick is not counted again', async () => {
    const before = (await (await api({ path: `public/matchups/${matchup}`, token: voter.token })).json()) as MatchupView
    expect(before.canPick).toBe(true)
    expect(before.results).toBeNull()

    const picked = await api({ path: `public/matchups/${matchup}/pick`, method: 'POST', token: voter.token, body: { side: 'right' } })
    expect(picked.status).toBe(200)
    const view = (await picked.json()) as MatchupView
    expect(view.picked).toBe('right')
    expect(view.results).toEqual({ left: { count: 0, percent: 0 }, right: { count: 1, percent: 100 }, total: 1 })

    const repeat = (await (await api({ path: `public/matchups/${matchup}/pick`, method: 'POST', token: voter.token, body: { side: 'left' } })).json()) as MatchupView
    expect(repeat.picked).toBe('right')
    expect(repeat.results?.total).toBe(1)
  })

  test('an owner can’t pick their own design', async () => {
    const own = await api({ path: `public/matchups/${matchup}/pick`, method: 'POST', token: ownerA.token, body: { side: 'left' } })
    expect(own.status).toBe(409)
    expect(((await own.json()) as { error: { code: string } }).error.code).toBe('own_design')
  })

  test('only the creator stores a card, and only at 1200×630; the card route falls back to a design’s own', async () => {
    const stranger = await api({ path: `public/matchups/${matchup}/card`, method: 'POST', token: voter.token, body: { data: btoa(String.fromCharCode(...TINY_JPEG)) } })
    expect(stranger.status).toBe(404)
    const small = await api({ path: `public/matchups/${matchup}/card`, method: 'POST', token: creator.token, body: { data: btoa(String.fromCharCode(...TINY_JPEG)) } })
    expect(small.status).toBe(422)

    const card = await api({ path: `public/matchups/${matchup}/card` })
    expect(card.status).toBe(200)
    expect(card.headers.get('Content-Type')).toMatch(/^image\//)
  })

  test('unpublishing a design ends the matchup: the results for everyone, no more picks', async () => {
    expect((await api({ path: `designs/${designs.b.designId}/publication`, method: 'DELETE', token: ownerB.token })).status).toBe(204)

    const view = (await (await api({ path: `public/matchups/${matchup}` })).json()) as MatchupView
    expect(view.ended).toBe(true)
    expect(view.right.design).toBeNull()
    expect(view.results?.total).toBe(1)

    const late = await api({ path: `public/matchups/${matchup}/pick`, method: 'POST', token: creator.token, body: { side: 'left' } })
    expect(late.status).toBe(409)
  })
})
