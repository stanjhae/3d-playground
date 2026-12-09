// three ships fflate (it reads zipped FBX and 3MF with it), so the zip reader
// costs no new dependency; its types come with @types/three.
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js'

/**
 * Reads a U3M fabric (Vizoo's Unified 3D Material, BSD-3-Clause; schema at
 * github.com/vizoogmbh/u3m, versions 1.0 and 1.1): a JSON file plus texture
 * images, either zipped as one `.u3ma` or dropped as loose files. Pure and
 * synchronous: no DOM, no network, so it is unit-tested with synthetic
 * archives and never touches a third-party sample.
 *
 * Only what the studio uses is read and checked: the name, the colour,
 * normal and roughness maps of the face shown, the physical size of one
 * repeat, and the cloth's weight, thickness and composition. Everything
 * else (alpha, displacement, anisotropy, the back and side faces) is
 * ignored, so a file that is valid U3M but odd in those parts still opens.
 *
 * A fabric file comes from outside, so it is refused before anything is
 * decoded when it is too big, holds too many files, names a path that
 * climbs out of its folder, or points at an image that isn't PNG, JPEG or
 * WebP.
 */

export const U3M_LIMITS = {
  /** The `.u3ma`, or all dropped files together. */
  maxArchiveBytes: 30 * 1024 * 1024,
  /** Entries in an archive, or dropped files. A U3M has a JSON, a handful of maps and a preview. */
  maxFiles: 64,
  /** One unpacked entry: the size the archive declares, which fflate never inflates past. */
  maxEntryBytes: 40 * 1024 * 1024,
  /** All unpacked entries together. */
  maxUnpackedBytes: 120 * 1024 * 1024,
  /** The U3M JSON itself, and the FAB physics JSON it may point at (raw samples run to about 1 MB). */
  maxJsonBytes: 4 * 1024 * 1024,
  maxNameLength: 80,
  maxCompositionLength: 120,
} as const

export type MapType = 'image/png' | 'image/jpeg' | 'image/webp'

export type ImportedMap = {
  /** The path inside the U3M, for messages. */
  path: string
  bytes: Uint8Array
  type: MapType
}

/**
 * What the drape is mapped from (`drape-map.ts`): measured or declared
 * values only, each left out when the file doesn't give it.
 */
export type DrapeHints = {
  weightGsm?: number
  thicknessMm?: number
  /** Browzwear bending stiffness, the mean of length and width (its own unit, about dyn·cm). */
  bend?: number
  /** Browzwear stretch stiffness, the mean of length and width (its own unit, about g/cm). */
  stretch?: number
  /** Knitted (stretchy) rather than woven, when the file says. */
  knit?: boolean
  /** Where the bend and stretch came from. */
  source: 'browzwear' | 'u3m' | 'none'
}

export type ImportedFabric = {
  name: string
  maps: { color?: ImportedMap; normal?: ImportedMap; roughness?: ImportedMap }
  /** One repeat of the maps, millimetres [width, height]; null when the file doesn't say. */
  sizeMm: [number, number] | null
  /** The shader constants the studio can use when there is no map for them, each 0–1. */
  roughness?: number
  metalness?: number
  sheen?: number
  weightGsm?: number
  thicknessMm?: number
  /** "80% Cotton, 20% Elastane". */
  composition?: string
  drape: DrapeHints
  /** Things the import left out, in plain words, for the person to know. */
  notes: string[]
}

export type U3mErrorCode =
  | 'too-large'
  | 'too-many-files'
  | 'not-u3m'
  | 'unsafe-path'
  | 'bad-json'
  | 'no-maps'
  | 'missing-map'
  | 'unsupported-image'

export type U3mResult = { ok: true; fabric: ImportedFabric } | { ok: false; code: U3mErrorCode; message: string }

/** Plain words for each refusal, as the studio shows them. */
export const U3M_MESSAGES: Record<U3mErrorCode, string> = {
  'too-large': 'That fabric file is too big. Fabrics up to 30 MB can be imported; export it with smaller maps.',
  'too-many-files': 'That fabric holds too many files to be a single fabric.',
  'not-u3m': 'That isn’t a U3M fabric. Choose a .u3ma file, or a .u3m file with its maps.',
  'unsafe-path': 'That fabric file names files outside its own folder, so it wasn’t opened.',
  'bad-json': 'That fabric’s description couldn’t be read. Export it again from the app it came from.',
  'no-maps': 'That fabric has no colour, normal or roughness map to show.',
  'missing-map': 'A map that fabric names is missing. Import the .u3ma, or the .u3m together with its maps.',
  'unsupported-image': 'That fabric’s maps are in a format the studio can’t show. Export them as PNG or JPEG.',
}

export type U3mSource =
  /** A `.u3ma` (or a zip of a `.u3m` folder). */
  | { kind: 'archive'; bytes: Uint8Array }
  /** Loose files: a `.u3m` and its maps, each at its path relative to what was picked. */
  | { kind: 'files'; files: ReadonlyArray<{ path: string; bytes: Uint8Array }> }

type Json = Record<string, unknown>

const fail = (code: U3mErrorCode): U3mResult => ({ ok: false, code, message: U3M_MESSAGES[code] })

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

const finite = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/**
 * A relative path that stays inside its folder (the spec's own rule, U3M
 * "paths"): no leading slash or drive, no backslash, no `.`, `..` or `~`
 * segment, no control characters or `$`/`%` (environment variables).
 */
export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.length > 1024 || path.startsWith('/') || path.includes('\\') || /^[a-z]:/i.test(path)) {
    return false
  }

  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (/[\u0000-\u001f\u007f$%<>:"|]/.test(path)) {
    return false
  }

  const segments = path.split('/')
  // A directory entry ends in a slash: its last segment is empty.
  const named = path.endsWith('/') ? segments.slice(0, -1) : segments
  return named.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..' && segment !== '~')
}

/** The image type by its first bytes, never by its name. */
export function sniffImageType(bytes: Uint8Array): MapType | 'image/tiff' | null {
  const at = (index: number) => bytes[index] ?? -1

  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) {
    return 'image/png'
  }

  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) {
    return 'image/jpeg'
  }

  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))

  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return 'image/webp'
  }

  if ((at(0) === 0x49 && at(1) === 0x49 && at(2) === 0x2a) || (at(0) === 0x4d && at(1) === 0x4d && at(3) === 0x2a)) {
    return 'image/tiff'
  }

  return null
}

type Files = Map<string, Uint8Array>

const ZIP_EOCD = 0x06054b50
const ZIP64_LOCATOR = 0x07064b50
const ZIP_CENTRAL = 0x02014b50
const ZIP_LOCAL = 0x04034b50
/** A ZIP64 marker: the real value is in a ZIP64 record this reader doesn't take. */
const ZIP64_32 = 0xffffffff
const ZIP64_16 = 0xffff

/**
 * The zip's own directory, read before fflate sees it, so a crafted one is
 * refused instead of hanging or multiplying memory. fflate trusts the
 * directory: a ZIP64 marker without its extra field loops forever, and a
 * stored entry is copied at the size its header claims, so many entries
 * pointing at one big blob each copy it. A fabric is small and never
 * needs ZIP64, so any ZIP64 marker is refused, as is an entry count past
 * the cap, a directory outside the file, and entries whose bytes overlap
 * or share a header.
 */
export function checkZipDirectory({ bytes }: { bytes: Uint8Array }): U3mErrorCode | null {
  try {
    return readZipDirectory({ bytes })
  } catch {
    // A read past the end: a directory that points outside the file.
    return 'not-u3m'
  }
}

function readZipDirectory({ bytes }: { bytes: Uint8Array }): U3mErrorCode | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)

  if (bytes.length < 22) {
    return 'not-u3m'
  }

  // The end-of-central-directory record, found the way fflate finds it:
  // the last one, within the 64 KiB a comment can take.
  let end = bytes.length - 22

  while (u32(end) !== ZIP_EOCD) {
    if (end === 0 || bytes.length - end > 65558) {
      return 'not-u3m'
    }

    end -= 1
  }

  const disk = u16(end + 4)
  const directoryDisk = u16(end + 6)
  const onDisk = u16(end + 8)
  const count = u16(end + 10)
  const directorySize = u32(end + 12)
  const directoryOffset = u32(end + 16)

  if (end >= 20 && u32(end - 20) === ZIP64_LOCATOR) {
    return 'not-u3m'
  }

  if (onDisk === ZIP64_16 || count === ZIP64_16 || directorySize === ZIP64_32 || directoryOffset === ZIP64_32) {
    return 'not-u3m'
  }

  // One file, one disk.
  if (disk !== 0 || directoryDisk !== 0 || onDisk !== count) {
    return 'not-u3m'
  }

  if (count > U3M_LIMITS.maxFiles) {
    return 'too-many-files'
  }

  if (directoryOffset + directorySize > end) {
    return 'not-u3m'
  }

  // Each entry's header and bytes, [from, to), to check none overlap.
  const spans: Array<[number, number]> = []
  const offsets = new Set<number>()
  const directoryEnd = directoryOffset + directorySize
  let at = directoryOffset

  for (let index = 0; index < count; index += 1) {
    if (at + 46 > directoryEnd || u32(at) !== ZIP_CENTRAL) {
      return 'not-u3m'
    }

    const compressedSize = u32(at + 20)
    const originalSize = u32(at + 24)
    const local = u32(at + 42)

    if (compressedSize === ZIP64_32 || originalSize === ZIP64_32 || local === ZIP64_32) {
      return 'not-u3m'
    }

    const next = at + 46 + u16(at + 28) + u16(at + 30) + u16(at + 32)

    if (next > directoryEnd || offsets.has(local) || local + 30 > directoryOffset || u32(local) !== ZIP_LOCAL) {
      return 'not-u3m'
    }

    // fflate reads an entry's bytes from just past its local header.
    const data = local + 30 + u16(local + 26) + u16(local + 28)

    if (data + compressedSize > directoryOffset) {
      return 'not-u3m'
    }

    offsets.add(local)
    spans.push([local, data + compressedSize])
    at = next
  }

  spans.sort((a, b) => a[0] - b[0])

  for (let index = 1; index < spans.length; index += 1) {
    if (spans[index]![0] < spans[index - 1]![1]) {
      return 'not-u3m'
    }
  }

  return null
}

/** The archive's entries, or a refusal before anything big is inflated. */
function unpack({ bytes }: { bytes: Uint8Array }): { ok: true; files: Files } | { ok: false; code: U3mErrorCode } {
  if (bytes.length > U3M_LIMITS.maxArchiveBytes) {
    return { ok: false, code: 'too-large' }
  }

  // A zip starts with a local file header ("PK\3\4"); anything else isn't one.
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return { ok: false, code: 'not-u3m' }
  }

  const structural = checkZipDirectory({ bytes })

  if (structural) {
    return { ok: false, code: structural }
  }

  let count = 0
  let total = 0
  let refusal: U3mErrorCode | null = null

  try {
    // The filter sees every entry before it is inflated, with the sizes the
    // archive declares; fflate inflates into a buffer of exactly the
    // unpacked size, so a lying deflated entry is cut short, never grown
    // (no zip bomb). A stored entry is copied at its packed size instead,
    // so the two must agree, and the larger counts toward the total.
    const entries = unzipSync(bytes, {
      filter: (file) => {
        count += 1

        if (refusal) {
          return false
        }

        const size = Math.max(file.size, file.originalSize)

        if (count > U3M_LIMITS.maxFiles) {
          refusal = 'too-many-files'
        } else if (!isSafeRelativePath(file.name)) {
          refusal = 'unsafe-path'
        } else if (file.compression !== 0 && file.compression !== 8) {
          refusal = 'not-u3m'
        } else if (file.compression === 0 && file.size !== file.originalSize) {
          refusal = 'not-u3m'
        } else if (size > U3M_LIMITS.maxEntryBytes || (total += size) > U3M_LIMITS.maxUnpackedBytes) {
          refusal = 'too-large'
        }

        // Directories carry no bytes.
        return !refusal && !file.name.endsWith('/')
      },
    })

    if (refusal) {
      return { ok: false, code: refusal }
    }

    return { ok: true, files: new Map(Object.entries(entries)) }
  } catch {
    return { ok: false, code: refusal ?? 'not-u3m' }
  }
}

function looseFiles({ files }: { files: ReadonlyArray<{ path: string; bytes: Uint8Array }> }): { ok: true; files: Files } | { ok: false; code: U3mErrorCode } {
  if (files.length > U3M_LIMITS.maxFiles) {
    return { ok: false, code: 'too-many-files' }
  }

  if (files.reduce((sum, file) => sum + file.bytes.length, 0) > U3M_LIMITS.maxArchiveBytes) {
    return { ok: false, code: 'too-large' }
  }

  if (files.some((file) => !isSafeRelativePath(file.path))) {
    return { ok: false, code: 'unsafe-path' }
  }

  return { ok: true, files: new Map(files.map((file) => [file.path, file.bytes])) }
}

function folderOf(path: string) {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash + 1)
}

function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1).toLowerCase()
}

/**
 * A file the U3M names, relative to its own folder. Dropped files may have
 * lost their folders, so loose files are also matched by name alone, when
 * exactly one has it.
 */
function findFile({ files, from, path, loose }: { files: Files; from: string; path: string; loose: boolean }) {
  const wanted = `${folderOf(from)}${path}`
  const exact = files.get(wanted)

  if (exact) {
    return exact
  }

  const lower = wanted.toLowerCase()
  const caseless = [...files.keys()].filter((key) => key.toLowerCase() === lower)

  if (caseless.length === 1) {
    return files.get(caseless[0]!)
  }

  if (loose) {
    const named = [...files.keys()].filter((key) => baseName(key) === baseName(path))
    return named.length === 1 ? files.get(named[0]!) : undefined
  }

  return undefined
}

function readJson({ bytes }: { bytes: Uint8Array }): unknown {
  if (bytes.length > U3M_LIMITS.maxJsonBytes) {
    return undefined
  }

  try {
    // TextDecoder drops a leading byte-order mark, which some exporters write.
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return undefined
  }
}

/** A texture's image and size, from a `texture_and_*` entry. */
function textureImage(entry: unknown): { path: string; width?: number; height?: number } | null {
  const texture = isRecord(entry) ? entry.texture : undefined
  const image = isRecord(texture) ? texture.image : undefined

  if (!isRecord(image) || typeof image.path !== 'string' || image.path.length === 0) {
    return null
  }

  return { path: image.path, width: finite(image.width), height: finite(image.height) }
}

/** A `texture_and_number` constant, kept only when it is in 0–1. */
function constant01(entry: unknown): number | undefined {
  const value = isRecord(entry) ? finite(entry.constant) : undefined
  return value !== undefined && value >= 0 && value <= 1 ? value : undefined
}

function cleanText({ value, max }: { value: unknown; max: number }): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return text ? (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text) : undefined
}

/** "80% Cotton, 20% Elastane", from U3M 1.1 `physics.composition.parts`. */
function compositionOf(physics: Json | null): string | undefined {
  const parts = isRecord(physics?.composition) ? physics.composition.parts : undefined

  if (!Array.isArray(parts)) {
    return undefined
  }

  const words = parts.flatMap((part) => {
    if (!isRecord(part)) {
      return []
    }

    const ratio = finite(part.ratio)
    const label = part.type === 'other' || part.type === 'unknown' ? part.name : part.type
    const name = cleanText({ value: label ?? part.name, max: 40 })

    if (!name || ratio === undefined || ratio <= 0 || ratio > 1) {
      return []
    }

    return [`${Math.round(ratio * 100)}% ${name}`]
  })

  return words.length > 0 ? cleanText({ value: words.join(', '), max: U3M_LIMITS.maxCompositionLength }) : undefined
}

/** Whether U3M 1.1's construction says knitted or woven. */
function knitOf(physics: Json | null): boolean | undefined {
  const construction = isRecord(physics?.construction) ? physics.construction : null
  const words = `${construction?.type ?? ''} ${construction?.name ?? ''}`

  if (/knit|jersey|interlock|rib/i.test(words)) {
    return true
  }

  return /woven|weave|twill|satin|plain/i.test(words) ? false : undefined
}

/** One repeat in millimetres: U3M 1.1 sizes images in mm, 1.0 in cm. */
function sizeOf({ image, schema }: { image: { width?: number; height?: number }; schema: string }): [number, number] | null {
  const scale = schema.startsWith('1.0') ? 10 : 1
  const width = (image.width ?? 0) * scale
  const height = (image.height ?? 0) * scale
  const inRange = (value: number) => value >= 1 && value <= 10_000
  return inRange(width) && inRange(height) ? [width, height] : null
}

/** Read a U3M fabric, or say in plain words why not. */
export function parseU3m({ source }: { source: U3mSource }): U3mResult {
  const unpacked = source.kind === 'archive' ? unpack({ bytes: source.bytes }) : looseFiles({ files: source.files })

  if (!unpacked.ok) {
    return fail(unpacked.code)
  }

  const { files } = unpacked
  const loose = source.kind === 'files'
  const descriptions = [...files.keys()].filter((path) => /\.u3m$/i.test(path))

  // One fabric per import: a second description would leave it unclear which.
  if (descriptions.length !== 1) {
    return fail('not-u3m')
  }

  const from = descriptions[0]!
  const root = readJson({ bytes: files.get(from)! })

  if (!isRecord(root) || !isRecord(root.material)) {
    return fail('bad-json')
  }

  const schema = typeof root.schema === 'string' ? root.schema : '1.1'
  const material = root.material
  const notes: string[] = []
  // The front, else the back, else the side (U3M: "if null, but back is not null, use back").
  const face = [material.front, material.back, material.side].find(isRecord)

  if (!face) {
    return fail('no-maps')
  }

  const maps: ImportedFabric['maps'] = {}
  let sizeMm: [number, number] | null = null

  for (const [slot, entry] of [
    ['color', face.basecolor],
    ['normal', face.normal],
    ['roughness', face.roughness],
  ] as const) {
    const image = textureImage(entry)

    if (!image) {
      continue
    }

    if (!isSafeRelativePath(image.path)) {
      return fail('unsafe-path')
    }

    const bytes = findFile({ files, from, path: image.path, loose })

    if (!bytes) {
      return fail('missing-map')
    }

    const type = sniffImageType(bytes)

    if (type === null || type === 'image/tiff') {
      return fail('unsupported-image')
    }

    maps[slot] = { path: image.path, bytes, type }
    sizeMm ??= sizeOf({ image, schema })
  }

  if (!maps.color && !maps.normal && !maps.roughness) {
    return fail('no-maps')
  }

  if (!sizeMm) {
    notes.push('The file doesn’t give the size of its maps, so the repeat is a guess.')
  }

  const physics = isRecord(material.physics) ? material.physics : null
  const weight = finite(physics?.weight)
  const thickness = finite(physics?.thickness)
  // Vendor `custom` sections (Browzwear's stretch and bend, say) are not read:
  // U3M 1.1 allows reading another company's section only if it agreed
  // (u3m1.1/changes.txt), and none has agreed with FLV. The drape comes from
  // the open fields alone: weight, thickness and construction.
  const weightGsm = weight !== undefined && weight > 0 && weight <= 3000 ? weight : undefined
  const thicknessMm = thickness !== undefined && thickness > 0 && thickness <= 50 ? thickness : undefined
  const knit = knitOf(physics)

  const drape: DrapeHints = {
    source: weightGsm !== undefined || thicknessMm !== undefined ? 'u3m' : 'none',
    ...(weightGsm !== undefined ? { weightGsm } : {}),
    ...(thicknessMm !== undefined ? { thicknessMm } : {}),
    ...(knit !== undefined ? { knit } : {}),
  }

  if (drape.source === 'none') {
    notes.push('The file has no weight or physics, so the drape is a default.')
  }

  const roughness = maps.roughness ? undefined : constant01(face.roughness)
  const metalness = constant01(face.metalness)
  const sheen = constant01(face.sheen_value)
  const composition = compositionOf(physics)

  return {
    ok: true,
    fabric: {
      name: cleanText({ value: material.name, max: U3M_LIMITS.maxNameLength }) ?? cleanText({ value: baseName(from).replace(/\.u3m$/i, ''), max: U3M_LIMITS.maxNameLength }) ?? 'Imported fabric',
      maps,
      sizeMm,
      ...(roughness !== undefined ? { roughness } : {}),
      ...(metalness !== undefined && metalness > 0 ? { metalness } : {}),
      ...(sheen !== undefined && sheen > 0 ? { sheen } : {}),
      ...(weightGsm !== undefined ? { weightGsm } : {}),
      ...(thicknessMm !== undefined ? { thicknessMm } : {}),
      ...(composition ? { composition } : {}),
      drape,
      notes,
    },
  }
}
