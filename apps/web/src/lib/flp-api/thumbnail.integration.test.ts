import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { rgbaPng } from '../image-fixtures'
import { type Account, createAccount, withImageAsset } from './integration-harness'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'
import { DRAFT_THUMBNAIL, type DraftThumbnailResponse, type SaveDraftThumbnailResponse } from './thumbnail'
import { toBase64, webpFixture } from './thumbnail-fixtures'

/**
 * The owner's 3D card still (collaborator point 13) against a real local
 * Supabase: stored privately under the design's folder, read back through
 * a URL signed as the owner, never older than what is stored, nobody
 * else's, and gone with the design.
 * Opt-in: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

const DOCUMENT = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const { width, height } = DRAFT_THUMBNAIL
const WEBP = toBase64(webpFixture({ width, height }))

describe.skipIf(!env)('draft thumbnails against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let owner: Account
  let stranger: Account
  let designId: string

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

  const read = async () => (await (await api({ path: `designs/${designId}/thumbnail`, token: owner.token })).json()) as DraftThumbnailResponse
  const store = (seq: number, data = WEBP, token = owner.token) =>
    api({ path: `designs/${designId}/thumbnail`, method: 'POST', token, body: { seq, data } })
  const files = async () =>
    ((await admin.storage.from('design-assets').list(`${owner.id}/${designId}/thumbs`)).data ?? []).map((file) => file.name).sort()

  async function saveVersion(baseSeq: number) {
    const saved = await api({
      path: `designs/${designId}/versions`,
      method: 'POST',
      token: owner.token,
      body: { baseSeq, mutationKey: crypto.randomUUID(), kind: 'autosave', content: DOCUMENT },
    })
    expect(saved.status).toBe(201)
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'thumb-owner' })
    stranger = await createAccount({ admin, env: serverEnv, label: 'thumb-stranger' })
    const created = await api({
      path: 'designs',
      method: 'POST',
      token: owner.token,
      body: { mutationKey: crypto.randomUUID(), title: 'Pictured', content: DOCUMENT },
    })
    ;({ designId } = (await created.json()) as { designId: string })
  })

  afterAll(async () => {
    for (const account of [owner, stranger]) {
      if (account) await admin.auth.admin.deleteUser(account.id)
    }
  })

  test('a design starts without a still', async () => {
    expect(await read()).toEqual({ seq: null, url: null, expiresIn: 0 })
  })

  test('a stored still reads back through a URL signed for the owner, with the same bytes', async () => {
    const stored = await store(1)
    expect(stored.status).toBe(200)
    expect((await stored.json()) as SaveDraftThumbnailResponse).toEqual({ seq: 1, saved: true })

    const thumbnail = await read()
    expect(thumbnail.seq).toBe(1)
    expect(thumbnail.expiresIn).toBe(DRAFT_THUMBNAIL.readUrlSeconds)
    expect(thumbnail.url).toContain(`/${owner.id}/${designId}/thumbs/v1.webp`)

    const image = await fetch(thumbnail.url!)
    expect(image.headers.get('content-type')).toBe('image/webp')
    expect(toBase64(new Uint8Array(await image.arrayBuffer()))).toBe(WEBP)

    // Private: no asset row and nothing for moderation, just the design's own folder.
    const { count } = await admin.from('assets').select('id', { count: 'exact', head: true }).eq('owner_id', owner.id)
    expect(count).toBe(0)
  })

  test('a newer version’s still replaces the file; a late older one never wins', async () => {
    await saveVersion(1)
    const png = toBase64(await rgbaPng({ width, height }))
    expect((await (await store(2, png)).json()) as SaveDraftThumbnailResponse).toEqual({ seq: 2, saved: true })
    expect((await read()).seq).toBe(2)
    expect(await files()).toEqual(['v2.png'])

    expect((await (await store(1)).json()) as SaveDraftThumbnailResponse).toEqual({ seq: 1, saved: false })
    expect((await read()).seq).toBe(2)
    expect(await files()).toEqual(['v2.png'])
  })

  test('a still of a version the design doesn’t have, or of the wrong size, is refused', async () => {
    expect((await store(9)).status).toBe(404)
    expect((await store(2, toBase64(webpFixture({ width: 480, height: 600 })))).status).toBe(422)
    expect((await api({ path: `designs/${designId}/thumbnail`, method: 'POST', token: owner.token, body: { seq: 2 } })).status).toBe(422)
    expect(await files()).toEqual(['v2.png'])
  })

  test('nobody else reads or writes it', async () => {
    const theirRead = await api({ path: `designs/${designId}/thumbnail`, token: stranger.token })
    const theirWrite = await store(2, WEBP, stranger.token)
    const signedOut = await api({ path: `designs/${designId}/thumbnail` })
    expect([theirRead.status, theirWrite.status, signedOut.status]).toEqual([404, 404, 401])

    // Nor through the table or the bucket directly.
    const { data: rows } = await stranger.client.from('design_thumbnails').select('design_id').eq('design_id', designId)
    expect(rows).toEqual([])
    const { data: signed } = await stranger.client.storage.from('design-assets').createSignedUrl(`${owner.id}/${designId}/thumbs/v2.png`, 60)
    expect(signed).toBeNull()
  })

  test('deleting the design removes its still', async () => {
    expect((await api({ path: `designs/${designId}`, method: 'DELETE', token: owner.token })).status).toBe(204)
    expect(await files()).toEqual([])
    const { data: rows } = await admin.from('design_thumbnails').select('design_id').eq('design_id', designId)
    expect(rows).toEqual([])
  })
})
