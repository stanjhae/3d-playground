import { GRAPHIC_IDS } from './graphics-ids.gen.ts'
import { READY_PRINT_ROWS } from './ready-prints.gen.ts'

/**
 * Graphics shipped with the app (public/graphics/<id>.svg) are not uploads: they get stable
 * `asset_lib_<slug>` ids that need no asset row, and their bytes always
 * come from the app bundle. The Patterns step's ready-made prints
 * (public/graphics/print-<id>.svg, `ready-prints.ts`) ship the same way. Every other image id must be a finalized
 * upload (S01 #170).
 */

const LIBRARY_PREFIX = 'asset_lib_'

export const LIBRARY_ASSET_SOURCES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries([...GRAPHIC_IDS, ...READY_PRINT_ROWS.map(([id]) => id)].map((id) => [`${LIBRARY_PREFIX}${id}`, `/graphics/${id}.svg`])),
)

const LIBRARY_ID_BY_SOURCE = new Map(
  Object.entries(LIBRARY_ASSET_SOURCES).map(([id, src]) => [src, id]),
)

export function libraryAssetId({ src }: { src: string }) {
  return LIBRARY_ID_BY_SOURCE.get(src) ?? null
}

export function isLibraryAssetId({ assetId }: { assetId: string }) {
  return assetId in LIBRARY_ASSET_SOURCES
}
