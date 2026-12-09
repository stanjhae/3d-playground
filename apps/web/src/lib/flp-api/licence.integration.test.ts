import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import type { PublicationLicence } from './contract'
import { type Account, acceptTermsFor, createAccount, withImageAsset } from './integration-harness'
import { PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'

/**
 * Publication licences (FLV2-05, FLV2-11,
 * `20261209130000_flp_publication_licence.sql`) through the API against a
 * real local Supabase: the licence is stored as chosen, link-only resets it,
 * a CC licence turns remixing on, and both the owner and the public page
 * read it back. Opt-in like the other suites: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const baseEnv = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null
const env = baseEnv ? { ...baseEnv, rateLimits: { publish: 1000, save: 1000 } } : null

const DOCUMENT = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const RENDERS = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: btoa(String.fromCharCode(...TINY_JPEG)) }))

type Method = 'GET' | 'POST'

describe.skipIf(!env)('publication licences against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let owner: Account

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

  async function ok<T>(args: { path: string; method?: Method; token?: string; body?: unknown }): Promise<T> {
    const response = await api(args)
    expect(response.status, `${args.method ?? 'GET'} ${args.path}`).toBeLessThan(300)
    return (await response.json()) as T
  }

  async function design({ title }: { title: string }) {
    const created = await ok<{ designId: string }>({
      path: 'designs',
      method: 'POST',
      token: owner.token,
      body: { mutationKey: crypto.randomUUID(), title, content: DOCUMENT },
    })
    await ok({ path: `designs/${created.designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: RENDERS } })
    return created.designId
  }

  function publish({
    designId,
    ...choices
  }: {
    designId: string
    audience?: 'public' | 'link'
    allowRemix?: boolean
    licence?: PublicationLicence
    displayName?: string
  }) {
    return ok<{ slug: string; status: string }>({
      path: `designs/${designId}/publication`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, ...choices },
    })
  }

  async function owned({ designId }: { designId: string }) {
    return (await ok<{ publication: { licence: string; allowRemix: boolean; status: string } }>({
      path: `designs/${designId}/publication`,
      token: owner.token,
    })).publication
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'licence-owner' })
    await acceptTermsFor({ admin, account: owner })
  })

  afterAll(async () => {
    if (owner) await admin.auth.admin.deleteUser(owner.id)
  })

  test('a CC BY publish is stored, turns remixing on, and the public page credits it', async () => {
    const designId = await design({ title: 'Open tee' })
    const published = await publish({ designId, audience: 'public', licence: 'cc_by_4', allowRemix: false, displayName: 'Mina' })

    expect(await owned({ designId })).toMatchObject({ status: 'published', licence: 'cc_by_4', allowRemix: true })
    expect(await ok({ path: `public/${published.slug}` })).toMatchObject({ displayName: 'Mina', licence: 'cc_by_4' })
  })

  test('with no licence sent, a first publish reserves all rights and a republish keeps the licence', async () => {
    const designId = await design({ title: 'Closed tee' })
    await publish({ designId, audience: 'public', allowRemix: false })
    expect(await owned({ designId })).toMatchObject({ licence: 'all_rights_reserved', allowRemix: false })

    await publish({ designId, licence: 'cc_by_nc_4' })
    await publish({ designId })
    expect(await owned({ designId })).toMatchObject({ licence: 'cc_by_nc_4', allowRemix: true })
  })

  test('switching to link-only resets the licence, and back to public does not restore it', async () => {
    const designId = await design({ title: 'Switched tee' })
    const published = await publish({ designId, audience: 'public', licence: 'cc_by_4' })

    // The live panel's switch sends only the audience.
    await publish({ designId, audience: 'link' })
    expect(await owned({ designId })).toMatchObject({ status: 'unlisted', licence: 'all_rights_reserved', allowRemix: false })
    expect(await ok({ path: `public/${published.slug}` })).toMatchObject({ linkOnly: true, licence: 'all_rights_reserved' })

    await publish({ designId, audience: 'public' })
    expect(await owned({ designId })).toMatchObject({ status: 'published', licence: 'all_rights_reserved' })
  })

  test('a link-only publish asking for CC is stored all rights reserved', async () => {
    const designId = await design({ title: 'Private tee' })
    await publish({ designId, audience: 'link', licence: 'cc_by_4' })
    expect(await owned({ designId })).toMatchObject({ licence: 'all_rights_reserved', allowRemix: false })
  })

  test('an unknown licence is refused before it reaches the database', async () => {
    const designId = await design({ title: 'Odd tee' })
    const response = await api({
      path: `designs/${designId}/publication`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, licence: 'cc0' },
    })
    expect(response.status).toBe(422)
    const { count } = await admin.from('publications').select('*', { count: 'exact', head: true }).eq('design_id', designId)
    expect(count).toBe(0)
  })
})
