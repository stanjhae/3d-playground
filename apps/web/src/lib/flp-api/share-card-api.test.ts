import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test, vi } from 'vitest'

import { TINY_JPEG, rgbaPng } from '../image-fixtures'
import { SHARE_CARD, shareCardFingerprint } from '../share-card'
import { parseShareCardUpload, readPublicCard, shareCardOf, uploadShareCard, type PublishedDesign } from './publication'
import { shareImage } from './share-page'

/**
 * The share card's API (`share-card.ts`): stored only for the live
 * publication's words, served while those words still match, and the
 * front view in its place otherwise. In-memory stand-ins for Supabase;
 * `publication.integration.test.ts` runs the same against a real one.
 */

const OWNER = '11111111-1111-4111-8111-111111111111'
const DESIGN = '22222222-2222-4222-8222-222222222222'
const SLUG = '0123456789abcdef'

function base64({ bytes }: { bytes: Uint8Array }) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

async function sha256({ bytes }: { bytes: Uint8Array }) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

type Row = Record<string, unknown>

async function fakeStore({ displayName = 'Ada' as string | null, title = 'Hood up', seq = 2 } = {}) {
  const front = `${OWNER}/${DESIGN}/v${seq}/view_front.jpg`
  const tables: Record<string, Row[]> = {
    designs: [{ id: DESIGN, owner_id: OWNER, head_seq: seq, title }],
    publications: [
      { slug: SLUG, design_id: DESIGN, version_seq: seq, status: 'published', title, display_name: displayName, published_at: '2026-12-01T00:00:00Z' },
    ],
    render_artifacts: ['view_front', 'view_three_quarter', 'view_back'].map((kind) => ({
      design_id: DESIGN,
      version_seq: seq,
      kind,
      status: 'ready',
      storage_path: `${OWNER}/${DESIGN}/v${seq}/${kind}.jpg`,
      sha256: '',
    })),
  }
  const jpegHash = await sha256({ bytes: TINY_JPEG })
  tables.render_artifacts!.forEach((row) => (row.sha256 = jpegHash))
  const files = new Map<string, { bytes: Uint8Array; type: string }>(
    tables.render_artifacts!.map((row) => [row.storage_path as string, { bytes: TINY_JPEG, type: 'image/jpeg' }]),
  )
  const removed: string[] = []

  function query(table: string) {
    const filters: Array<[string, unknown]> = []
    const matching = () => (tables[table] ?? []).filter((row) => filters.every(([column, value]) => row[column] === value))
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.push([column, value])
        return builder
      },
      maybeSingle: async () => ({ data: matching()[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => void) => resolve({ data: matching(), error: null }),
      upsert: async (row: Row) => {
        const rows = tables[table]!
        const at = rows.findIndex((each) => each.design_id === row.design_id && each.version_seq === row.version_seq && each.kind === row.kind)
        if (at >= 0) rows[at] = row
        else rows.push(row)
        return { error: null }
      },
    }
    return builder
  }

  const client = {
    from: query,
    storage: {
      from: () => ({
        upload: async (path: string, bytes: Uint8Array, options: { contentType: string }) => {
          files.set(path, { bytes, type: options.contentType })
          return { error: null }
        },
        download: async (path: string) => {
          const file = files.get(path)
          return file ? { data: new Blob([new Uint8Array(file.bytes)], { type: file.type }), error: null } : { data: null, error: { message: 'Object not found' } }
        },
        remove: async (paths: string[]) => {
          paths.forEach((path) => {
            removed.push(path)
            files.delete(path)
          })
          return { data: null, error: null }
        },
      }),
    },
  } as unknown as SupabaseClient

  return { client, tables, files, removed, front }
}

const respond = ({ status, body }: { status: number; body?: unknown }) => Response.json(body ?? null, { status })

const cardPng = rgbaPng({ width: SHARE_CARD.width, height: SHARE_CARD.height })

async function upload({ store, value }: { store: Awaited<ReturnType<typeof fakeStore>>; value: Record<string, unknown> }) {
  return uploadShareCard({ value, admin: store.client, asUser: store.client, designId: DESIGN, respond })
}

async function published({ store }: { store: Awaited<ReturnType<typeof fakeStore>> }): Promise<PublishedDesign> {
  const publication = store.tables.publications![0]!
  return {
    designId: DESIGN,
    slug: SLUG,
    title: publication.title as string,
    displayName: publication.display_name as string | null,
    seq: publication.version_seq as number,
    publishedAt: publication.published_at as string,
    garmentId: 'hoodie',
    listed: true,
    renderPaths: new Map(
      store.tables.render_artifacts!.map((row) => [row.kind as string, row.storage_path as string]),
    ),
  }
}

describe('parseShareCardUpload', () => {
  test('takes exactly the version, the published words and the image', () => {
    expect(parseShareCardUpload({ value: { seq: 2, title: 'Hood up', displayName: null, data: 'AAAA' } })).toEqual({
      ok: true,
      seq: 2,
      title: 'Hood up',
      displayName: null,
      data: 'AAAA',
    })

    for (const value of [
      null,
      [],
      { seq: 0, title: 'x', displayName: null, data: 'AAAA' },
      { seq: 2, title: '', displayName: null, data: 'AAAA' },
      { seq: 2, title: 'x'.repeat(81), displayName: null, data: 'AAAA' },
      { seq: 2, title: 'x', displayName: 'n'.repeat(41), data: 'AAAA' },
      { seq: 2, title: 'x', data: 'AAAA' },
      { seq: 2, title: 'x', displayName: null, data: '' },
      { seq: 2, title: 'x', displayName: null, data: 'AAAA', kind: 'view_front' },
    ]) {
      expect(parseShareCardUpload({ value }).ok, JSON.stringify(value)).toBe(false)
    }
  })
})

describe('uploadShareCard', () => {
  test('stores a 1200×630 card for the live words, named by their fingerprint, as the version\'s og render', async () => {
    const store = await fakeStore()
    const response = await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: base64({ bytes: await cardPng }) } })
    const fingerprint = await shareCardFingerprint({ title: 'Hood up', displayName: 'Ada' })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ seq: 2, fingerprint })
    const row = store.tables.render_artifacts!.find((each) => each.kind === 'og')
    expect(row).toMatchObject({ version_seq: 2, status: 'ready', storage_path: `${OWNER}/${DESIGN}/v2/og-${fingerprint}.png` })
    expect(store.files.has(row!.storage_path as string)).toBe(true)
  })

  test('refuses a card for other words or another version than the live publication', async () => {
    const store = await fakeStore()
    const data = base64({ bytes: await cardPng })

    for (const value of [
      { seq: 2, title: 'Hood up', displayName: null, data },
      { seq: 2, title: 'Hood down', displayName: 'Ada', data },
      { seq: 1, title: 'Hood up', displayName: 'Ada', data },
    ]) {
      const response = await upload({ store, value })
      expect(response.status, JSON.stringify(value.title)).toBe(409)
    }

    store.tables.publications![0]!.status = 'revoked'
    expect((await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data } })).status).toBe(409)
    expect(store.tables.render_artifacts!.some((row) => row.kind === 'og')).toBe(false)
  })

  test('refuses any other size, and anything that is not an image', async () => {
    const store = await fakeStore()

    for (const bytes of [TINY_JPEG, await rgbaPng({ width: 630, height: 1200 }), new TextEncoder().encode('<svg/>')]) {
      const response = await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: base64({ bytes }) } })
      expect(response.status).toBe(422)
    }

    expect((await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: '%%%' } })).status).toBe(422)
  })

  test('another owner\'s design is not found', async () => {
    const store = await fakeStore()
    store.tables.designs = []

    expect((await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: 'AAAA' } })).status).toBe(404)
  })

  test('a new name replaces the card and removes the old file', async () => {
    const store = await fakeStore()
    const data = base64({ bytes: await cardPng })
    await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data } })
    const first = store.tables.render_artifacts!.find((row) => row.kind === 'og')!.storage_path as string

    store.tables.publications![0]!.display_name = 'Ada L.'
    expect((await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada L.', data } })).status).toBe(201)

    expect(store.tables.render_artifacts!.filter((row) => row.kind === 'og')).toHaveLength(1)
    expect(store.removed).toEqual([first])
    expect(store.files.has(first)).toBe(false)
  })
})

describe('the card on the share page and its route', () => {
  test('a publication without a stored card (published before share cards) still previews the server-drawn card', async () => {
    const store = await fakeStore()
    const design = await published({ store })
    const fingerprint = await shareCardFingerprint({ title: design.title, displayName: design.displayName })

    expect(await shareCardOf({ published: design })).toBeNull()
    // Drawn from the front view on request (`/s/:slug/card.jpg`, beta audit 10 Dec): every listed design has one.
    expect(await shareImage({ origin: 'https://house.test', published: design })).toEqual({
      imageUrl: `https://house.test/s/${SLUG}/card.jpg?seq=${design.seq}&c=${fingerprint}`,
      imageType: 'image/jpeg',
      isCard: true,
    })
    // A link-only design asks for no votes: its front view, as a summary card.
    expect(await shareImage({ origin: 'https://house.test', published: { ...design, listed: false } })).toEqual({
      imageUrl: `https://house.test/api/flp/public/${SLUG}/image`,
      imageType: 'image/jpeg',
      isCard: false,
    })

    // The studio's stored-card route still answers, with the front view standing in.

    const response = await readPublicCard({ admin: store.client, slug: SLUG, search: new URLSearchParams() })
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(TINY_JPEG)
  })

  test('the preview URL changes with the words, and a stored card is served for them', async () => {
    const store = await fakeStore()
    const png = await cardPng
    await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: base64({ bytes: png }) } })
    const design = await published({ store })
    const fingerprint = await shareCardFingerprint({ title: 'Hood up', displayName: 'Ada' })

    expect(await shareImage({ origin: 'https://house.test', published: design })).toEqual({
      imageUrl: `https://house.test/s/${SLUG}/card.jpg?seq=2&c=${fingerprint}`,
      imageType: 'image/jpeg',
      isCard: true,
    })

    const response = await readPublicCard({ admin: store.client, slug: SLUG, search: new URLSearchParams({ seq: '2', c: fingerprint }) })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png)
  })

  test('once the public name is cleared, the card with the old name is never shown', async () => {
    const store = await fakeStore()
    await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: base64({ bytes: await cardPng }) } })
    const fingerprint = await shareCardFingerprint({ title: 'Hood up', displayName: 'Ada' })
    // flp_set_display_name clears it on live publications, without a publish.
    store.tables.publications![0]!.display_name = null
    const design = await published({ store })
    design.displayName = null

    // The preview URL moves to the new words, so no fetcher's copy with the old name is reused.
    expect((await shareImage({ origin: 'https://house.test', published: design })).imageUrl).not.toContain(fingerprint)
    const response = await readPublicCard({ admin: store.client, slug: SLUG, search: new URLSearchParams({ seq: '2', c: fingerprint }) })
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(TINY_JPEG)
  })

  test('a card whose stored bytes changed is refused, and the front view stands in', async () => {
    const store = await fakeStore()
    await upload({ store, value: { seq: 2, title: 'Hood up', displayName: 'Ada', data: base64({ bytes: await cardPng }) } })
    const path = store.tables.render_artifacts!.find((row) => row.kind === 'og')!.storage_path as string
    store.files.set(path, { bytes: new Uint8Array([1, 2, 3]), type: 'image/png' })
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await readPublicCard({ admin: store.client, slug: SLUG, search: new URLSearchParams() })
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(TINY_JPEG)
    quiet.mockRestore()
  })

  test('an unknown or unpublished design is 404', async () => {
    const store = await fakeStore()
    store.tables.publications![0]!.status = 'revoked'

    const response = await readPublicCard({ admin: store.client, slug: SLUG, search: new URLSearchParams() })
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect((await readPublicCard({ admin: store.client, slug: 'nope', search: new URLSearchParams() })).status).toBe(404)
  })
})
