import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { CanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG, rgbaPng } from '../image-fixtures'
import { listFilesUnder } from './delete-account-runner.mjs'
import { type Account, createAccount, withImageAsset } from './integration-harness'
import { type PublicDesign, PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'
import { publicImageEdgeHeaders } from './edge-cache'

/**
 * Published looks against a real local Supabase: the figure and colourway
 * pictures are stored beside the five views, listed publicly, served, and
 * refused for what the version doesn't offer. Opt-in: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

const PLAIN: CanonicalDocument = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const WORN: CanonicalDocument = {
  ...PLAIN,
  avatar: { id: 'atelier-tall' },
  colourways: [
    { id: 'ivory', name: 'Ivory' },
    { id: 'midnight', name: 'Midnight', cloth: '#1f2a44' },
  ],
}

function base64({ bytes }: { bytes: Uint8Array }) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

const JPEG = base64({ bytes: TINY_JPEG })
const VIEWS = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: JPEG }))

describe.skipIf(!env)('published looks against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let owner: Account
  let look: string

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

  async function create({ title, content }: { title: string; content: CanonicalDocument }) {
    const created = await api({ path: 'designs', method: 'POST', token: owner.token, body: { mutationKey: crypto.randomUUID(), title, content } })
    return ((await created.json()) as { designId: string }).designId
  }

  async function storedKinds({ designId }: { designId: string }) {
    const { data } = await admin.from('render_artifacts').select('kind').eq('design_id', designId)
    return (data ?? []).map((row) => row.kind as string).sort()
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'looks-owner' })
    // A PNG, so it can be told apart from the JPEG views when served.
    look = base64({ bytes: await rgbaPng({ width: 480, height: 600 }) })
  })

  afterAll(async () => {
    if (owner) {
      const files = await listFilesUnder({ admin, prefix: owner.id })
      if (files.length > 0) await admin.storage.from('design-assets').remove(files)
      await admin.auth.admin.deleteUser(owner.id)
    }
  })

  test('a design worn on its figure, in two colourways, publishes with those pictures', async () => {
    const designId = await create({ title: 'Worn two ways', content: WORN })
    const extras = [
      { kind: 'look_front', data: look },
      { kind: 'look_back', data: JPEG },
      { kind: 'colourway_2', data: JPEG },
    ]

    const uploaded = await api({ path: `designs/${designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: [...VIEWS, ...extras] } })
    expect(uploaded.status).toBe(201)
    expect(await storedKinds({ designId })).toEqual([...PUBLIC_RENDER_KINDS, 'look_front', 'look_back', 'colourway_2'].sort())

    const published = await api({ path: `designs/${designId}/publication`, method: 'POST', token: owner.token, body: { seq: 1 } })
    const { slug } = (await published.json()) as { slug: string }
    const design = (await (await api({ path: `public/${slug}` })).json()) as PublicDesign

    expect(Object.keys(design.renders)).toEqual([...PUBLIC_RENDER_KINDS, 'look_front', 'look_back', 'colourway_2'])
    expect(design.colourways?.map((entry) => entry.id)).toEqual(['ivory', 'midnight'])

    const picture = await api({ path: `public/${slug}/image?view=look_front&seq=1` })
    expect(picture.status).toBe(200)
    expect(picture.headers.get('Content-Type')).toBe('image/png')
    // Listed, so Vercel's edge may keep it; the browser must ask again (decisions, 13 Dec).
    expect(picture.headers.get('Cache-Control')).toBe(publicImageEdgeHeaders({ slug })['Cache-Control'])

    // Without a share card yet, the link preview stands in with the figure, not the garment alone.
    const card = await api({ path: `public/${slug}/card` })
    expect(card.status).toBe(200)
    expect(card.headers.get('Content-Type')).toBe('image/png')

    // Unpublished: the new pictures go with the rest.
    expect((await api({ path: `designs/${designId}/publication`, method: 'DELETE', token: owner.token })).status).toBe(204)
    expect((await api({ path: `public/${slug}/image?view=look_front&seq=1` })).status).toBe(404)
    expect((await api({ path: `public/${slug}/image?view=colourway_2` })).status).toBe(404)
  })

  test('pictures of a figure or colourway the version lacks are refused, and nothing is stored', async () => {
    const plain = await create({ title: 'Alone', content: PLAIN })
    const noFigure = await api({
      path: `designs/${plain}/renders`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, renders: [...VIEWS, { kind: 'look_front', data: JPEG }] },
    })
    expect(noFigure.status).toBe(422)
    expect(await storedKinds({ designId: plain })).toEqual([])

    const worn = await create({ title: 'Two only', content: WORN })
    const pastLast = await api({
      path: `designs/${worn}/renders`,
      method: 'POST',
      token: owner.token,
      body: { seq: 1, renders: [...VIEWS, { kind: 'colourway_3', data: JPEG }] },
    })
    expect(pastLast.status).toBe(422)
    expect(await storedKinds({ designId: worn })).toEqual([])
  })

  test('a publication with only the five views is unchanged: no extras listed, none served', async () => {
    const designId = await create({ title: 'Classic', content: WORN })
    expect((await api({ path: `designs/${designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: VIEWS } })).status).toBe(201)
    const { slug } = (await (await api({ path: `designs/${designId}/publication`, method: 'POST', token: owner.token, body: { seq: 1 } })).json()) as {
      slug: string
    }
    const design = (await (await api({ path: `public/${slug}` })).json()) as PublicDesign

    expect(Object.keys(design.renders)).toEqual([...PUBLIC_RENDER_KINDS])
    expect((await api({ path: `public/${slug}/image?view=look_front` })).status).toBe(404)
    expect((await api({ path: `public/${slug}/card` })).headers.get('Content-Type')).toBe('image/jpeg')
  })
})
