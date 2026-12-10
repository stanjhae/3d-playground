import { beforeEach, describe, expect, test } from 'vitest'

import { useSessionStore } from './auth/session-store'
import { createEmptyCanonicalDocument } from './canonical-document'
import { getAssetSources, getCanonicalDocument, useEditorStore } from './editor-store'
import { imagesReady } from './save-controller'
import { listAssets } from './flp-api/assets'
import { resolveUploadedSources, reuseUpload, uploadForStudio, uploadedAssetIds } from './uploaded-images'

const ASSET = 'asset_0123456789abcdef'
const DESIGN = '0f6e8b8c-3c1d-4f7a-9a52-2f1c5b7e9d10'
const store = () => useEditorStore.getState()

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const READY = {
  assetId: ASSET,
  status: 'ready',
  mimeType: 'image/png',
  width: 400,
  height: 200,
  byteSize: 10,
  sha256: 'x',
  readUrl: 'https://storage.test/signed/read',
  readUrlExpiresIn: 600,
}

function fakeServer() {
  const calls: string[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url}`)

    if (url === '/api/flp/assets' && init?.method === 'POST') {
      return json({ assetId: ASSET, status: 'staged', upload: { url: 'https://storage.test/put', method: 'PUT', maxBytes: 1 } })
    }

    if (url === 'https://storage.test/put') {
      return new Response(null, { status: 200 })
    }

    if (url === `/api/flp/assets/${ASSET}/finalize` || url === `/api/flp/assets/${ASSET}`) {
      return json(READY)
    }

    if (url === READY.readUrl) {
      return new Response(new Blob(['png']), { status: 200 })
    }

    return json({ error: { code: 'not_found', message: 'no' } }, 404)
  }) as typeof fetch

  return { calls, fetchImpl }
}

describe('editor uploads (S01 #170)', () => {
  beforeEach(() => {
    useSessionStore.setState({
      status: 'signed-in',
      account: { userId: 'user-a', email: null },
      accessToken: 't',
      accountEpoch: 1,
    })
    store().reset()
    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: DESIGN, headSeq: 1, title: 'Tee' },
    })
  })

  test('an upload resolves to the ready asset id, its natural aspect and a drawable source', async () => {
    const server = fakeServer()
    const result = await uploadForStudio({ file: new Blob(['png']), fetchImpl: server.fetchImpl, createUrl: () => 'blob:x' })

    expect(result).toEqual({ ok: true, data: { assetId: ASSET, aspect: 2, src: 'blob:x' } })
    expect(server.calls).toContain(`GET ${READY.readUrl}`)
  })

  test('a failed upload places nothing', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('offline')
    }) as typeof fetch
    const before = store().revision
    const result = await uploadForStudio({ file: new Blob(['png']), fetchImpl })

    expect(result.ok).toBe(false)
    expect(store().revision).toBe(before)
  })

  test('an upload or reuse that lands after an account switch frees its object URL', async () => {
    const revoked: string[] = []
    const switching = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await fakeServer().fetchImpl(input, init)

      if (String(input) === READY.readUrl) {
        useSessionStore.setState((state) => ({ account: { userId: 'user-b', email: null }, accountEpoch: state.accountEpoch + 1 }))
      }

      return response
    }) as typeof fetch

    const uploaded = await uploadForStudio({
      file: new Blob(['png']),
      fetchImpl: switching,
      createUrl: () => 'blob:late',
      revokeUrl: (url) => revoked.push(url),
    })
    expect(uploaded).toMatchObject({ ok: false, code: 'account-changed' })

    const reused = await reuseUpload({
      upload: READY,
      fetchImpl: switching,
      createUrl: () => 'blob:late-again',
      revokeUrl: (url) => revoked.push(url),
    })
    expect(reused).toMatchObject({ ok: false, code: 'account-changed' })
    expect(revoked).toEqual(['blob:late', 'blob:late-again'])
  })

  test('the placed layer stores the real asset id and renders from the registered source', () => {
    store().addUploadedImage({ assetId: ASSET, aspect: 2, src: 'blob:x' })

    const layer = getCanonicalDocument().panels.front.layers.find((entry) => entry.kind === 'image')
    expect(layer).toMatchObject({ kind: 'image', assetId: ASSET, aspect: 2 })
    expect(getAssetSources()[ASSET]).toBe('blob:x')
    expect(store().document.layers).toContainEqual(expect.objectContaining({ kind: 'graphic', src: 'blob:x' }))
    // A ready upload does not hold autosave back.
    expect(imagesReady({ document: getCanonicalDocument() })).toBe(true)
  })

  test('a duplicated upload keeps its asset id and aspect', () => {
    store().addUploadedImage({ assetId: ASSET, aspect: 2, src: 'blob:x' })
    const placed = store().selectedLayerId!
    store().duplicateLayer({ layerId: placed })

    const images = getCanonicalDocument().panels.front.layers.filter((entry) => entry.kind === 'image')
    expect(images).toHaveLength(2)
    expect(images.every((entry) => entry.kind === 'image' && entry.assetId === ASSET && entry.aspect === 2)).toBe(true)
    expect(store().document.layers.filter((entry) => entry.kind === 'graphic' && entry.aspect === 2)).toHaveLength(2)
  })

  test('a reopened design resolves its uploads without a new revision', async () => {
    const document = createEmptyCanonicalDocument()
    document.panels.front.layers.push({
      id: 'img', kind: 'image', visible: true, opacity: 1, x: 0.5, y: 0.5, scale: 0.3, rotation: 0,
      assetId: ASSET, aspect: 2,
    })
    store().loadCanonical({ document, cloud: { designId: DESIGN, headSeq: 2, title: 'Tee' } })
    const revision = store().revision

    expect(uploadedAssetIds({ document })).toEqual([ASSET])
    // Until the bytes arrive the image is a placeholder (#154).
    expect(store().document.layers).toContainEqual(
      expect.objectContaining({ kind: 'graphic', src: '', missing: true }),
    )

    const sources = await resolveUploadedSources({ document, fetchImpl: fakeServer().fetchImpl, createUrl: () => 'blob:y' })
    store().registerAssetSources({ sources })

    expect(store().document.layers).toContainEqual(expect.objectContaining({ kind: 'graphic', src: 'blob:y' }))
    expect(store().revision).toBe(revision)
  })

  test('the Uploads tray lists earlier uploads and places one without uploading again', async () => {
    const calls: string[] = []
    const item = { ...READY, createdAt: '2026-12-01T09:00:00.000000+00:00' }
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push(`${init?.method ?? 'GET'} ${url}`)

      if (url === '/api/flp/assets?before=2026-12-02T00%3A00%3A00Z&limit=10') {
        return json({ items: [item], readUrlExpiresIn: 600, nextBefore: null })
      }

      return url === READY.readUrl ? new Response(new Blob(['png'])) : json({ error: { code: 'not_found', message: 'no' } }, 404)
    }) as typeof fetch

    const listed = await listAssets({ before: '2026-12-02T00:00:00Z', limit: 10, fetchImpl })
    expect(listed).toMatchObject({ ok: true, data: { items: [{ assetId: ASSET, width: 400, height: 200 }], nextBefore: null } })

    const reused = await reuseUpload({ upload: item, fetchImpl, createUrl: () => 'blob:again' })
    expect(reused).toEqual({ ok: true, data: { assetId: ASSET, aspect: 2, src: 'blob:again' } })
    expect(calls.some((call) => call.startsWith('POST'))).toBe(false)
  })

  test('removing a background points the image at the new upload in one undo step', () => {
    store().addUploadedImage({ assetId: ASSET, aspect: 2, src: 'blob:original' })
    const layerId = store().selectedLayerId!
    const cleared = 'asset_fedcba9876543210'

    expect(store().replaceUploadedImage({ layerId, assetId: cleared, src: 'blob:cleared' })).toBe(true)
    expect(getCanonicalDocument().panels.front.layers.find((layer) => layer.id === layerId)).toMatchObject({ assetId: cleared, aspect: 2 })
    expect(store().document.layers).toContainEqual(expect.objectContaining({ id: layerId, src: 'blob:cleared' }))

    store().undoLast()
    expect(getCanonicalDocument().panels.front.layers.find((layer) => layer.id === layerId)).toMatchObject({ assetId: ASSET })
    expect(store().document.layers).toContainEqual(expect.objectContaining({ id: layerId, src: 'blob:original' }))
  })

  test('only an uploaded image can have its asset replaced', () => {
    store().addText({ content: 'Hi', face: 'sans', scale: 0.2 })
    const word = store().selectedLayerId!

    expect(store().replaceUploadedImage({ layerId: word, assetId: ASSET, src: 'blob:x' })).toBe(false)
    expect(store().replaceUploadedImage({ layerId: 'nope', assetId: ASSET, src: 'blob:x' })).toBe(false)
  })
})
