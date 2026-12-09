import type { BaseFabricId } from '../fabrics.ts'
import type { FlpResult } from '../flp-api/client.ts'
import { CLOUD_UPLOAD_LIMITS, type PreparedUpload, type UploadLimits, prepareUpload } from '../prepare-upload.ts'
import type { PlacedUpload } from '../uploaded-images.ts'
import { type CanonicalCustomFabric, checkCustomFabric } from './custom-fabric.ts'
import { closestPatternFabric, fallbackPresetFor } from './drape-map.ts'
import { type ImportedFabric, type ImportedMap, U3M_LIMITS, U3M_MESSAGES, type U3mSource, parseU3m } from './u3m.ts'

/**
 * The studio's side of a fabric import: picked files → `parseU3m` → each
 * map made to fit and uploaded as an ordinary asset (so nothing on the
 * server changes: PNG or JPEG, at most 10 MB and, here, 2048 px a side) →
 * the `base.customFabric` the document stores. The steps that touch the
 * browser or the network come in as arguments, so the whole path is
 * tested without either.
 */

/** What the editor applies: the document's fabric and the preset beside it. */
export type ImportedCustomFabric = {
  customFabric: CanonicalCustomFabric
  fabric: BaseFabricId
}

/**
 * Fabric maps tile many times over a garment, so 2048 px is plenty and
 * keeps three of them light on a phone's GPU; the server's own cap is 4096.
 */
export const FABRIC_MAP_LIMITS: UploadLimits = { ...CLOUD_UPLOAD_LIMITS, maxDimension: 2048 }

/** A repeat to assume when the file doesn't give one: about the presets' own (cotton tiles 4 times in 400 mm). */
export const DEFAULT_REPEAT_MM = 100

export const IMPORT_MESSAGES = {
  ...U3M_MESSAGES,
  signIn: 'Sign in and save this design to import a fabric. Imported fabrics are kept with your design.',
  upload: 'The fabric’s maps couldn’t be uploaded. Check your connection and try again.',
  unreadable: 'One of the fabric’s maps couldn’t be opened as an image. Export it again as PNG or JPEG.',
  refused: 'That fabric couldn’t be added to this design.',
} as const

export type ImportResult =
  | { ok: true; imported: ImportedCustomFabric; sources: Record<string, string>; notes: string[] }
  | { ok: false; result: 'rejected' | 'upload_failed'; message: string }

type PickedFile = { name: string; size: number; webkitRelativePath?: string; arrayBuffer(): Promise<ArrayBuffer> }

/**
 * The picked or dropped files as a U3M source: one `.u3ma` (or `.zip`) is an
 * archive; anything else is loose files, at their folder paths when a
 * folder was picked. Sizes are checked before anything is read.
 */
export async function sourceFromFiles({ files }: { files: readonly PickedFile[] }): Promise<{ ok: true; source: U3mSource } | { ok: false; message: string }> {
  if (files.length === 0) {
    return { ok: false, message: U3M_MESSAGES['not-u3m'] }
  }

  if (files.length > U3M_LIMITS.maxFiles) {
    return { ok: false, message: U3M_MESSAGES['too-many-files'] }
  }

  if (files.reduce((sum, file) => sum + file.size, 0) > U3M_LIMITS.maxArchiveBytes) {
    return { ok: false, message: U3M_MESSAGES['too-large'] }
  }

  const archive = files.length === 1 && /\.(u3ma|zip)$/i.test(files[0]!.name) ? files[0]! : null

  if (archive) {
    return { ok: true, source: { kind: 'archive', bytes: new Uint8Array(await archive.arrayBuffer()) } }
  }

  // A picked folder names each file from the folder itself ("Denim/textures/a.png"); the folder's own name goes.
  const pathOf = (file: PickedFile) => (file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : '') || file.name

  return {
    ok: true,
    source: { kind: 'files', files: await Promise.all(files.map(async (file) => ({ path: pathOf(file), bytes: new Uint8Array(await file.arrayBuffer()) }))) },
  }
}

/** The average of RGBA pixels as #rrggbb, ignoring transparent ones: a colour map's tone. */
export function averageTone({ pixels }: { pixels: ArrayLike<number> }): `#${string}` {
  let r = 0
  let g = 0
  let b = 0
  let count = 0

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3]! < 8) {
      continue
    }

    r += pixels[i]!
    g += pixels[i + 1]!
    b += pixels[i + 2]!
    count += 1
  }

  if (count === 0) {
    return '#808080'
  }

  return `#${[r, g, b].map((sum) => Math.round(sum / count).toString(16).padStart(2, '0')).join('')}`
}

/** A colour map's tone, from the browser: drawn small and averaged. Null if it can't be drawn. */
export async function measureTone({ file }: { file: Blob }): Promise<`#${string}` | null> {
  try {
    const bitmap = await createImageBitmap(file, { resizeWidth: 32, resizeHeight: 32, resizeQuality: 'medium' })
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 32
    const context = canvas.getContext('2d', { willReadFrequently: true })

    if (!context) {
      bitmap.close()
      return null
    }

    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    return averageTone({ pixels: context.getImageData(0, 0, 32, 32).data })
  } catch {
    return null
  }
}

const round = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals

/** The stored fabric from a parsed one and its uploaded maps; checked by the document's own validator. */
export function customFabricFrom({
  fabric,
  assetIds,
  tone,
}: {
  fabric: ImportedFabric
  assetIds: { color?: string; normal?: string; roughness?: string }
  tone: `#${string}` | null
}): ImportedCustomFabric | null {
  const { drape } = closestPatternFabric({ hints: fabric.drape })
  const [width, height] = fabric.sizeMm ?? [DEFAULT_REPEAT_MM, DEFAULT_REPEAT_MM]
  const maps = Object.fromEntries(Object.entries(assetIds).flatMap(([slot, assetId]) => (assetId ? [[slot, { assetId }]] : [])))
  const customFabric: CanonicalCustomFabric = {
    name: fabric.name,
    maps,
    repeatMm: [round(width, 1), round(height, 1)],
    drape,
    ...(maps.color ? { tone: tone ?? '#808080' } : {}),
    ...(fabric.roughness !== undefined ? { roughness: round(fabric.roughness, 3) } : {}),
    ...(fabric.metalness !== undefined ? { metalness: round(fabric.metalness, 3) } : {}),
    ...(fabric.sheen !== undefined ? { sheen: round(fabric.sheen, 3) } : {}),
    ...(fabric.weightGsm !== undefined ? { weightGsm: round(fabric.weightGsm, 1) } : {}),
    ...(fabric.thicknessMm !== undefined ? { thicknessMm: round(fabric.thicknessMm, 2) } : {}),
    ...(fabric.composition ? { composition: fabric.composition } : {}),
  }
  let valid = true
  checkCustomFabric({ value: customFabric, path: '$', report: () => (valid = false) })
  return valid ? { customFabric, fabric: fallbackPresetFor({ drape }) } : null
}

/**
 * Import picked files as a fabric for a cloud design: parse, fit, upload,
 * describe. Stops at the first map that can't be prepared or uploaded;
 * maps already uploaded are left for the orphan cleanup, as any unused
 * upload is.
 */
export async function importFabric({
  files,
  upload,
  prepare = prepareUpload,
  tone = measureTone,
}: {
  files: readonly PickedFile[]
  upload: ({ file }: { file: Blob }) => Promise<FlpResult<PlacedUpload>>
  prepare?: (args: { file: Blob; name?: string; limits: UploadLimits }) => Promise<PreparedUpload>
  tone?: ({ file }: { file: Blob }) => Promise<`#${string}` | null>
}): Promise<ImportResult> {
  const picked = await sourceFromFiles({ files })

  if (!picked.ok) {
    return { ok: false, result: 'rejected', message: picked.message }
  }

  const parsed = parseU3m({ source: picked.source })

  if (!parsed.ok) {
    return { ok: false, result: 'rejected', message: parsed.message }
  }

  const { fabric } = parsed
  const assetIds: { color?: string; normal?: string; roughness?: string } = {}
  const sources: Record<string, string> = {}
  let measured: `#${string}` | null = null

  for (const slot of ['color', 'normal', 'roughness'] as const) {
    const map: ImportedMap | undefined = fabric.maps[slot]

    if (!map) {
      continue
    }

    const prepared = await prepare({ file: new Blob([map.bytes as BlobPart], { type: map.type }), name: map.path, limits: FABRIC_MAP_LIMITS })

    if (!prepared.ok) {
      return { ok: false, result: 'rejected', message: IMPORT_MESSAGES.unreadable }
    }

    if (slot === 'color') {
      measured = await tone({ file: prepared.file })
    }

    const uploaded = await upload({ file: prepared.file })

    if (!uploaded.ok) {
      return { ok: false, result: 'upload_failed', message: uploaded.code === 'account-changed' ? IMPORT_MESSAGES.refused : IMPORT_MESSAGES.upload }
    }

    assetIds[slot] = uploaded.data.assetId
    sources[uploaded.data.assetId] = uploaded.data.src
  }

  const imported = customFabricFrom({ fabric, assetIds, tone: measured })

  if (!imported) {
    return { ok: false, result: 'rejected', message: IMPORT_MESSAGES.refused }
  }

  return { ok: true, imported, sources, notes: fabric.notes }
}
