import { beforeEach, describe, expect, test } from 'vitest'

import type { CanonicalDocument } from './canonical-document'
import { parseCreateSearch } from './create-search'
import {
  adoptDesignStart,
  blankDocumentFor,
  draftHasWork,
  resumeDesignStart,
  startDesignFromGarment,
  startDesignHref,
  takeMadeInPlace,
  useDesignStart,
} from './design-start'
import { useEditorStore } from './editor-store'
import type { FlpResult } from './flp-api/client'
import type { VersionResponse } from './flp-api/contract'

const store = () => useEditorStore.getState()

type Request = { mutationKey: string; title: string; content: CanonicalDocument }

/** A stand-in server: one row per mutation key, as `flp_create_design` keeps them. */
function server({ fail }: { fail?: { code: string; message: string } } = {}) {
  const rows = new Map<string, { id: string; hash: string }>()
  const calls: Request[] = []

  const createDesign = async (request: Request): Promise<FlpResult<VersionResponse>> => {
    calls.push(request)
    await new Promise((resolve) => setTimeout(resolve, 0))

    if (fail) {
      return { ok: false, ...fail } as FlpResult<VersionResponse>
    }

    const hash = JSON.stringify(request.content)
    const row = rows.get(request.mutationKey) ?? { id: crypto.randomUUID(), hash }
    expect(row.hash, 'a key is never reused with other content').toBe(hash)
    rows.set(request.mutationKey, row)
    return { ok: true, data: { designId: row.id, seq: 1, kind: 'checkpoint', contentHash: 'sha256:x', restoredFromSeq: null, createdAt: '2026-12-19T10:00:00Z' } }
  }

  return { rows, calls, createDesign }
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

describe('a garment tap starts a draft, not a design (17 Dec)', () => {
  beforeEach(() => {
    store().reset()
    useDesignStart.setState({ status: 'draft', message: null, blocked: false })
  })

  test('the tile opens /create on the garment, as a fresh draft', () => {
    expect(startDesignHref({ garmentId: 'hoodie' })).toBe('/create?step=select&garment=hoodie&fresh=1')
    expect(parseCreateSearch({ search: { garment: 'hoodie', step: 'select', fresh: 1 } })).toMatchObject({ garment: 'hoodie', fresh: true })
    // `fresh` means nothing beside a design, or without a garment.
    expect(parseCreateSearch({ search: { fresh: 1 } }).fresh).toBeUndefined()
    expect(parseCreateSearch({ search: { garment: 'tee', fresh: 1, cloud: '0f6e8b8c-3c1d-4f7a-9a52-2f1c5b7e9d10' } }).fresh).toBeUndefined()
  })

  test('starting drops the open cloud design, so the garment can change, and makes no row', () => {
    const api = server()
    store().loadCanonical({ document: blankDocumentFor({ garmentId: 'tee' })!, cloud: { designId: crypto.randomUUID(), headSeq: 3, title: 'Old' } })
    const visits: unknown[] = []

    startDesignFromGarment({ garmentId: 'hoodie', navigate: (to) => visits.push(to) })

    expect(store().cloud).toBeNull()
    expect(store().garmentId).toBe('hoodie')
    expect(visits).toEqual([{ to: '/create', search: { garment: 'hoodie', step: 'select', fresh: true } }])
    expect(api.calls).toHaveLength(0)

    // Still changeable: nothing is saved yet.
    store().setGarmentId({ garmentId: 'tee' })
    expect(store().garmentId).toBe('tee')
    expect(draftHasWork()).toBe(false)
  })

  test('a blank draft has no work; the first real change has', () => {
    startDesignFromGarment({ garmentId: 'tee', navigate: () => {} })
    expect(draftHasWork()).toBe(false)
    store().applyBaseColor({ color: '#224466' })
    expect(draftHasWork()).toBe(true)
  })

  test('the first change makes exactly one design, however often it is asked', async () => {
    const api = server()
    const storage = memoryStorage()
    startDesignFromGarment({ garmentId: 'tee', navigate: () => {} })
    expect(api.calls).toHaveLength(0)

    store().applyBaseColor({ color: '#224466' })
    const revision = store().revision
    const results = await Promise.all([1, 2, 3].map(() => adoptDesignStart({ storage, createDesign: api.createDesign })))

    expect(api.calls).toHaveLength(1)
    expect(api.rows.size).toBe(1)
    const designId = [...api.rows.values()][0]!.id
    expect(results).toEqual([1, 2, 3].map(() => ({ ok: true, designId })))
    // The studio carries on with the same document, now saved to the new design.
    expect(store().cloud).toMatchObject({ designId, headSeq: 1, savedRevision: revision })
    expect(takeMadeInPlace({ designId })).toBe(true)
    expect(takeMadeInPlace({ designId })).toBe(false)

    // Later changes are autosave's: no second create.
    store().applyBaseColor({ color: '#664422' })
    await adoptDesignStart({ storage, createDesign: api.createDesign })
    expect(api.calls).toHaveLength(1)
    expect(draftHasWork()).toBe(false)
  })

  test('a reload while the create is in flight sends the same request again: still one design', async () => {
    const api = server()
    const storage = memoryStorage()
    startDesignFromGarment({ garmentId: 'tee', navigate: () => {} })
    store().applyBaseColor({ color: '#224466' })

    // The request leaves; the page reloads before the answer is read.
    const lost = adoptDesignStart({ storage, createDesign: api.createDesign })
    const pending = storage.getItem('flv:design-start')
    expect(pending).not.toBeNull()
    await lost
    // As if the answer had been lost with the page: the record is put back.
    storage.setItem('flv:design-start', pending!)

    const resumed = await resumeDesignStart({ storage, createDesign: api.createDesign })
    expect(api.rows.size).toBe(1)
    expect(resumed).toEqual({ designId: [...api.rows.values()][0]!.id })
    expect(storage.getItem('flv:design-start')).toBeNull()
    expect(await resumeDesignStart({ storage, createDesign: api.createDesign })).toBeNull()
  })

  test('at the 20-design cap the draft stays, says why, and stops asking', async () => {
    const api = server({ fail: { code: 'quota_exceeded', message: 'You have 20 designs. Delete one to make another.' } })
    const storage = memoryStorage()
    startDesignFromGarment({ garmentId: 'tee', navigate: () => {} })
    store().applyBaseColor({ color: '#224466' })

    const result = await adoptDesignStart({ storage, createDesign: api.createDesign })

    expect(result).toEqual({ ok: false, message: 'You have 20 designs. Delete one to make another.' })
    expect(store().cloud).toBeNull()
    expect(useDesignStart.getState()).toMatchObject({ status: 'failed', blocked: true })
    expect(storage.getItem('flv:design-start')).toBeNull()
  })
})
