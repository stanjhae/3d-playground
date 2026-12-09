import { describe, expect, test, vi } from 'vitest'

import type { PreparedUpload } from '../prepare-upload'
import { FABRIC_MAP_LIMITS, IMPORT_MESSAGES, averageTone, customFabricFrom, importFabric, sourceFromFiles } from './import-fabric'
import { PNG_1X1, u3mFiles, u3maArchive } from './u3m-fixtures'
import { U3M_LIMITS, U3M_MESSAGES } from './u3m'

/** A picked file, as the browser's `File` gives it. */
function picked({ name, bytes, folder }: { name: string; bytes: Uint8Array; folder?: string }) {
  return {
    name: name.split('/').pop()!,
    size: bytes.length,
    webkitRelativePath: folder ? `${folder}/${name}` : '',
    arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer,
  }
}

const keep = async ({ file }: { file: Blob }): Promise<PreparedUpload> => ({ ok: true, file, width: 1, height: 1, resized: false })

function uploader() {
  let count = 0
  return vi.fn(async ({ file }: { file: Blob }) => {
    count += 1
    return { ok: true as const, data: { assetId: `asset_import${String(count).padStart(6, '0')}`, aspect: 1, src: `blob:map-${count}-${file.size}` } }
  })
}

describe('importFabric', () => {
  test('a .u3ma becomes a stored fabric: maps uploaded, drape mapped, tone measured', async () => {
    const upload = uploader()
    const prepare = vi.fn(keep)
    const result = await importFabric({ files: [picked({ name: 'Indigo.u3ma', bytes: u3maArchive() })], upload, prepare, tone: async () => '#3a5f8c' })

    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.imported).toEqual({
      fabric: 'denim',
      customFabric: {
        name: 'Indigo Twill 12oz',
        maps: { color: { assetId: 'asset_import000001' }, normal: { assetId: 'asset_import000002' }, roughness: { assetId: 'asset_import000003' } },
        repeatMm: [120, 80],
        drape: 'denim',
        tone: '#3a5f8c',
        sheen: 0.3,
        weightGsm: 410,
        thicknessMm: 0.8,
        composition: '98% Cotton, 2% Elastane',
      },
    })
    expect(Object.keys(result.sources)).toEqual(['asset_import000001', 'asset_import000002', 'asset_import000003'])
    // Every map is fitted to the studio's fabric limits before upload: the server's own types and caps.
    expect(prepare).toHaveBeenCalledTimes(3)
    expect(prepare.mock.calls[0]![0]).toMatchObject({ limits: FABRIC_MAP_LIMITS })
    expect(FABRIC_MAP_LIMITS.maxDimension).toBeLessThanOrEqual(4096)
    expect(FABRIC_MAP_LIMITS.keeps).toEqual(['image/png', 'image/jpeg'])
  })

  test('loose files from a picked folder import the same way', async () => {
    const files = Object.entries(u3mFiles()).map(([name, bytes]) => picked({ name, bytes, folder: 'Indigo' }))
    const result = await importFabric({ files, upload: uploader(), prepare: keep, tone: async () => '#3a5f8c' })

    expect(result.ok && result.imported.customFabric.drape).toBe('denim')
  })

  test('a refused file is reported in plain words, before anything is uploaded', async () => {
    const upload = uploader()
    const result = await importFabric({ files: [picked({ name: 'notes.txt', bytes: PNG_1X1 })], upload, prepare: keep })

    expect(result).toEqual({ ok: false, result: 'rejected', message: U3M_MESSAGES['not-u3m'] })
    expect(upload).not.toHaveBeenCalled()
  })

  test('a map the browser can’t open, or a failed upload, stops the import', async () => {
    const unreadable = await importFabric({
      files: [picked({ name: 'Indigo.u3ma', bytes: u3maArchive() })],
      upload: uploader(),
      prepare: async () => ({ ok: false, message: 'nope' }),
    })
    expect(unreadable).toEqual({ ok: false, result: 'rejected', message: IMPORT_MESSAGES.unreadable })

    const offline = await importFabric({
      files: [picked({ name: 'Indigo.u3ma', bytes: u3maArchive() })],
      upload: async () => ({ ok: false, code: 'network', message: 'offline' }),
      prepare: keep,
      tone: async () => null,
    })
    expect(offline).toEqual({ ok: false, result: 'upload_failed', message: IMPORT_MESSAGES.upload })
  })
})

describe('sourceFromFiles', () => {
  test('refuses too much before reading a byte', async () => {
    const arrayBuffer = vi.fn()
    const huge = { name: 'big.u3ma', size: U3M_LIMITS.maxArchiveBytes + 1, arrayBuffer }

    expect(await sourceFromFiles({ files: [huge] })).toEqual({ ok: false, message: U3M_MESSAGES['too-large'] })
    expect(await sourceFromFiles({ files: [] })).toEqual({ ok: false, message: U3M_MESSAGES['not-u3m'] })
    expect(arrayBuffer).not.toHaveBeenCalled()
  })
})

describe('customFabricFrom', () => {
  test('a fabric with no size assumes the presets’ repeat, and no colour map stores no tone', () => {
    const imported = customFabricFrom({
      fabric: { name: 'Plain', maps: {}, sizeMm: null, drape: { source: 'none' }, notes: [] },
      assetIds: { normal: 'asset_normalonly01' },
      tone: '#ffffff',
    })

    expect(imported).toEqual({ fabric: 'jersey', customFabric: { name: 'Plain', maps: { normal: { assetId: 'asset_normalonly01' } }, repeatMm: [100, 100], drape: 'jersey' } })
  })
})

describe('averageTone', () => {
  test('averages opaque pixels and skips transparent ones', () => {
    expect(averageTone({ pixels: [0, 0, 0, 255, 255, 255, 255, 255, 9, 9, 9, 0] })).toBe('#808080')
    expect(averageTone({ pixels: [10, 20, 30, 0] })).toBe('#808080')
    expect(averageTone({ pixels: [0x3a, 0x5f, 0x8c, 255] })).toBe('#3a5f8c')
  })
})
