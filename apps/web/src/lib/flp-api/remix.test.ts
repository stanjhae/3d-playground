import { describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { validateCanonicalDocument } from '../canonical-document'
import { API_ERROR_STATUS, apiErrorFromDatabase, parsePublishVersionRequest, parseRemixRequest } from './contract'
import { withImageAsset } from './integration-harness'
import { publicSceneDocument } from './public-scene'
import { remixAssetId, withCopiedAssets } from './remix'

const KEY = '11111111-2222-4333-8444-555555555555'

describe('remix requests', () => {
  test('need a key and the published version the page showed', () => {
    expect(parseRemixRequest({ value: { mutationKey: KEY, seq: 3 } })).toEqual({ ok: true, request: { mutationKey: KEY, seq: 3 } })
    expect(parseRemixRequest({ value: { mutationKey: KEY } }).ok).toBe(false)
    expect(parseRemixRequest({ value: { mutationKey: 'nope', seq: 3 } }).ok).toBe(false)
    expect(parseRemixRequest({ value: { mutationKey: KEY, seq: 3, designId: 'x' } }).ok).toBe(false)
  })

  test('publishing takes an optional yes or no for remixes', () => {
    expect(parsePublishVersionRequest({ value: { seq: 1, allowRemix: false } })).toEqual({ ok: true, request: { seq: 1, allowRemix: false } })
    expect(parsePublishVersionRequest({ value: { seq: 1 } }).ok).toBe(true)
    expect(parsePublishVersionRequest({ value: { seq: 1, allowRemix: 'yes' } }).ok).toBe(false)
  })

  test('remixes off reads as its own refusal', () => {
    expect(apiErrorFromDatabase({ code: 'FL403', message: 'The designer hasn’t allowed remixes of this design.' })?.body.error.code).toBe('remix_off')
    expect(API_ERROR_STATUS.remix_off).toBe(403)
  })
})

describe('remix image ids', () => {
  test('are the same for a retry and differ for another remix or account', async () => {
    const id = await remixAssetId({ ownerId: 'a', mutationKey: KEY, sourceId: 'asset_original01' })
    expect(id).toMatch(/^asset_[0-9a-f]{32}$/)
    expect(await remixAssetId({ ownerId: 'a', mutationKey: KEY, sourceId: 'asset_original01' })).toBe(id)
    expect(await remixAssetId({ ownerId: 'b', mutationKey: KEY, sourceId: 'asset_original01' })).not.toBe(id)
    expect(await remixAssetId({ ownerId: 'a', mutationKey: crypto.randomUUID(), sourceId: 'asset_original01' })).not.toBe(id)
  })
})

describe('the copied document', () => {
  test('swaps each uploaded image for its copy and stays a valid document', () => {
    const document = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_original01' })
    const scene = publicSceneDocument({ content: document })!
    expect(scene.assetIds).toEqual(['asset_original01'])

    const copied = withCopiedAssets({ document: scene.document, copies: new Map([['asset_original01', 'asset_copy00000001']]) })
    const text = JSON.stringify(copied)
    expect(text).not.toContain('asset_original01')
    expect(text).toContain('asset_copy00000001')
    expect(validateCanonicalDocument({ value: copied }).ok).toBe(true)
  })

  test('keeps library art and leaves the source untouched', () => {
    const document = withImageAsset({ document: GOLDEN_DOCUMENT, assetId: 'asset_lib_cross-simple' })
    const before = JSON.stringify(document)
    const copied = withCopiedAssets({ document: document as unknown as Record<string, unknown>, copies: new Map() })
    expect(JSON.stringify(copied)).toBe(before)
    expect(JSON.stringify(document)).toBe(before)
  })
})
