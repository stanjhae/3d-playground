import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { JPEG_HEAD, PNG_1X1, TIFF_HEAD, craftZip, u3mFiles, u3mJson, u3maArchive, withDeclaredSize } from './u3m-fixtures'
import { U3M_LIMITS, checkZipDirectory, isSafeRelativePath, parseU3m, sniffImageType } from './u3m'

/**
 * fflate's `unzipSync`, counted; while `guard.closed`, it never runs: a
 * crafted ZIP64 file would hang it in a loop no test timeout can break,
 * so those tests prove the reader refuses before ever calling it.
 */
const guard = vi.hoisted(() => ({ closed: false, calls: 0 }))

vi.mock('three/examples/jsm/libs/fflate.module.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three/examples/jsm/libs/fflate.module.js')>()
  return {
    ...actual,
    unzipSync: (...args: Parameters<typeof actual.unzipSync>) => {
      guard.calls += 1

      if (guard.closed) {
        throw new Error('unzipSync reached a file the reader should have refused')
      }

      return actual.unzipSync(...args)
    },
  }
})

afterEach(() => {
  guard.closed = false
  guard.calls = 0
})

const parseArchive = (bytes: Uint8Array) => parseU3m({ source: { kind: 'archive', bytes } })

function parsed(bytes: Uint8Array) {
  const result = parseArchive(bytes)

  if (!result.ok) {
    throw new Error(`expected a fabric, got ${result.code}`)
  }

  return result.fabric
}

describe('parseU3m: a .u3ma', () => {
  test('reads the name, the three maps, the repeat in mm and the cloth', () => {
    const fabric = parsed(u3maArchive())

    expect(fabric.name).toBe('Indigo Twill 12oz')
    expect(fabric.maps.color).toMatchObject({ path: 'textures/base.png', type: 'image/png' })
    expect(fabric.maps.color?.bytes).toEqual(PNG_1X1)
    expect(fabric.maps.normal?.type).toBe('image/png')
    expect(fabric.maps.roughness?.type).toBe('image/png')
    expect(fabric.sizeMm).toEqual([120, 80])
    expect(fabric.weightGsm).toBe(410)
    expect(fabric.thicknessMm).toBe(0.8)
    expect(fabric.composition).toBe('98% Cotton, 2% Elastane')
    // A roughness map is the roughness: its constant is not kept beside it.
    expect(fabric.roughness).toBeUndefined()
    expect(fabric.sheen).toBe(0.3)
    expect(fabric.notes).toEqual([])
  })

  test('leaves a vendor\'s own physics section unread (U3M 1.1: only with its agreement)', () => {
    const { drape } = parsed(u3maArchive())

    expect(drape).toEqual({ source: 'u3m', weightGsm: 410, thicknessMm: 0.8, knit: false })
  })

  test('ignores an encrypted vendor section and keeps the declared weight', () => {
    const { drape, notes } = parsed(u3maArchive({ 'physics/fab.json': { custom: { browzwear: 'U2FsdGVkX1+encrypted==' } } }))

    expect(drape).toEqual({ source: 'u3m', weightGsm: 410, thicknessMm: 0.8, knit: false })
    expect(notes).toEqual([])
  })

  test('reads a U3M 1.0 size in centimetres, and a file with no physics as a default drape', () => {
    const fabric = parsed(u3maArchive({ 'Indigo.u3m': u3mJson({ schema: '1.0', physics: null }), 'physics/fab.json': '{}' }))

    expect(fabric.sizeMm).toEqual([1200, 800])
    expect(fabric.drape).toEqual({ source: 'none' })
    expect(fabric.notes).toEqual(['The file has no weight or physics, so the drape is a default.'])
  })

  test('finds maps relative to a .u3m inside its own folder', () => {
    const files = u3mFiles()
    const nested = zipSync(Object.fromEntries(Object.entries(files).map(([path, bytes]) => [`Indigo.u3m.d/${path}`, bytes])))

    expect(parsed(nested).maps.color?.path).toBe('textures/base.png')
  })

  test('takes the back when there is no front, and a colour map alone', () => {
    const json = u3mJson({ maps: { color: 'textures/base.png' } })
    const material = json.material as Record<string, unknown>
    const swapped = { ...json, material: { ...material, front: null, back: material.front } }
    const fabric = parsed(u3maArchive({ 'Indigo.u3m': swapped }))

    expect(Object.keys(fabric.maps)).toEqual(['color'])
    expect(fabric.roughness).toBe(0.7)
  })

  test('accepts JPEG and WebP maps by their bytes, not their names', () => {
    const webp = Uint8Array.from([...strToU8('RIFF'), 0, 0, 0, 0, ...strToU8('WEBPVP8 ')])
    const fabric = parsed(u3maArchive({ 'textures/base.png': JPEG_HEAD, 'textures/normal.png': webp }))

    expect(fabric.maps.color?.type).toBe('image/jpeg')
    expect(fabric.maps.normal?.type).toBe('image/webp')
  })

  test('says so when the size of the maps is missing', () => {
    const json = u3mJson()
    const front = (json.material as unknown as { front: Record<string, { texture: { image: Record<string, unknown> } | null }> }).front
    for (const slot of ['basecolor', 'normal', 'roughness']) {
      delete front[slot]!.texture!.image.width
    }

    const fabric = parsed(u3maArchive({ 'Indigo.u3m': json }))
    expect(fabric.sizeMm).toBeNull()
    expect(fabric.notes[0]).toMatch(/repeat is a guess/)
  })

  test('reads a description written with a byte-order mark', () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8(JSON.stringify(u3mJson()))])

    expect(parsed(u3maArchive({ 'Indigo.u3m': bom })).name).toBe('Indigo Twill 12oz')
  })
})

describe('parseU3m: loose files', () => {
  test('reads a .u3m dropped with its maps, matching maps by name when folders were lost', () => {
    const files = Object.entries(u3mFiles()).map(([path, bytes]) => ({ path: path.split('/').pop()!, bytes }))
    const result = parseU3m({ source: { kind: 'files', files } })

    expect(result.ok && result.fabric.maps.normal?.path).toBe('textures/normal.png')
    expect(result.ok && result.fabric.drape.source).toBe('u3m')
  })

  test('refuses a dropped .u3m without its maps', () => {
    const result = parseU3m({ source: { kind: 'files', files: [{ path: 'Indigo.u3m', bytes: u3mFiles()['Indigo.u3m']! }] } })

    expect(result).toMatchObject({ ok: false, code: 'missing-map' })
  })
})

describe('parseU3m refuses, in plain words', () => {
  test.each([
    ['not a zip', strToU8('just some text, not a fabric at all'), 'not-u3m'],
    ['a zip with no .u3m', zipSync({ 'readme.txt': strToU8('hello') }), 'not-u3m'],
    ['two .u3m files', u3maArchive({ 'Other.u3m': u3mJson() }), 'not-u3m'],
    ['a .u3m that is not JSON', u3maArchive({ 'Indigo.u3m': 'not json {' }), 'bad-json'],
    ['a .u3m without a material', u3maArchive({ 'Indigo.u3m': { schema: '1.1' } }), 'bad-json'],
    ['no maps at all', u3maArchive({ 'Indigo.u3m': u3mJson({ maps: {} }) }), 'no-maps'],
    ['a map the archive lacks', u3maArchive({ 'Indigo.u3m': u3mJson({ maps: { color: 'textures/gone.png' } }) }), 'missing-map'],
    ['a TIFF map', u3maArchive({ 'textures/base.png': TIFF_HEAD }), 'unsupported-image'],
    ['a map that is not an image', u3maArchive({ 'textures/base.png': strToU8('<svg/>') }), 'unsupported-image'],
    ['a map path that climbs out', u3maArchive({ 'Indigo.u3m': u3mJson({ maps: { color: '../../etc/passwd' } }) }), 'unsafe-path'],
    ['an absolute map path', u3maArchive({ 'Indigo.u3m': u3mJson({ maps: { color: '/etc/passwd' } }) }), 'unsafe-path'],
    ['an entry that climbs out', zipSync({ ...u3mFiles(), '../evil.png': PNG_1X1 }), 'unsafe-path'],
    ['an entry with a backslash path', zipSync({ ...u3mFiles(), '..\\evil.png': PNG_1X1 }), 'unsafe-path'],
  ])('%s', (_label, bytes, code) => {
    const result = parseArchive(bytes)

    expect(result).toMatchObject({ ok: false, code })
    expect(result.ok ? '' : result.message).toMatch(/\.$/)
  })

  test('an archive over the size cap, before reading it', () => {
    const big = new Uint8Array(U3M_LIMITS.maxArchiveBytes + 1)
    big.set([0x50, 0x4b, 3, 4])

    expect(parseArchive(big)).toMatchObject({ ok: false, code: 'too-large' })
  })

  test('an entry that declares more than the cap unpacked (a zip bomb), without inflating it', () => {
    const bomb = withDeclaredSize({ archive: u3maArchive(), size: U3M_LIMITS.maxEntryBytes + 1 })

    expect(parseArchive(bomb)).toMatchObject({ ok: false, code: 'too-large' })
  })

  test('more files than one fabric has', () => {
    const many = Object.fromEntries(Array.from({ length: U3M_LIMITS.maxFiles }, (_, index) => [`extra/${index}.png`, PNG_1X1]))

    expect(parseArchive(zipSync({ ...u3mFiles(), ...many }))).toMatchObject({ ok: false, code: 'too-many-files' })
    expect(parseU3m({ source: { kind: 'files', files: [...Object.entries(many), ...Object.entries(u3mFiles())].map(([path, bytes]) => ({ path, bytes: bytes as Uint8Array })) } })).toMatchObject({
      ok: false,
      code: 'too-many-files',
    })
  })

  test('loose files with an unsafe path', () => {
    const files = [...Object.entries(u3mFiles()).map(([path, bytes]) => ({ path, bytes })), { path: '../x.png', bytes: PNG_1X1 }]

    expect(parseU3m({ source: { kind: 'files', files } })).toMatchObject({ ok: false, code: 'unsafe-path' })
  })
})

describe('the guards', () => {
  test('a relative path stays inside its folder', () => {
    for (const safe of ['a.png', 'textures/a b.png', 'Indigo.u3m/textures/', 'x/y/z.jpg']) {
      expect(isSafeRelativePath(safe), safe).toBe(true)
    }

    for (const unsafe of ['', '/a.png', '../a.png', 'a/../../b', './a', '~/a', 'C:/a.png', 'a\\b', 'a//b', '$HOME/a', 'a\u0000b']) {
      expect(isSafeRelativePath(unsafe), unsafe).toBe(false)
    }
  })

  test('image types are known by their first bytes', () => {
    expect(sniffImageType(PNG_1X1)).toBe('image/png')
    expect(sniffImageType(JPEG_HEAD)).toBe('image/jpeg')
    expect(sniffImageType(TIFF_HEAD)).toBe('image/tiff')
    expect(sniffImageType(strToU8('GIF89a'))).toBeNull()
  })
})

describe('a crafted zip is refused before fflate reads it', () => {
  const blob = { name: 'blob.png', data: PNG_1X1 }

  // Review finding: fflate copies a stored entry at its packed size, so
  // entries declaring a tiny unpacked size could each copy one big blob.
  test('stored entries that all point at one blob (60 × its size)', () => {
    const bytes = craftZip({ locals: [blob], centrals: Array.from({ length: 60 }, (_, index) => ({ local: 0, name: `copy/${index}.png`, originalSize: 1 })) })

    expect(checkZipDirectory({ bytes })).toBe('not-u3m')
    expect(parseArchive(bytes)).toMatchObject({ ok: false, code: 'not-u3m' })
  })

  test('a stored entry whose packed and unpacked sizes differ', () => {
    const bytes = craftZip({ locals: [blob], centrals: [{ local: 0, originalSize: 1 }] })

    expect(checkZipDirectory({ bytes })).toBeNull()
    expect(parseArchive(bytes)).toMatchObject({ ok: false, code: 'not-u3m' })
  })

  test('an entry whose bytes run into the next one', () => {
    const next = { name: 'next.png', data: PNG_1X1 }
    const bytes = craftZip({ locals: [blob, next], centrals: [{ local: 0, size: PNG_1X1.length + 40, originalSize: PNG_1X1.length + 40 }, { local: 1 }] })

    expect(checkZipDirectory({ bytes })).toBe('not-u3m')
    expect(parseArchive(bytes)).toMatchObject({ ok: false, code: 'not-u3m' })
  })

  test('a well-formed hand-written zip still passes the check', () => {
    expect(checkZipDirectory({ bytes: craftZip({ locals: [blob, { name: 'next.png', data: PNG_1X1 }] }) })).toBeNull()
    expect(checkZipDirectory({ bytes: u3maArchive() })).toBeNull()
  })

  // Review finding: a ZIP64 marker without its extra field loops fflate forever.
  test.each([
    ['an entry count of 0xFFFF with a ZIP64 record (hangs fflate)', craftZip({ locals: [blob], centrals: [{ local: 0, size: 0xffffffff }], end: { count: 0xffff }, zip64: true }), 'not-u3m'],
    ['a directory offset of 0xFFFFFFFF with a ZIP64 record (hangs fflate)', craftZip({ locals: [blob], centrals: [{ local: 0, size: 0xffffffff }], end: { directoryOffset: 0xffffffff }, zip64: true }), 'not-u3m'],
    ['a ZIP64 locator alone', craftZip({ locals: [blob], zip64: true }), 'not-u3m'],
    ['a directory size of 0xFFFFFFFF', craftZip({ locals: [blob], end: { directorySize: 0xffffffff } }), 'not-u3m'],
    ['an entry packed size of 0xFFFFFFFF', craftZip({ locals: [blob], centrals: [{ local: 0, size: 0xffffffff }] }), 'not-u3m'],
    ['an entry unpacked size of 0xFFFFFFFF', craftZip({ locals: [blob], centrals: [{ local: 0, originalSize: 0xffffffff }] }), 'not-u3m'],
    ['more entries than the cap, by the end record', craftZip({ locals: [blob], end: { count: U3M_LIMITS.maxFiles + 1 } }), 'too-many-files'],
    ['a directory past the end of the file', craftZip({ locals: [blob], end: { directoryOffset: 1_000_000 } }), 'not-u3m'],
    ['a directory that claims more entries than it holds', craftZip({ locals: [blob], end: { count: 3 } }), 'not-u3m'],
    ['no end record', craftZip({ locals: [blob] }).slice(0, -22), 'not-u3m'],
  ])(
    '%s',
    (_label, bytes, code) => {
      guard.closed = true

      expect(checkZipDirectory({ bytes })).toBe(code)
      expect(parseArchive(bytes)).toMatchObject({ ok: false, code })
      expect(guard.calls).toBe(0)
    },
    2000,
  )

  test('an entry pointing at a local offset of 0xFFFFFFFF', () => {
    const bytes = craftZip({ locals: [blob] })
    // The single central entry's local offset (+42 from its header).
    new DataView(bytes.buffer).setUint32(bytes.length - 22 - (46 + blob.name.length) + 42, 0xffffffff, true)
    guard.closed = true

    expect(checkZipDirectory({ bytes })).toBe('not-u3m')
    expect(parseArchive(bytes)).toMatchObject({ ok: false, code: 'not-u3m' })
    expect(guard.calls).toBe(0)
  }, 2000)
})
