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
