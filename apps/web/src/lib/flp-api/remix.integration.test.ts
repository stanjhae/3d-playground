import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { useSessionStore } from '../auth/session-store'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG, rgbaPng } from '../image-fixtures'
import { sha256Hex } from '../image-validate'
import { uploadAsset } from './assets'
import type { RemixInfo, VersionResponse } from './contract'
import { listFilesUnder } from './delete-account-runner.mjs'
import { type Account, createAccount, withImageAsset } from './integration-harness'
import { PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'

/**
 * Remixing (`remix.ts`) against local Supabase: only the published version
 * is copied, its uploaded image is copied to the remixer and still draws,
 * the designer's choice is respected, and the remix credits the original.
 * Run with `pnpm test:integration`.
 */

const processEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

describe.skipIf(!env)('FLP remixing against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let designer: Account
  let remixer: Account

  const fetchImpl: typeof fetch = (input, init) => {
    const url = String(input)

    return url.startsWith('/api/flp/')
      ? handleFlpRequest({ env: serverEnv, request: new Request(`http://localhost${url}`, init) })
      : fetch(input, init)
  }

  function signIn({ account }: { account: Account }) {
    useSessionStore.setState({
      status: 'signed-in',
      account: { userId: account.id, email: null },
      accessToken: account.token,
      accountEpoch: useSessionStore.getState().accountEpoch + 1,
    })
  }

  function api({ path, method = 'GET', token, body }: { path: string; method?: 'GET' | 'POST' | 'DELETE'; token?: string; body?: unknown }) {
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

  /** A design with one uploaded image, published at v1 with `allowRemix`, then edited privately to v2. */
  async function publishedWithUpload({ allowRemix }: { allowRemix?: boolean }) {
    signIn({ account: designer })
    const uploaded = await uploadAsset({ file: new Blob([await rgbaPng({ width: 4, height: 4, alpha: 255 })], { type: 'image/png' }), fetchImpl })

    if (!uploaded.ok) {
      throw new Error('upload failed')
    }

    const content = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: uploaded.data.assetId })
    const created = await api({ path: 'designs', method: 'POST', token: designer.token, body: { mutationKey: crypto.randomUUID(), title: 'Sunset tee', content } })
    const { designId } = (await created.json()) as VersionResponse
    const data = btoa(String.fromCharCode(...TINY_JPEG))
    const renders = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data }))
    expect((await api({ path: `designs/${designId}/renders`, method: 'POST', token: designer.token, body: { seq: 1, renders } })).status).toBe(201)
    const published = await api({
      path: `designs/${designId}/publication`,
      method: 'POST',
      token: designer.token,
      body: { seq: 1, displayName: 'Ana', ...(allowRemix === undefined ? {} : { allowRemix }) },
    })
    expect(published.status).toBe(200)
    const { slug } = (await published.json()) as { slug: string }

    // A private draft after publishing: never copied.
    const draft = structuredClone(content)
    draft.panels.front!.layers.push({ id: 'draft-only', kind: 'text', visible: true, opacity: 1, content: 'SECRET DRAFT', face: 'display', color: '#000000', x: 0.5, y: 0.5, scale: 0.2, rotation: 0 })
    const saved = await api({ path: `designs/${designId}/versions`, method: 'POST', token: designer.token, body: { baseSeq: 1, mutationKey: crypto.randomUUID(), kind: 'autosave', content: draft } })
    expect(saved.status).toBe(201)

    return { designId, slug, assetId: uploaded.data.assetId }
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    designer = await createAccount({ admin, env: serverEnv, label: 'remix-designer' })
    remixer = await createAccount({ admin, env: serverEnv, label: 'remix-visitor' })
  })

  afterAll(async () => {
    for (const account of [designer, remixer]) {
      if (account) {
        const files = await listFilesUnder({ admin, prefix: account.id })
        if (files.length > 0) await admin.storage.from('design-assets').remove(files)
        await admin.auth.admin.deleteUser(account.id)
      }
    }
  })

  test('a remix copies the published version and its image into the remixer’s own new draft, with credit', async () => {
    const { slug, assetId, designId: originalId } = await publishedWithUpload({ allowRemix: true })

    const info = (await (await api({ path: `public/${slug}/remix` })).json()) as RemixInfo
    expect(info).toEqual({ allowRemix: true, remixOf: null, count: 0, remixes: [] })

    // Signed out: refused.
    expect((await api({ path: `public/${slug}/remix`, method: 'POST', body: { mutationKey: crypto.randomUUID(), seq: 1 } })).status).toBe(401)
    // A version the page wasn't showing: refused.
    expect((await api({ path: `public/${slug}/remix`, method: 'POST', token: remixer.token, body: { mutationKey: crypto.randomUUID(), seq: 2 } })).status).toBe(409)

    const mutationKey = crypto.randomUUID()
    const response = await api({ path: `public/${slug}/remix`, method: 'POST', token: remixer.token, body: { mutationKey, seq: 1 } })
    expect(response.status).toBe(201)
    const remix = (await response.json()) as VersionResponse
    expect(remix.designId).not.toBe(originalId)

    // A retry with the same key opens the same remix.
    const again = await api({ path: `public/${slug}/remix`, method: 'POST', token: remixer.token, body: { mutationKey, seq: 1 } })
    expect(((await again.json()) as VersionResponse).designId).toBe(remix.designId)

    const opened = await api({ path: `designs/${remix.designId}`, token: remixer.token })
    const openedText = await opened.text()
    const design = JSON.parse(openedText) as {
      title: string
      visibility: string
      remix?: { from: { slug: string; title: string; displayName: string | null } | null }
      head: { content: { panels: Record<string, { layers: Array<{ kind: string; assetId?: string; name?: string }> }> } }
    }
    expect(design).toMatchObject({ title: 'Remix of Sunset tee', visibility: 'private', remix: { from: { slug, title: 'Sunset tee', displayName: 'Ana' } } })
    expect(openedText).not.toContain('SECRET DRAFT')
    expect(openedText).not.toContain(assetId)
    expect(openedText).not.toContain(designer.id)

    // The image is the remixer's own ready upload with the same bytes, so it draws for them.
    const copied = design.head.content.panels.front!.layers.find((layer) => layer.kind === 'image')!.assetId!
    expect(copied).toMatch(/^asset_[0-9a-f]{32}$/)
    const { data: original } = await admin.from('assets').select('sha256').eq('id', assetId).single()
    const { data: copy } = await admin.from('assets').select('owner_id, status, sha256, storage_path').eq('id', copied).single()
    expect(copy).toEqual({ owner_id: remixer.id, status: 'ready', sha256: original!.sha256, storage_path: `${remixer.id}/${copied}/normalized` })
    signIn({ account: remixer })
    const read = await api({ path: `assets/${copied}`, token: remixer.token })
    const { readUrl } = (await read.json()) as { readUrl: string }
    const bytes = new Uint8Array(await (await fetch(readUrl)).arrayBuffer())
    expect(await sha256Hex({ bytes })).toBe(original!.sha256)

    // The remixer can save it like any of their designs.
    const saved = await api({
      path: `designs/${remix.designId}/versions`,
      method: 'POST',
      token: remixer.token,
      body: { baseSeq: 1, mutationKey: crypto.randomUUID(), kind: 'autosave', content: design.head.content },
    })
    expect(saved.status).toBe(201)

    // Published, the remix credits the original, and the original lists it.
    const data = btoa(String.fromCharCode(...TINY_JPEG))
    const renders = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data }))
    expect((await api({ path: `designs/${remix.designId}/renders`, method: 'POST', token: remixer.token, body: { seq: 2, renders } })).status).toBe(201)
    const published = await api({ path: `designs/${remix.designId}/publication`, method: 'POST', token: remixer.token, body: { seq: 2, displayName: 'Ben' } })
    const { slug: remixSlug } = (await published.json()) as { slug: string }

    const remixInfo = (await (await api({ path: `public/${remixSlug}/remix` })).json()) as RemixInfo
    expect(remixInfo.remixOf).toEqual({ slug, title: 'Sunset tee', displayName: 'Ana' })
    const originalInfo = (await (await api({ path: `public/${slug}/remix` })).json()) as RemixInfo
    expect(originalInfo).toMatchObject({ count: 1, remixes: [{ slug: remixSlug, title: 'Remix of Sunset tee', displayName: 'Ben' }] })

    // Unpublished, the original is no longer named or linked.
    expect((await api({ path: `designs/${originalId}/publication`, method: 'DELETE', token: designer.token })).status).toBe(204)
    expect(((await (await api({ path: `public/${remixSlug}/remix` })).json()) as RemixInfo).remixOf).toBeNull()
    const credit = (await (await api({ path: `designs/${remix.designId}`, token: remixer.token })).json()) as { remix?: { from: unknown } }
    // And it may now be published under all rights reserved only.
    expect(credit.remix).toEqual({ from: null, licenceCap: 'all_rights_reserved' })
    expect((await api({ path: `public/${slug}/remix`, method: 'POST', token: remixer.token, body: { mutationKey: crypto.randomUUID(), seq: 1 } })).status).toBe(404)
  })

  test('a design published with remixes off is refused, in the page and on the server', async () => {
    // No choice sent: remixing stays off (owner, 9 Dec).
    const { slug } = await publishedWithUpload({})

    const info = (await (await api({ path: `public/${slug}/remix` })).json()) as RemixInfo
    expect(info.allowRemix).toBe(false)

    const before = await admin.from('designs').select('id', { count: 'exact', head: true }).eq('owner_id', remixer.id)
    const refused = await api({ path: `public/${slug}/remix`, method: 'POST', token: remixer.token, body: { mutationKey: crypto.randomUUID(), seq: 1 } })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('remix_off')
    const after = await admin.from('designs').select('id', { count: 'exact', head: true }).eq('owner_id', remixer.id)
    expect(after.count).toBe(before.count)
  })
})
