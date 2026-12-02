import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { CanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import type { ColourwayPickView } from './colourway-picks'
import { type Account, acceptTermsFor, createAccount, withImageAsset } from './integration-harness'
import { type PublicDesign, PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'

/**
 * Colourways published with a design and the favourite pick (2 Dec),
 * against a real local Supabase. Opt-in: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

const DOCUMENT: CanonicalDocument = {
  ...withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' }),
  colourways: [
    { id: 'ivory', name: 'Ivory' },
    { id: 'midnight', name: 'Midnight', cloth: '#1f2a44', print: '#f4ead4' },
  ],
}
const RENDERS = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: btoa(String.fromCharCode(...TINY_JPEG)) }))

describe.skipIf(!env)('colourway picks against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let owner: Account
  let voter: Account
  let slug: string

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

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'colourway-owner' })
    voter = await createAccount({ admin, env: serverEnv, label: 'colourway-voter' })
    await acceptTermsFor({ admin, account: voter })

    const created = await api({
      path: 'designs',
      method: 'POST',
      token: owner.token,
      body: { mutationKey: crypto.randomUUID(), title: 'Two ways', content: DOCUMENT },
    })
    const { designId } = (await created.json()) as { designId: string }
    await api({ path: `designs/${designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: RENDERS } })
    slug = ((await (await api({ path: `designs/${designId}/publication`, method: 'POST', token: owner.token, body: { seq: 1 } })).json()) as { slug: string }).slug
  })

  afterAll(async () => {
    for (const account of [owner, voter]) {
      if (account) await admin.auth.admin.deleteUser(account.id)
    }
  })

  test('the public design lists its colourways', async () => {
    const design = (await (await api({ path: `public/${slug}` })).json()) as PublicDesign
    expect(design.colourways).toEqual([
      { id: 'ivory', name: 'Ivory', cloth: '#111318' },
      { id: 'midnight', name: 'Midnight', cloth: '#1f2a44' },
    ])
  })

  test('a voter picks, changes and takes back a favourite; the totals are public', async () => {
    const picked = await api({ path: `public/${slug}/colourway`, method: 'POST', token: voter.token, body: { colourwayId: 'midnight' } })
    expect(picked.status).toBe(200)
    expect((await picked.json()) as ColourwayPickView).toEqual({ counts: { ivory: 0, midnight: 1 }, total: 1, pick: 'midnight', own: false })

    const signedOut = (await (await api({ path: `public/${slug}/colourway` })).json()) as ColourwayPickView
    expect(signedOut).toEqual({ counts: { ivory: 0, midnight: 1 }, total: 1, pick: null, own: false })

    await api({ path: `public/${slug}/colourway`, method: 'POST', token: voter.token, body: { colourwayId: 'ivory' } })
    const owners = (await (await api({ path: `public/${slug}/colourway`, token: owner.token })).json()) as ColourwayPickView
    expect(owners).toEqual({ counts: { ivory: 1, midnight: 0 }, total: 1, pick: null, own: true })

    const removed = (await (await api({ path: `public/${slug}/colourway`, method: 'DELETE', token: voter.token })).json()) as ColourwayPickView
    expect(removed.total).toBe(0)
  })

  test('refuses an unknown colourway, the owner and a signed-out pick', async () => {
    const unknown = await api({ path: `public/${slug}/colourway`, method: 'POST', token: voter.token, body: { colourwayId: 'gone' } })
    const own = await api({ path: `public/${slug}/colourway`, method: 'POST', token: owner.token, body: { colourwayId: 'ivory' } })
    const anonymous = await api({ path: `public/${slug}/colourway`, method: 'POST', body: { colourwayId: 'ivory' } })

    expect([unknown.status, anonymous.status]).toEqual([422, 401])
    expect(((await own.json()) as { error: { code: string } }).error.code).toBe('own_design')
  })
})
