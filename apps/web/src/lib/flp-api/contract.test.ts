import { describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { hashCanonicalDocument } from '../canonical-hash'
import {
  MAX_CONTENT_BYTES,
  apiErrorFromDatabase,
  checkpointLabelIssues,
  parseCreateDesignRequest,
  handleFromPath,
  isHandle,
  parseNameVersionRequest,
  parseProfileRequest,
  parseReportRequest,
  PUBLICATION_LICENCES,
  audienceOfStatus,
  isLivePublication,
  parsePublishVersionRequest,
  parseUpdateDesignRequest,
  parseRestoreVersionRequest,
  parseSaveVersionRequest,
  parseAssetListQuery,
  parseVersionListQuery,
  parseVersionSeq,
  prepareContent,
  unknownLibraryReferences,
  uploadedAssetReferences,
} from './contract'

const KEY = '8b0f6f6e-3c1d-4f7a-9a52-2f1c5b7e9d10'

describe('prepareContent', () => {
  test('validates, normalizes and hashes on the server', async () => {
    const result = await prepareContent({ value: GOLDEN_DOCUMENT })

    expect(result.ok).toBe(true)

    if (result.ok) {
      expect(result.prepared.content).toEqual(GOLDEN_DOCUMENT)
      expect(result.prepared.contentHash).toBe(
        await hashCanonicalDocument({ document: GOLDEN_DOCUMENT }),
      )
      expect(result.prepared.contentBytes).toBeGreaterThan(2)
    }
  })

  test('rejects invalid content as 422 with paths', async () => {
    const result = await prepareContent({
      value: { ...GOLDEN_DOCUMENT, camera: { azimuth: 1 } },
    })

    expect(result).toMatchObject({
      ok: false,
      error: {
        status: 422,
        body: { error: { code: 'invalid', issues: [{ path: '$.camera' }] } },
      },
    })
  })

  test('rejects oversized content as 413', async () => {
    const strokes = Array.from({ length: 2_000 }, (_, index) => ({
      id: `s${index}`,
      tool: 'eraser' as const,
      width: 0.01,
      points: Array.from({ length: 200 }, () => 0.123456),
    }))
    const huge = structuredClone(GOLDEN_DOCUMENT)
    huge.panels.left.layers = [
      { id: 'big', kind: 'paint', visible: true, opacity: 1, strokes },
    ]

    const result = await prepareContent({ value: huge })

    expect(JSON.stringify(huge).length).toBeGreaterThan(MAX_CONTENT_BYTES)
    expect(result).toMatchObject({ ok: false, error: { status: 413 } })
  })
})

describe('request parsing', () => {
  test('accepts well-formed requests', () => {
    expect(
      parseCreateDesignRequest({
        value: { mutationKey: KEY, title: 'Crest tee', content: {} },
      }).ok,
    ).toBe(true)
    expect(
      parseSaveVersionRequest({
        value: { baseSeq: 3, mutationKey: KEY, kind: 'checkpoint', label: 'v1', content: {} },
      }).ok,
    ).toBe(true)
    expect(
      parseRestoreVersionRequest({
        value: { baseSeq: 4, mutationKey: KEY, fromSeq: 2 },
      }).ok,
    ).toBe(true)
    expect(parsePublishVersionRequest({ value: { seq: 4 } }).ok).toBe(true)
  })

  test('a publish may name its audience: public or only people with the link', () => {
    expect(parsePublishVersionRequest({ value: { seq: 4, audience: 'link' } }).ok).toBe(true)
    expect(parsePublishVersionRequest({ value: { seq: 4, audience: 'public' } }).ok).toBe(true)
    expect(parsePublishVersionRequest({ value: { seq: 4, audience: 'friends' } }).ok).toBe(false)
    expect(parsePublishVersionRequest({ value: { seq: 4, audience: null } }).ok).toBe(false)
  })

  test('a publish may name one of the three licences, or leave it out to keep the current one', () => {
    for (const licence of PUBLICATION_LICENCES) {
      const parsed = parsePublishVersionRequest({ value: { seq: 4, audience: 'public', licence } })
      expect(parsed.ok && parsed.request.licence).toBe(licence)
    }

    const kept = parsePublishVersionRequest({ value: { seq: 4 } })
    expect(kept.ok && kept.request.licence).toBeUndefined()

    for (const licence of ['cc0', 'CC BY 4.0', 'cc_by_sa_4', null, true, 4]) {
      const refused = parsePublishVersionRequest({ value: { seq: 4, licence } })
      expect(refused.ok).toBe(false)
      expect(!refused.ok && refused.error.body.error.issues?.[0]?.path).toBe('$.licence')
    }
  })

  test('a licence from the database maps to invalid (FL422)', () => {
    expect(apiErrorFromDatabase({ code: 'FL422', message: 'licence must be all_rights_reserved, cc_by_4 or cc_by_nc_4' })?.status).toBe(422)
  })

  test('a link-only publication is live at its link; a revoked one is not', () => {
    expect(isLivePublication({ status: 'published' })).toBe(true)
    expect(isLivePublication({ status: 'unlisted' })).toBe(true)
    expect(isLivePublication({ status: 'revoked' })).toBe(false)
    expect(isLivePublication({ status: null })).toBe(false)
    expect(audienceOfStatus({ status: 'unlisted' })).toBe('link')
    expect(audienceOfStatus({ status: 'published' })).toBe('public')
  })

  test('a version name is plain text up to 60 characters, or null to take it off', () => {
    expect(parseNameVersionRequest({ value: { label: 'Before the big print' } }).ok).toBe(true)
    expect(parseNameVersionRequest({ value: { label: null } }).ok).toBe(true)
    expect(parseNameVersionRequest({ value: { label: '' } }).ok).toBe(false)
    expect(parseNameVersionRequest({ value: { label: 'x'.repeat(61) } }).ok).toBe(false)
    expect(parseNameVersionRequest({ value: { label: 'two\nlines' } }).ok).toBe(false)
    expect(parseNameVersionRequest({ value: {} }).ok).toBe(false)
    expect(parseNameVersionRequest({ value: { label: 'ok', seq: 3 } }).ok).toBe(false)
  })

  test('never accepts an owner from the request body', () => {
    const result = parseSaveVersionRequest({
      value: {
        baseSeq: 1,
        mutationKey: KEY,
        kind: 'autosave',
        content: {},
        ownerId: 'someone-else',
      },
    })

    expect(result).toMatchObject({
      ok: false,
      error: { status: 422, body: { error: { issues: [{ path: '$.ownerId' }] } } },
    })
  })

  test('reports each malformed field', () => {
    const result = parseSaveVersionRequest({
      value: { baseSeq: 0, mutationKey: 'retry-1', kind: 'restore', content: {} },
    })

    expect(result.ok ? [] : result.error.body.error.issues?.map((i) => i.path)).toEqual([
      '$.baseSeq',
      '$.mutationKey',
      '$.kind',
    ])
  })
})

describe('apiErrorFromDatabase', () => {
  test('maps a stale base to 409 with the current head', () => {
    expect(
      apiErrorFromDatabase({
        code: 'FL409',
        message: 'stale base version',
        details: '{"headSeq":7}',
      }),
    ).toEqual({
      status: 409,
      body: { error: { code: 'conflict', message: 'stale base version', headSeq: 7 } },
    })
  })

  test('keeps not-found neutral for missing and foreign designs', () => {
    expect(apiErrorFromDatabase({ code: 'FL404', message: 'design not found' })).toEqual({
      status: 404,
      body: { error: { code: 'not_found', message: 'Design not found' } },
    })
  })

  test('does not describe unknown database failures', () => {
    expect(apiErrorFromDatabase({ code: '23505', message: 'duplicate key' })).toBeNull()
  })
})

describe('unknownLibraryReferences', () => {
  test('flags asset_lib ids that name no shipped graphic, and only those', () => {
    const document = structuredClone(GOLDEN_DOCUMENT)
    const real = structuredClone(document.panels.front.layers[1]!)
    const fake = structuredClone(document.panels.front.layers[1]!)

    if (real.kind === 'image' && fake.kind === 'image') {
      real.id = 'real-library'
      real.assetId = 'asset_lib_flame-rise'
      fake.id = 'fake-library'
      fake.assetId = 'asset_lib_not-a-graphic'
    }

    document.panels.back.layers.push(real, fake)

    expect(unknownLibraryReferences({ document })).toEqual([
      { assetId: 'asset_lib_not-a-graphic', path: '$.panels.back.layers[2].assetId' },
    ])
  })
})

describe('uploadedAssetReferences', () => {
  test('lists uploaded image ids with their paths and skips library graphics', () => {
    const document = structuredClone(GOLDEN_DOCUMENT)
    const library = structuredClone(document.panels.front.layers[1]!)

    if (library.kind === 'image') {
      library.id = 'image-library'
      library.assetId = 'asset_lib_cross-simple'
    }

    document.panels.back.layers.push(library)

    expect(uploadedAssetReferences({ document })).toEqual([
      { assetId: 'asset_3f9a1c22b7', path: '$.panels.front.layers[1].assetId' },
    ])
  })
})

describe('history requests (S07 #176)', () => {
  const query = (text: string) => parseVersionListQuery({ params: new URLSearchParams(text) })

  test('a list defaults to the newest 20 and takes a before cursor', () => {
    expect(query('')).toEqual({ ok: true, query: { before: null, limit: 20 } })
    expect(query('before=12&limit=5')).toEqual({ ok: true, query: { before: 12, limit: 5 } })
    expect(query('limit=50&path=designs/x/versions')).toEqual({ ok: true, query: { before: null, limit: 50 } })
  })

  test('cursor and limit must be positive integers within bounds', () => {
    for (const text of ['before=0', 'before=-1', 'before=1.5', 'before=abc', 'before=', 'limit=0', 'limit=51', 'limit=1e2']) {
      expect(query(text)).toMatchObject({ ok: false, error: { status: 422 } })
    }
  })

  test('a version segment is a positive integer or nothing', () => {
    expect(parseVersionSeq({ segment: '7' })).toBe(7)

    for (const segment of ['0', '07', '-1', '1.0', 'head', '9999999999']) {
      expect(parseVersionSeq({ segment })).toBeNull()
    }
  })

  test('checkpoint names are 1–60 plain characters', () => {
    expect(checkpointLabelIssues({ value: 'Before sleeves' })).toEqual([])
    expect(checkpointLabelIssues({ value: 'x'.repeat(60) })).toEqual([])

    for (const value of ['', '   ', 'x'.repeat(61), ' padded', 'two\nlines', 'tab\there', 7, null]) {
      expect(checkpointLabelIssues({ value })).toHaveLength(1)
    }
  })

  test('only a checkpoint may carry a name', () => {
    const base = { baseSeq: 3, mutationKey: KEY, content: {} }

    expect(parseSaveVersionRequest({ value: { ...base, kind: 'checkpoint', label: 'Named' } }).ok).toBe(true)
    expect(parseSaveVersionRequest({ value: { ...base, kind: 'checkpoint' } }).ok).toBe(true)
    expect(parseSaveVersionRequest({ value: { ...base, kind: 'autosave', label: 'Named' } })).toMatchObject({
      ok: false,
      error: { body: { error: { issues: [{ path: '$.label' }] } } },
    })
    expect(parseSaveVersionRequest({ value: { ...base, kind: 'checkpoint', label: ' ' } }).ok).toBe(false)
  })
})

describe('design details requests (A06 #150)', () => {
  test('a rename or description is accepted, alone or together', () => {
    expect(parseUpdateDesignRequest({ value: { title: 'Crest tee' } }).ok).toBe(true)
    expect(parseUpdateDesignRequest({ value: { description: '' } }).ok).toBe(true)
    expect(parseUpdateDesignRequest({ value: { title: 'A', description: 'B' } }).ok).toBe(true)
  })

  test('empty, blank, long or unknown fields are refused', () => {
    expect(parseUpdateDesignRequest({ value: {} }).ok).toBe(false)
    expect(parseUpdateDesignRequest({ value: { title: '  ' } }).ok).toBe(false)
    expect(parseUpdateDesignRequest({ value: { title: 'x'.repeat(81) } }).ok).toBe(false)
    expect(parseUpdateDesignRequest({ value: { description: 'x'.repeat(501) } }).ok).toBe(false)
    expect(parseUpdateDesignRequest({ value: { title: 'A', headSeq: 2 } }).ok).toBe(false)
  })

  test('a display name is set, cleared with null or empty, and capped at 40', () => {
    expect(parseProfileRequest({ value: { displayName: 'Ada' } }).ok).toBe(true)
    expect(parseProfileRequest({ value: { displayName: null } }).ok).toBe(true)
    expect(parseProfileRequest({ value: { displayName: '' } }).ok).toBe(true)
    expect(parseProfileRequest({ value: { displayName: 'x'.repeat(41) } }).ok).toBe(false)
    expect(parseProfileRequest({ value: {} }).ok).toBe(false)
  })

  test('a handle and the public switch travel together, and a handle has a fixed shape', () => {
    expect(parseProfileRequest({ value: { handle: 'atelier-a', profilePublic: true } }).ok).toBe(true)
    expect(parseProfileRequest({ value: { handle: 'Atelier-A', profilePublic: false } }).ok).toBe(true)
    expect(parseProfileRequest({ value: { handle: null, profilePublic: false } }).ok).toBe(true)
    expect(parseProfileRequest({ value: { handle: 'atelier-a' } }).ok).toBe(false)
    expect(parseProfileRequest({ value: { profilePublic: true } }).ok).toBe(false)
    expect(parseProfileRequest({ value: { handle: 'no spaces', profilePublic: false } }).ok).toBe(false)
    expect(parseProfileRequest({ value: { handle: 'ok-handle', profilePublic: 'yes' } }).ok).toBe(false)
  })

  test('handles are 3 to 24 letters, digits or single hyphens', () => {
    expect(['abc', 'a-b-c', 'studio-2026', 'x'.repeat(24)].every(isHandle)).toBe(true)
    expect(['ab', '-abc', 'abc-', 'a--b', 'ABC', 'a_b', 'x'.repeat(25)].some(isHandle)).toBe(false)
  })

  test('a handle from a path is decoded and lower-cased; a malformed escape is just not a handle', () => {
    expect(handleFromPath('Atelier-A')).toBe('atelier-a')
    expect(handleFromPath('atelier%2Da')).toBe('atelier-a')
    expect(handleFromPath('%ZZ')).toBeNull()
    expect(handleFromPath('%E0%A4%A')).toBeNull()
    expect(handleFromPath('a b')).toBeNull()
  })

  test('a report names a known reason and may carry a short note', () => {
    expect(parseReportRequest({ value: { reason: 'spam' } }).ok).toBe(true)
    expect(parseReportRequest({ value: { reason: 'copyright', note: 'Copies my print' } }).ok).toBe(true)
    expect(parseReportRequest({ value: { reason: 'rude' } }).ok).toBe(false)
    expect(parseReportRequest({ value: { reason: 'other', note: 'x'.repeat(501) } }).ok).toBe(false)
    expect(parseReportRequest({ value: { note: 'no reason' } }).ok).toBe(false)
  })
})

describe('earlier uploads (Uploads tray)', () => {
  const query = (text: string) => parseAssetListQuery({ params: new URLSearchParams(text) })

  test('a list defaults to the newest 24 and takes a createdAt cursor', () => {
    expect(query('')).toEqual({ ok: true, query: { before: null, limit: 24 } })
    expect(query('before=2026-12-02T10:11:12.123456%2B00:00&limit=60')).toEqual({
      ok: true,
      query: { before: '2026-12-02T10:11:12.123456+00:00', limit: 60 },
    })
    expect(query('before=2026-12-02T10:11:12Z')).toMatchObject({ ok: true })
  })

  test('anything but a timestamp cursor and a limit within bounds is refused', () => {
    for (const text of ['before=yesterday', 'before=', "before=2026-12-02T10:11:12Z' or 1=1", 'before=2026-13-45T99:99:99Z', 'limit=0', 'limit=61', 'limit=x']) {
      expect(query(text), text).toMatchObject({ ok: false, error: { status: 422 } })
    }
  })
})
