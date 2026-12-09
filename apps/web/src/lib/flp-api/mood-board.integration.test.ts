import { type SupabaseClient, createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import type { MoodBoardContent, MoodBoardResponse } from '../mood-board'
import { type Account, acceptTermsFor, createAccount, withImageAsset } from './integration-harness'
import { PUBLIC_RENDER_KINDS } from './publication'
import { type FlpServerEnv, flpServerEnv, handleFlpRequest } from './server'

/**
 * The private mood board (4 Dec) against a real local Supabase: saved
 * apart from the design's versions, owner only, compare-and-swap, and
 * never reachable through the published page or a remix.
 * Opt-in: `pnpm test:integration`.
 */

const processEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const env = processEnv.FLP_INTEGRATION === '1' ? flpServerEnv(processEnv) : null

const DOCUMENT = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
const RENDERS = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: btoa(String.fromCharCode(...TINY_JPEG)) }))

describe.skipIf(!env)('mood boards against local Supabase', () => {
  const serverEnv = env as FlpServerEnv
  let admin: SupabaseClient
  let owner: Account
  let stranger: Account
  let designId: string
  let contentHash: string
  const boardAsset = `asset_${crypto.randomUUID().replaceAll('-', '')}`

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

  const board: MoodBoardContent = {
    items: [
      { id: 'i1', kind: 'image', assetId: boardAsset, aspect: 1.5, x: 24, y: 24, w: 300 },
      { id: 's1', kind: 'swatch', color: '#c4a15a', x: 24, y: 240 },
      { id: 'n1', kind: 'note', text: 'Washed linen, late summer', x: 400, y: 24, w: 240 },
    ],
  }

  beforeAll(async () => {
    admin = createClient(serverEnv.url, serverEnv.secretKey, { auth: { persistSession: false, autoRefreshToken: false } })
    owner = await createAccount({ admin, env: serverEnv, label: 'board-owner' })
    stranger = await createAccount({ admin, env: serverEnv, label: 'board-stranger' })
    await acceptTermsFor({ admin, account: stranger })

    // A ready upload of the owner's, only ever pinned to the board.
    await admin.from('assets').insert({ id: boardAsset, owner_id: owner.id }).throwOnError()
    await admin
      .from('assets')
      .update({
        status: 'ready',
        mime_type: 'image/jpeg',
        byte_size: TINY_JPEG.length,
        width: 1,
        height: 1,
        sha256: '0'.repeat(64),
        storage_path: `${owner.id}/${boardAsset}/normalized`,
      })
      .eq('id', boardAsset)
      .throwOnError()

    const created = await api({
      path: 'designs',
      method: 'POST',
      token: owner.token,
      body: { mutationKey: crypto.randomUUID(), title: 'Boarded', content: DOCUMENT },
    })
    ;({ designId, contentHash } = (await created.json()) as { designId: string; contentHash: string })
  })

  afterAll(async () => {
    for (const account of [owner, stranger]) {
      if (account) await admin.auth.admin.deleteUser(account.id)
    }
  })

  test('a design starts with an empty board; saves move its revision on and a stale save is a conflict', async () => {
    const empty = (await (await api({ path: `designs/${designId}/mood-board`, token: owner.token })).json()) as MoodBoardResponse
    expect(empty).toEqual({ revision: 0, content: { items: [] }, updatedAt: null })

    const saved = await api({ path: `designs/${designId}/mood-board`, method: 'POST', token: owner.token, body: { baseRevision: 0, content: board } })
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as MoodBoardResponse).revision).toBe(1)

    const stale = await api({ path: `designs/${designId}/mood-board`, method: 'POST', token: owner.token, body: { baseRevision: 0, content: { items: [] } } })
    expect(stale.status).toBe(409)
    expect(((await stale.json()) as { error: { headSeq: number } }).error.headSeq).toBe(1)

    const read = (await (await api({ path: `designs/${designId}/mood-board`, token: owner.token })).json()) as MoodBoardResponse
    expect(read.content).toEqual(board)
  })

  test('the design itself is untouched: no new version, same hash', async () => {
    const design = (await (await api({ path: `designs/${designId}`, token: owner.token })).json()) as {
      headSeq: number
      head: { contentHash: string }
    }
    expect(design.headSeq).toBe(1)
    expect(design.head.contentHash).toBe(contentHash)
  })

  test('a malformed board is refused', async () => {
    const bad = await api({
      path: `designs/${designId}/mood-board`,
      method: 'POST',
      token: owner.token,
      body: { baseRevision: 1, content: { items: [{ id: 'x', kind: 'video', x: 0, y: 0 }] } },
    })
    expect(bad.status).toBe(422)
  })

  test('nobody else reads or writes the board', async () => {
    const read = await api({ path: `designs/${designId}/mood-board`, token: stranger.token })
    const write = await api({ path: `designs/${designId}/mood-board`, method: 'POST', token: stranger.token, body: { baseRevision: 1, content: { items: [] } } })
    const signedOut = await api({ path: `designs/${designId}/mood-board` })
    expect([read.status, write.status, signedOut.status]).toEqual([404, 404, 401])
  })

  test('publishing and remixing never carry the board', async () => {
    await api({ path: `designs/${designId}/renders`, method: 'POST', token: owner.token, body: { seq: 1, renders: RENDERS } })
    const published = await api({ path: `designs/${designId}/publication`, method: 'POST', token: owner.token, body: { seq: 1, allowRemix: true } })
    const { slug } = (await published.json()) as { slug: string }

    const scene = await (await api({ path: `public/${slug}/scene?seq=1` })).text()
    expect(scene).not.toContain(boardAsset)
    expect(scene).not.toContain('Washed linen')
    expect((await api({ path: `public/${slug}/asset/${boardAsset}?seq=1` })).status).toBe(404)

    const remixed = await api({ path: `public/${slug}/remix`, method: 'POST', token: stranger.token, body: { mutationKey: crypto.randomUUID(), seq: 1 } })
    expect(remixed.status).toBe(201)
    const remix = (await remixed.json()) as { designId: string }
    const remixBoard = (await (await api({ path: `designs/${remix.designId}/mood-board`, token: stranger.token })).json()) as MoodBoardResponse
    expect(remixBoard).toEqual({ revision: 0, content: { items: [] }, updatedAt: null })
  })
})
