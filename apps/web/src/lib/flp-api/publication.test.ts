import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test, vi } from 'vitest'

import {
  BASE_PUBLIC_RENDER_KINDS,
  EXTRA_RENDER_KINDS,
  MAX_RENDER_UPLOAD,
  PUBLIC_CACHE_CONTROL,
  PUBLIC_RENDER_KINDS,
  type PublishedDesign,
  colourwayRenderKind,
  licenceOf,
  parseRenderUpload,
  publicDesignPayload,
  publicImagePath,
  readOwnerPublication,
  readPublicDesign,
  readPublicImage,
  unofferedRender,
  uploadRenders,
} from './publication'
import { PUBLIC_IMAGE_EDGE_SECONDS, publicImageCacheTag } from './edge-cache'
import { TINY_JPEG } from '../image-fixtures'
import { STILL_RENDERER_VERSION } from '../still-version'

const renders = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: 'AAAA' }))

describe('public render kinds (#179)', () => {
  test('new publications upload five views in capture order', () => {
    expect(PUBLIC_RENDER_KINDS).toEqual(['view_front', 'view_three_quarter', 'view_back', 'view_left', 'view_right'])
  })

  test('only the original three are required for a live publication', () => {
    expect(BASE_PUBLIC_RENDER_KINDS).toEqual(['view_front', 'view_three_quarter', 'view_back'])
    expect(PUBLIC_RENDER_KINDS.slice(0, 3)).toEqual([...BASE_PUBLIC_RENDER_KINDS])
  })
})

describe('parseRenderUpload', () => {
  test('accepts exactly the five public views of one version', () => {
    expect(parseRenderUpload({ value: { seq: 3, renders } })).toEqual({
      ok: true,
      seq: 3,
      renders,
      stamp: { templateId: null, templateVersion: null, compilerVersion: null },
      stillVersion: null,
    })
  })

  test('carries the studio look that drew them, up to this studio (refresh pictures)', () => {
    expect(parseRenderUpload({ value: { seq: 3, renders, stillVersion: STILL_RENDERER_VERSION } })).toMatchObject({
      ok: true,
      stillVersion: STILL_RENDERER_VERSION,
    })
    // A studio that doesn't exist yet would dodge the next refresh.
    expect(parseRenderUpload({ value: { seq: 3, renders, stillVersion: STILL_RENDERER_VERSION + 1 } })).toMatchObject({
      ok: false,
      error: { body: { error: { issues: [{ path: '$.stillVersion' }] } } },
    })
  })

  test('names the garment template that drew the views', () => {
    expect(parseRenderUpload({ value: { seq: 3, renders, templateId: 'hoodie', templateVersion: 1, compilerVersion: 1 } })).toMatchObject({
      ok: true,
      stamp: { templateId: 'hoodie', templateVersion: 1, compilerVersion: 1 },
    })
    expect(parseRenderUpload({ value: { seq: 3, renders, templateId: 'cape' } })).toMatchObject({
      ok: false,
      error: { body: { error: { issues: [{ path: '$.templateId' }] } } },
    })
  })

  test('carries what drew the views (C2)', () => {
    expect(parseRenderUpload({ value: { seq: 3, renders, templateVersion: 2, compilerVersion: 1 } })).toMatchObject({
      ok: true,
      stamp: { templateVersion: 2, compilerVersion: 1 },
    })
  })

  test.each([
    [{ seq: 0, renders }, '$.seq'],
    [{ seq: 1, renders: renders.slice(1) }, '$.renders'],
    // The three views publications used before #179 are no longer enough.
    [{ seq: 1, renders: renders.slice(0, 3) }, '$.renders'],
    [{ seq: 1, renders: [...renders.slice(0, 4), { kind: 'view_front', data: 'AAAA' }] }, '$.renders[4].kind'],
    [{ seq: 1, renders: [{ kind: 'atlas', data: 'AAAA' }, ...renders.slice(1)] }, '$.renders[0]'],
    [{ seq: 1, renders, ownerId: 'x' }, '$.ownerId'],
    [{ seq: 1, renders, templateVersion: 0 }, '$.templateVersion'],
    [{ seq: 1, renders, templateVersion: '2' }, '$.templateVersion'],
    [{ seq: 1, renders, compilerVersion: 1.5 }, '$.compilerVersion'],
    [{ seq: 1, renders, compilerVersion: 1001 }, '$.compilerVersion'],
    [{ seq: 1, renders, stillVersion: 0 }, '$.stillVersion'],
    [{ seq: 1, renders, stillVersion: '2' }, '$.stillVersion'],
  ])('refuses %j at %s', (value, path) => {
    const result = parseRenderUpload({ value })

    expect(result.ok).toBe(false)
    expect(result.ok ? null : result.error.body.error.issues?.[0]?.path).toBe(path)
  })

  test('takes the on-figure and colourway pictures after the five views (published looks)', () => {
    const extras = [
      { kind: 'look_front', data: 'AAAA' },
      { kind: 'look_back', data: 'AAAA' },
      { kind: 'colourway_2', data: 'AAAA' },
    ]
    expect(parseRenderUpload({ value: { seq: 3, renders: [...renders, ...extras] } })).toMatchObject({
      ok: true,
      renders: [...renders, ...extras],
    })
  })

  test('one upload carries at most the five views and every extra, thirteen pictures', () => {
    expect(MAX_RENDER_UPLOAD).toBe(13)
    const all = [...PUBLIC_RENDER_KINDS, ...EXTRA_RENDER_KINDS].map((kind) => ({ kind, data: 'AAAA' }))
    expect(parseRenderUpload({ value: { seq: 1, renders: all } }).ok).toBe(true)
  })

  test.each([
    // The extras never stand in for a view.
    [{ seq: 1, renders: [...renders.slice(1), { kind: 'look_front', data: 'AAAA' }] }, '$.renders'],
    [{ seq: 1, renders: [...renders, { kind: 'colourway_5', data: 'AAAA' }] }, '$.renders[5]'],
    [{ seq: 1, renders: [...renders, { kind: 'look_front', data: 'AAAA' }, { kind: 'look_front', data: 'AAAA' }] }, '$.renders[6].kind'],
    [{ seq: 1, renders: [...renders, ...Array.from({ length: 9 }, () => ({ kind: 'look_back', data: 'AAAA' }))] }, '$.renders'],
  ])('refuses extras %j at %s', (value, path) => {
    const result = parseRenderUpload({ value })

    expect(result.ok).toBe(false)
    expect(result.ok ? null : result.error.body.error.issues?.[0]?.path).toBe(path)
  })

  test('public images and pages are never cached (#183)', () => {
    expect(PUBLIC_CACHE_CONTROL).toBe('no-store')
  })
})

describe('unofferedRender (published looks)', () => {
  const kinds = (...list: string[]) => list.map((kind) => ({ kind: kind as (typeof EXTRA_RENDER_KINDS)[number] }))

  test('the five views alone are always offered', () => {
    expect(unofferedRender({ renders: renders, hasFigure: false, colourwayCount: 0 })).toBeNull()
  })

  test('a look needs the version to have a figure', () => {
    expect(unofferedRender({ renders: kinds('look_front', 'look_back'), hasFigure: true, colourwayCount: 0 })).toBeNull()
    expect(unofferedRender({ renders: kinds('look_back'), hasFigure: false, colourwayCount: 0 })).toEqual({
      path: '$.renders[0].kind',
      message: 'this version has no figure',
    })
  })

  test('a colourway picture needs that colourway', () => {
    expect(unofferedRender({ renders: kinds('colourway_2', 'colourway_3'), hasFigure: false, colourwayCount: 3 })).toBeNull()
    expect(unofferedRender({ renders: kinds('colourway_2', 'colourway_3'), hasFigure: false, colourwayCount: 2 })).toMatchObject({
      path: '$.renders[1].kind',
    })
    expect(unofferedRender({ renders: kinds('colourway_2'), hasFigure: true, colourwayCount: 0 })).not.toBeNull()
    // A colourway's back is offered exactly when its front is.
    expect(unofferedRender({ renders: kinds('colourway_2', 'colourway_2_back'), hasFigure: false, colourwayCount: 2 })).toBeNull()
    expect(unofferedRender({ renders: kinds('colourway_3_back'), hasFigure: false, colourwayCount: 2 })).toMatchObject({
      message: 'this version has no such colourway',
    })
  })

  test('colourway kinds count from the second, as "Colourway 2" does', () => {
    expect([0, 1, 2, 3, 4].map((index) => colourwayRenderKind(index))).toEqual([null, 'colourway_2', 'colourway_3', 'colourway_4', null])
  })
})

describe('publicImagePath', () => {
  test('defaults to the current front view, a stable link for previews', () => {
    expect(publicImagePath({ slug: '0123456789abcdef' })).toBe('/api/flp/public/0123456789abcdef/image')
  })

  test('pins the view and version for the public page', () => {
    expect(publicImagePath({ slug: '0123456789abcdef', kind: 'view_back', seq: 4 })).toBe(
      '/api/flp/public/0123456789abcdef/image?view=view_back&seq=4',
    )
  })
})

describe('publicDesignPayload', () => {
  const published = (kinds: readonly string[]): PublishedDesign => ({
    designId: '00000000-0000-4000-8000-000000000001',
    garmentId: 'tee',
    slug: '0123456789abcdef',
    title: 'Tee',
    displayName: null,
    seq: 2,
    publishedAt: '2026-10-31T10:00:00.000Z',
    renderPaths: new Map(kinds.map((kind) => [kind, `owner/design/v2/${kind}.jpg`])),
    listed: true,
  })

  test('a public publication says nothing about its audience', () => {
    expect(publicDesignPayload({ published: published(PUBLIC_RENDER_KINDS) })).not.toHaveProperty('linkOnly')
  })

  test('a link-only publication tells the page to offer no voting, comments or remix', () => {
    const payload = publicDesignPayload({ published: { ...published(PUBLIC_RENDER_KINDS), listed: false } })

    expect(payload.linkOnly).toBe(true)
  })

  test('carries the licence and the designer’s public name, for the page’s credit', () => {
    const payload = publicDesignPayload({ published: { ...published(PUBLIC_RENDER_KINDS), displayName: 'Mina', licence: 'cc_by_nc_4' } })

    expect(payload).toMatchObject({ displayName: 'Mina', licence: 'cc_by_nc_4' })
  })

  test('a publication from before licences, or with an unknown one, reads as all rights reserved', () => {
    expect(publicDesignPayload({ published: published(PUBLIC_RENDER_KINDS) }).licence).toBe('all_rights_reserved')
    expect(
      publicDesignPayload({ published: { ...published(PUBLIC_RENDER_KINDS), licence: 'cc0' as unknown as PublishedDesign['licence'] } }).licence,
    ).toBe('all_rights_reserved')
    expect(licenceOf({ value: undefined })).toBe('all_rights_reserved')
  })

  test('a link-only publication never offers a CC licence, whatever is stored', () => {
    const payload = publicDesignPayload({ published: { ...published(PUBLIC_RENDER_KINDS), listed: false, licence: 'cc_by_4' } })

    expect(payload.licence).toBe('all_rights_reserved')
  })

  test('a three-view publication (before #179) lists only its three views', () => {
    const payload = publicDesignPayload({ published: published(BASE_PUBLIC_RENDER_KINDS) })

    expect(Object.keys(payload.renders)).toEqual([...BASE_PUBLIC_RENDER_KINDS])
    expect(payload.renders.view_left).toBeUndefined()
  })

  test('a five-view publication lists the sleeves too, pinned to the version', () => {
    const payload = publicDesignPayload({ published: published(PUBLIC_RENDER_KINDS) })

    expect(Object.keys(payload.renders)).toEqual([...PUBLIC_RENDER_KINDS])
    expect(payload.renders.view_left).toBe('/api/flp/public/0123456789abcdef/image?view=view_left&seq=2')
  })

  test('lists the on-figure and colourway pictures a version has, after the views', () => {
    const payload = publicDesignPayload({ published: published([...PUBLIC_RENDER_KINDS, 'look_front', 'look_back', 'colourway_2', 'og']) })

    expect(Object.keys(payload.renders)).toEqual([...PUBLIC_RENDER_KINDS, 'look_front', 'look_back', 'colourway_2'])
    expect(payload.renders.look_front).toBe('/api/flp/public/0123456789abcdef/image?view=look_front&seq=2')
  })

  test('never lists other artifact kinds', () => {
    const payload = publicDesignPayload({ published: published([...BASE_PUBLIC_RENDER_KINDS, 'atlas']) })

    expect(Object.keys(payload.renders)).toEqual([...BASE_PUBLIC_RENDER_KINDS])
  })
})

describe('readPublicDesign', () => {
  function adminAnswering(answer: { data: unknown; error: unknown }) {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => answer,
    }

    return { from: () => query } as unknown as SupabaseClient
  }

  const respond = ({ status, body }: { status: number; body?: unknown }) => Response.json(body, { status })

  test('a design that is not published is a 404', async () => {
    const response = await readPublicDesign({
      admin: adminAnswering({ data: null, error: null }),
      slug: '3f9a1c22b7e04d11',
      respond,
    })

    expect(response.status).toBe(404)
  })

  test('a database failure is a 500, not "not published"', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await readPublicDesign({
      admin: adminAnswering({ data: null, error: { message: 'connection refused' } }),
      slug: '3f9a1c22b7e04d11',
      respond,
    })

    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('connection refused')
    quiet.mockRestore()
  })
})

describe('uploadRenders (C2)', () => {
  const OWNER = '11111111-1111-4111-8111-111111111111'
  const DESIGN = '22222222-2222-4222-8222-222222222222'

  function base64({ bytes }: { bytes: Uint8Array }) {
    let binary = ''
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte)
    })
    return btoa(binary)
  }

  const jpegs = PUBLIC_RENDER_KINDS.map((kind) => ({ kind, data: base64({ bytes: TINY_JPEG }) }))

  const TINY_JPEG_SHA256 = (async () =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(TINY_JPEG)))]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join(''))()

  /**
   * An in-memory stand-in for the two clients: one owned design whose
   * `ready` views are stored intact, except the kinds listed in `broken`.
   */
  async function fakeStore({
    ready,
    broken = [],
    version = {},
  }: {
    /** `stillVersion` is the studio that drew it; left out, none was recorded. */
    ready: Array<{ kind: string; seq: number; stillVersion?: number }>
    broken?: string[]
    /** What the saved version offers: its figure and colourways. */
    version?: { avatar_id?: string; colourways?: unknown[] }
  }) {
    const sha256 = await TINY_JPEG_SHA256
    const rows = ready.map((row) => ({
      design_id: DESIGN,
      version_seq: row.seq,
      kind: row.kind,
      status: 'ready',
      storage_path: `${OWNER}/${DESIGN}/v${row.seq}/${row.kind}.jpg`,
      sha256,
      template_version: 1 as number | null,
      compiler_version: 1 as number | null,
      still_version: (row.stillVersion ?? null) as number | null,
    }))
    const files = new Map(
      rows
        .filter((row) => !broken.includes(row.kind))
        .map((row) => [row.storage_path, new Uint8Array(TINY_JPEG)] as const),
    )
    const uploads: string[] = []
    const removed: string[] = []

    function query(table: string) {
      const filters: Array<[string, unknown]> = []
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          filters.push([column, value])
          return builder
        },
        maybeSingle: async () => ({
          data: table === 'designs' ? { id: DESIGN, owner_id: OWNER, head_seq: 2, title: 'Tee' } : { seq: 2, ...version },
          error: null,
        }),
        then: (resolve: (value: unknown) => void) =>
          resolve({
            data: rows.filter((row) => filters.every(([column, value]) => (row as Record<string, unknown>)[column] === value)),
            error: null,
          }),
        upsert: async (row: (typeof rows)[number]) => {
          const at = rows.findIndex(
            (existing) =>
              existing.design_id === row.design_id && existing.version_seq === row.version_seq && existing.kind === row.kind,
          )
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
          upload: async (path: string, bytes: Uint8Array<ArrayBuffer>) => {
            uploads.push(path)
            files.set(path, bytes)
            return { error: null }
          },
          download: async (path: string) => {
            const bytes = files.get(path)
            return bytes ? { data: new Blob([bytes]), error: null } : { data: null, error: { message: 'Object not found' } }
          },
          remove: async (paths: string[]) => {
            for (const path of paths) {
              removed.push(path)
              files.delete(path)
            }
            return { data: [], error: null }
          },
        }),
      },
    } as unknown as SupabaseClient

    return { client, rows, uploads, removed, files }
  }

  const respond = ({ status, body }: { status: number; body?: unknown }) => Response.json(body, { status })

  test('a new version\'s views are stored with what drew them', async () => {
    const store = await fakeStore({ ready: [] })
    const response = await uploadRenders({
      value: { seq: 2, renders: jpegs, templateVersion: 2, compilerVersion: 1 },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ seq: 2, kinds: [...PUBLIC_RENDER_KINDS], kept: [] })
    expect(store.uploads).toHaveLength(PUBLIC_RENDER_KINDS.length)
    expect(store.rows.map((row) => [row.kind, row.template_version, row.compiler_version])).toEqual(
      PUBLIC_RENDER_KINDS.map((kind) => [kind, 2, 1]),
    )
  })

  test('republishing a version keeps its views: no file or row is replaced', async () => {
    const store = await fakeStore({ ready: PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 2 })) })
    const before = structuredClone(store.rows)
    const response = await uploadRenders({
      value: { seq: 2, renders: jpegs, templateVersion: 3, compilerVersion: 2 },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ kept: [...PUBLIC_RENDER_KINDS] })
    expect(store.uploads).toEqual([])
    expect(store.rows).toEqual(before)
  })

  test('a version missing its sleeves gets them, and its first three views stay', async () => {
    const store = await fakeStore({ ready: BASE_PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 2 })) })
    const before = structuredClone(store.rows)
    const response = await uploadRenders({
      value: { seq: 2, renders: jpegs, templateVersion: 2, compilerVersion: 1 },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(await response.json()).toMatchObject({ kept: [...BASE_PUBLIC_RENDER_KINDS] })
    expect(store.uploads).toEqual([`${OWNER}/${DESIGN}/v2/view_left.jpg`, `${OWNER}/${DESIGN}/v2/view_right.jpg`])
    expect(store.rows.slice(0, 3)).toEqual(before)
  })

  test('a ready view whose stored file is gone is replaced, so republishing still repairs it', async () => {
    const store = await fakeStore({ ready: PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 2 })), broken: ['view_back'] })
    const response = await uploadRenders({
      value: { seq: 2, renders: jpegs, templateVersion: 2, compilerVersion: 2 },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(await response.json()).toMatchObject({ kept: PUBLIC_RENDER_KINDS.filter((kind) => kind !== 'view_back') })
    expect(store.uploads).toEqual([`${OWNER}/${DESIGN}/v2/view_back.jpg`])
    expect(store.rows.find((row) => row.kind === 'view_back')).toMatchObject({ compiler_version: 2 })
  })

  test('pictures from an older studio are replaced by a newer one, beside the old file, which then goes (refresh)', async () => {
    const store = await fakeStore({
      ready: [
        ...PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 2 })),
        { kind: 'look_front', seq: 2, stillVersion: STILL_RENDERER_VERSION },
      ],
      version: { avatar_id: 'ava' },
    })
    const lookBefore = structuredClone(store.rows.find((row) => row.kind === 'look_front'))
    const response = await uploadRenders({
      value: {
        seq: 2,
        renders: [...jpegs, { kind: 'look_front', data: base64({ bytes: TINY_JPEG }) }],
        stillVersion: STILL_RENDERER_VERSION,
      },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(response.status).toBe(201)
    // The picture already from this studio is kept, write-once as before.
    expect(await response.json()).toMatchObject({ kept: ['look_front'] })
    expect(store.rows.find((row) => row.kind === 'look_front')).toEqual(lookBefore)
    const refreshed = PUBLIC_RENDER_KINDS.map((kind) => `${OWNER}/${DESIGN}/v2/${kind}-s${STILL_RENDERER_VERSION}.jpg`)
    expect(store.uploads).toEqual(refreshed)
    expect(store.rows.filter((row) => row.kind !== 'look_front').map((row) => [row.storage_path, row.still_version])).toEqual(
      refreshed.map((path) => [path, STILL_RENDERER_VERSION]),
    )
    // The old files go once their rows have moved.
    expect(store.removed).toEqual(PUBLIC_RENDER_KINDS.map((kind) => `${OWNER}/${DESIGN}/v2/${kind}.jpg`))
    expect(refreshed.every((path) => store.files.has(path))).toBe(true)
  })

  test('a second refresh from the same studio changes nothing', async () => {
    const store = await fakeStore({
      ready: PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 2, stillVersion: STILL_RENDERER_VERSION })),
    })
    const before = structuredClone(store.rows)
    await uploadRenders({
      value: { seq: 2, renders: jpegs, stillVersion: STILL_RENDERER_VERSION },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(store.uploads).toEqual([])
    expect(store.removed).toEqual([])
    expect(store.rows).toEqual(before)
  })

  test('a tab that records no studio never replaces older pictures', async () => {
    const store = await fakeStore({ ready: PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 2 })) })
    const before = structuredClone(store.rows)
    await uploadRenders({ value: { seq: 2, renders: jpegs }, admin: store.client, asUser: store.client, designId: DESIGN, respond })

    expect(store.uploads).toEqual([])
    expect(store.rows).toEqual(before)
  })

  test('another version\'s ready views never stop this one being stored', async () => {
    const store = await fakeStore({ ready: PUBLIC_RENDER_KINDS.map((kind) => ({ kind, seq: 1 })) })
    const before = structuredClone(store.rows)
    await uploadRenders({ value: { seq: 2, renders: jpegs }, admin: store.client, asUser: store.client, designId: DESIGN, respond })

    expect(store.uploads).toHaveLength(PUBLIC_RENDER_KINDS.length)
    expect(store.uploads.every((path) => path.includes('/v2/'))).toBe(true)
    expect(store.rows.slice(0, 5)).toEqual(before)
    // A tab opened before C2 sends no stamp; its views are stored unstamped.
    expect(store.rows.slice(5).map((row) => row.template_version)).toEqual(PUBLIC_RENDER_KINDS.map(() => null))
  })

  test('a version with a figure and colourways stores their pictures beside the views (published looks)', async () => {
    const store = await fakeStore({ ready: [], version: { avatar_id: 'ava', colourways: [{}, {}, {}] } })
    const extras = (['look_front', 'look_back', 'colourway_2', 'colourway_3'] as const).map((kind) => ({
      kind,
      data: base64({ bytes: TINY_JPEG }),
    }))
    const response = await uploadRenders({
      value: { seq: 2, renders: [...jpegs, ...extras] },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(response.status).toBe(201)
    expect(store.uploads.slice(5)).toEqual(extras.map(({ kind }) => `${OWNER}/${DESIGN}/v2/${kind}.jpg`))
  })

  test('a picture of something the version doesn\'t offer is refused, and nothing is stored', async () => {
    const store = await fakeStore({ ready: [], version: { colourways: [{}, {}] } })
    const response = await uploadRenders({
      value: { seq: 2, renders: [...jpegs, { kind: 'look_front', data: base64({ bytes: TINY_JPEG }) }] },
      admin: store.client,
      asUser: store.client,
      designId: DESIGN,
      respond,
    })

    expect(response.status).toBe(422)
    expect(JSON.stringify(await response.json())).toContain('this version has no figure')
    expect(store.uploads).toEqual([])
  })
})

describe('a failed read is not "missing" (tech pass, Dec 2026)', () => {
  const DESIGN = '00000000-0000-4000-8000-000000000001'
  const respond = ({ status, body }: { status: number; body?: unknown }) => Response.json(body ?? null, { status })

  /** Answers each table with its rows, or fails the tables in `failing`; counts reads per table. */
  function client({ rows, failing = [] }: { rows: Record<string, Record<string, unknown>[]>; failing?: string[] }) {
    const reads: string[] = []
    const answer = (table: string) =>
      failing.includes(table) ? { data: null, error: { code: '57014', message: 'timeout' } } : { data: rows[table] ?? [], error: null }
    const from = (table: string) => {
      reads.push(table)
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => {
          const { data, error } = answer(table)
          return { data: data?.[0] ?? null, error }
        },
        then: (resolve: (value: unknown) => void) => resolve(answer(table)),
      }
      return builder
    }
    const files = new Map<string, Blob>()
    return {
      reads,
      files,
      client: {
        from,
        storage: { from: () => ({ download: async (path: string) => ({ data: files.get(path) ?? null, error: files.has(path) ? null : { message: 'missing' } }) }) },
      } as unknown as SupabaseClient & { from: typeof from },
    }
  }

  test.each(['designs', 'publications'])('the owner’s publication panel: a failed %s read is a 500', async (table) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client: asUser } = client({ rows: { designs: [{ id: DESIGN, owner_id: 'o', head_seq: 2, title: 'Tee' }] }, failing: [table] })
    const response = await readOwnerPublication({ asUser, designId: DESIGN, respond })

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: { code: 'internal', message: 'Something went wrong' } })
  })

  test('a public view is checked against the hash read with its path: one read of the renders', async () => {
    const slug = '0123456789abcdef'
    const path = `o/${DESIGN}/v2/view_front.jpg`
    const bytes = new Uint8Array(TINY_JPEG)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    const renderRows = (front: string) =>
      BASE_PUBLIC_RENDER_KINDS.map((kind) => ({ kind, storage_path: kind === 'view_front' ? path : `${kind}.jpg`, sha256: kind === 'view_front' ? front : 'x' }))
    const publication = { slug, design_id: DESIGN, owner_id: 'o', version_seq: 2, title: 'Tee', display_name: null, published_at: '2026-12-01T00:00:00Z', status: 'published' }

    const intact = client({ rows: { publications: [publication], render_artifacts: renderRows(hash) } })
    intact.files.set(path, new Blob([bytes], { type: 'image/jpeg' }))
    const served = await readPublicImage({ admin: intact.client, slug, search: new URLSearchParams() })

    expect(served.status).toBe(200)
    expect(intact.reads.filter((table) => table === 'render_artifacts')).toHaveLength(1)

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const changed = client({ rows: { publications: [publication], render_artifacts: renderRows('0'.repeat(64)) } })
    changed.files.set(path, new Blob([bytes], { type: 'image/jpeg' }))

    expect((await readPublicImage({ admin: changed.client, slug, search: new URLSearchParams() })).status).toBe(404)
  })

  test('a listed design’s picture may sit on Vercel’s edge for five minutes; a link-only one, or a 404, never', async () => {
    const slug = '0123456789abcdef'
    const path = `o/${DESIGN}/v2/view_front.jpg`
    const bytes = new Uint8Array(TINY_JPEG)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    const renderRows = BASE_PUBLIC_RENDER_KINDS.map((kind) => ({ kind, storage_path: kind === 'view_front' ? path : `${kind}.jpg`, sha256: kind === 'view_front' ? hash : 'x' }))
    const publication = (status: string) => ({ slug, design_id: DESIGN, owner_id: 'o', version_seq: 2, title: 'Tee', display_name: null, published_at: '2026-12-01T00:00:00Z', status })
    const serve = async ({ status, search = 'seq=2' }: { status: string; search?: string }) => {
      const stub = client({ rows: { publications: [publication(status)], render_artifacts: renderRows } })
      stub.files.set(path, new Blob([bytes], { type: 'image/jpeg' }))
      return readPublicImage({ admin: stub.client, slug, search: new URLSearchParams(search) })
    }

    const listed = await serve({ status: 'published' })
    expect(listed.status).toBe(200)
    // The browser asks again every time; only the edge keeps it, tagged for the purge.
    expect(listed.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
    expect(listed.headers.get('Vercel-CDN-Cache-Control')).toBe(`max-age=${PUBLIC_IMAGE_EDGE_SECONDS}`)
    expect(PUBLIC_IMAGE_EDGE_SECONDS).toBe(300)
    expect(listed.headers.get('Vercel-Cache-Tag')).toBe(publicImageCacheTag({ slug }))
    expect(listed.headers.get('Cache-Control')).not.toMatch(/s-maxage|stale-while-revalidate/)

    const linkOnly = await serve({ status: 'unlisted' })
    expect(linkOnly.status).toBe(200)
    expect(linkOnly.headers.get('Cache-Control')).toBe(PUBLIC_CACHE_CONTROL)
    expect(linkOnly.headers.get('Vercel-CDN-Cache-Control')).toBeNull()
    expect(linkOnly.headers.get('Vercel-Cache-Tag')).toBeNull()

    for (const gone of [await serve({ status: 'revoked' }), await serve({ status: 'published', search: 'seq=1' })]) {
      expect(gone.status).toBe(404)
      expect(gone.headers.get('Cache-Control')).toBe('no-store')
      expect(gone.headers.get('Vercel-CDN-Cache-Control')).toBeNull()
    }
  })
})
