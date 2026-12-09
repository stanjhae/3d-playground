import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'

/**
 * Synthetic U3M fabrics for tests, built here from 1 × 1 images: no
 * third-party sample file is ever checked in (licences).
 */

/** A 1 × 1 RGB PNG of #3a5f8c, drawn for these tests. */
export const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwiu8BAAH8ASb6eMhcAAAAAElFTkSuQmCC'), (char) => char.charCodeAt(0))

/** The first bytes of a JPEG and a TIFF: enough for the type sniff. */
export const JPEG_HEAD = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0])
export const TIFF_HEAD = Uint8Array.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0])

const texture = ({ path, width = 120, height = 80 }: { path: string; width?: number; height?: number }) => ({
  image: { path, width, height, dpi: { x: 300, y: 300 }, repeat: { mode: 'normal', rotation: 0 } },
})

/** A U3M 1.1 description: front face with colour, normal and roughness maps, and physics. */
export function u3mJson({
  schema = '1.1',
  name = 'Indigo Twill 12oz',
  maps = { color: 'textures/base.png', normal: 'textures/normal.png', roughness: 'textures/rough.png' },
  physics = {
    thickness: 0.8,
    weight: 410,
    devices: { fab: 'physics/fab.json' },
    composition: { parts: [{ ratio: 0.98, type: 'Cotton', name: null }, { ratio: 0.02, type: 'Elastane', name: null }] },
    material_type: null,
    construction: { type: 'other', name: 'woven twill' },
  } as Record<string, unknown> | null,
  extra = {},
}: {
  schema?: string
  name?: string
  maps?: { color?: string; normal?: string; roughness?: string }
  physics?: Record<string, unknown> | null
  extra?: Record<string, unknown>
} = {}) {
  return {
    schema,
    custom: null,
    material: {
      id: '{45d231aa-96a0-4d94-9aae-4a99fae0e32a}',
      name,
      description: '',
      created: '2026-12-01T10:00:00Z',
      modified: '2026-12-01T10:00:00Z',
      back: null,
      side: null,
      front: {
        shader: 'principled',
        basecolor: { constant: { r: 0.2, g: 0.3, b: 0.5 }, texture: maps.color ? { mode: 'multiply', factor: { r: 1, g: 1, b: 1 }, ...texture({ path: maps.color }) } : null },
        normal: { constant: { x: 0, y: 0, z: 1 }, texture: maps.normal ? { scale: 1, ...texture({ path: maps.normal }) } : null },
        roughness: { constant: 0.7, texture: maps.roughness ? { factor: 1, offset: 0, ...texture({ path: maps.roughness }) } : null },
        metalness: { constant: 0, texture: null },
        sheen_value: { constant: 0.3, texture: null },
        // The rest the U3M 1.1 schema requires of a face (u3m-schema.test.ts), at its defaults; the importer reads none of it.
        alpha: { constant: 1, texture: null },
        anisotropy_value: { constant: 0, texture: null },
        anisotropy_rotation: { constant: 0, texture: null },
        clearcoat_value: { constant: 0, texture: null },
        clearcoat_normal: { constant: { x: 0, y: 0, z: 1 }, texture: null },
        clearcoat_roughness: { constant: 0, texture: null },
        ior: { constant: 1.4, texture: null },
        displacement: { constant: 0, texture: null },
        sheen_tint: { constant: 0, texture: null },
        specular_value: { constant: 0.5, texture: null },
        specular_tint: { constant: 0, texture: null },
        subsurface_radius: { constant: 0, texture: null },
        subsurface_value: { constant: 0, texture: null },
        subsurface_color: { constant: { r: 1, g: 1, b: 1 }, texture: null },
        transmission: { constant: 0, texture: null },
        preview: { path: 'preview.png', width: 120, height: 80, dpi: { x: 300, y: 300 } },
      },
      physics,
      metadata: null,
      ...extra,
    },
  }
}

/** Browzwear's physics section, as a FAB physics JSON carries it (plain, not encrypted). */
export const BROWZWEAR_FAB = {
  custom: {
    browzwear: {
      bend: { length: 220, width: 260 },
      stretch: { length: 400, width: 380 },
      shear: 30,
      mass: 410,
      friction: 0.2,
      thickness: 0.08,
      category: 'Wovens',
    },
  },
  raw_data: {},
}

export type ArchiveEntries = Record<string, Uint8Array | string | object>

/** The default fabric's files, each overridable. */
export function u3mFiles(entries: ArchiveEntries = {}): Record<string, Uint8Array> {
  const all: ArchiveEntries = {
    'Indigo.u3m': u3mJson(),
    'textures/base.png': PNG_1X1,
    'textures/normal.png': PNG_1X1,
    'textures/rough.png': PNG_1X1,
    'physics/fab.json': BROWZWEAR_FAB,
    'preview.png': PNG_1X1,
    ...entries,
  }

  return Object.fromEntries(
    Object.entries(all).map(([path, value]) => [
      path,
      value instanceof Uint8Array ? value : strToU8(typeof value === 'string' ? value : JSON.stringify(value)),
    ]),
  )
}

/** A `.u3ma`: the files zipped (deflated, as U3MA allows). */
export function u3maArchive(entries: ArchiveEntries = {}): Uint8Array {
  return zipSync(u3mFiles(entries), { level: 6 })
}

/**
 * An archive whose first entry declares `size` unpacked bytes, as a zip
 * bomb would: the reader must refuse it from the declaration alone.
 */
export function withDeclaredSize({ archive, size }: { archive: Uint8Array; size: number }) {
  const bytes = archive.slice()
  const view = new DataView(bytes.buffer)

  for (let at = 0; at + 30 < bytes.length; at += 1) {
    const signature = view.getUint32(at, true)

    // Local header: uncompressed size at +22; central directory: at +24.
    if (signature === 0x04034b50) view.setUint32(at + 22, size, true)
    if (signature === 0x02014b50) view.setUint32(at + 24, size, true)
  }

  return bytes
}

/** Little-endian fields, written in order. */
function fields(values: ReadonlyArray<[size: 2 | 4 | 8, value: number]>) {
  const bytes = new Uint8Array(values.reduce((sum, [size]) => sum + size, 0))
  const view = new DataView(bytes.buffer)
  let at = 0

  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true)
    if (size === 4) view.setUint32(at, value, true)
    if (size === 8) view.setBigUint64(at, BigInt(value), true)
    at += size
  }

  return bytes
}

function concat(parts: Uint8Array[]) {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0

  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }

  return bytes
}

/**
 * A zip written by hand, to say what a hostile one says: stored local
 * entries (`locals`), then a central directory whose entries each point at
 * one of them (`local`, an index) with whatever sizes they declare, then
 * the end record, with any of its fields overridden. `zip64` adds a ZIP64
 * end record and its locator in front of it, as fflate looks for them.
 */
export function craftZip({
  locals,
  centrals = locals.map((_, local) => ({ local })),
  end = {},
  zip64 = false,
}: {
  locals: ReadonlyArray<{ name: string; data: Uint8Array }>
  centrals?: ReadonlyArray<{ local: number; name?: string; compression?: number; size?: number; originalSize?: number }>
  end?: { count?: number; directorySize?: number; directoryOffset?: number }
  zip64?: boolean
}): Uint8Array {
  const offsets: number[] = []
  const localParts: Uint8Array[] = []
  let at = 0

  for (const { name, data } of locals) {
    const nameBytes = strToU8(name)
    offsets.push(at)
    // Signature, version, flags, method (stored), time, date, crc, sizes, name and extra lengths.
    const header = fields([[4, 0x04034b50], [2, 20], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, data.length], [4, data.length], [2, nameBytes.length], [2, 0]])
    localParts.push(header, nameBytes, data)
    at += header.length + nameBytes.length + data.length
  }

  const directoryOffset = at
  const centralParts = centrals.map(({ local, name, compression = 0, size, originalSize }) => {
    const nameBytes = strToU8(name ?? locals[local]!.name)
    const length = locals[local]!.data.length
    return concat([
      fields([
        [4, 0x02014b50], [2, 20], [2, 20], [2, 0], [2, compression], [2, 0], [2, 0], [4, 0],
        [4, size ?? length], [4, originalSize ?? length], [2, nameBytes.length], [2, 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, offsets[local]!],
      ]),
      nameBytes,
    ])
  })
  const directory = concat(centralParts)
  const zip64Offset = directoryOffset + directory.length
  const zip64Parts = zip64
    ? [
        // ZIP64 end record: entry counts at +24 and +32, directory size and offset at +40 and +48.
        fields([[4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, centrals.length], [8, centrals.length], [8, directory.length], [8, directoryOffset]]),
        // Its locator: disk, the record's offset, disk count.
        fields([[4, 0x07064b50], [4, 0], [8, zip64Offset], [4, 1]]),
      ]
    : []
  const record = fields([
    [4, 0x06054b50], [2, 0], [2, 0],
    [2, end.count ?? centrals.length], [2, end.count ?? centrals.length],
    [4, end.directorySize ?? directory.length], [4, end.directoryOffset ?? directoryOffset], [2, 0],
  ])

  return concat([...localParts, directory, ...zip64Parts, record])
}
