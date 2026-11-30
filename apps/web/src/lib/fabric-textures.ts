import { useEffect, useMemo, useState } from 'react'
import { NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture, TextureLoader } from 'three'

import { type FabricMapId, fabricMapFiles, isFabricMapId, surfaceMapKey } from './fabric-maps'

/**
 * The fabric maps a garment needs, loaded when a fabric is first worn rather
 * than all up front: 16 cloths' colour, roughness and normal maps come to
 * about 420 KiB, and a garment wears one or two. One texture per file for
 * the page; each material clones it with its own repeat.
 */

const loaded = new Map<string, Texture>()
const loading = new Map<string, Promise<Texture | null>>()
/** Files that have loaded or failed. */
const settled = new Set<string>()

function load({ url, color }: { url: string; color: boolean }) {
  const pending = loading.get(url)

  if (pending) {
    return pending
  }

  const promise = new TextureLoader()
    .loadAsync(url)
    .then((texture) => {
      texture.colorSpace = color ? SRGBColorSpace : NoColorSpace
      texture.wrapS = RepeatWrapping
      texture.wrapT = RepeatWrapping
      texture.anisotropy = 4
      texture.name = url
      loaded.set(url, texture)
      return texture
    })
    // A map that fails to load leaves the cloth plain, as before maps existed.
    .catch(() => null)
    .then((texture) => {
      settled.add(url)
      return texture
    })
  loading.set(url, promise)
  return promise
}

/** The record `applyLiveOverrides` takes: colour maps by mapId, surface maps by `surfaceMapKey`. */
function recordFor({ mapIds }: { mapIds: readonly FabricMapId[] }) {
  const record: Record<string, Texture> = {}

  for (const mapId of mapIds) {
    const files = fabricMapFiles({ mapId })
    const map = loaded.get(files.map)
    const rough = loaded.get(files.rough)
    const normal = files.normal ? loaded.get(files.normal) : undefined

    // All of a fabric's maps, or none yet (a failed file is left out).
    if ([files.map, files.rough, files.normal].some((url) => url && !settled.has(url))) {
      continue
    }

    if (map) {
      record[mapId] = map
    }

    if (rough) {
      record[surfaceMapKey({ mapId, kind: 'rough' })] = rough
    }

    if (normal) {
      record[surfaceMapKey({ mapId, kind: 'normal' })] = normal
    }
  }

  return record
}

/** Starts loading a fabric's maps (for a picker hover, or a design about to open). */
export function preloadFabricMaps({ mapId }: { mapId: FabricMapId }) {
  const files = fabricMapFiles({ mapId })
  return Promise.all([
    load({ url: files.map, color: true }),
    load({ url: files.rough, color: false }),
    files.normal ? load({ url: files.normal, color: false }) : null,
  ])
}

/**
 * The maps of the fabrics named in `mapIds` that have loaded so far. Each
 * fabric's three files arrive together: the record gains them in one
 * re-render once all have loaded, so a cloth never shows a colour map
 * without its finish.
 */
export function useFabricTextures({ mapIds }: { mapIds: readonly (string | undefined)[] }) {
  const wanted = [...new Set(mapIds.filter(isFabricMapId))].sort()
  const key = wanted.join(',')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    const ids = key ? (key.split(',') as FabricMapId[]) : []

    for (const mapId of ids) {
      const files = fabricMapFiles({ mapId })

      if (settled.has(files.map) && settled.has(files.rough) && (!files.normal || settled.has(files.normal))) {
        continue
      }

      void preloadFabricMaps({ mapId }).then(() => {
        if (live) {
          setVersion((value) => value + 1)
        }
      })
    }

    return () => {
      live = false
    }
  }, [key])

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` marks a load landing
  return useMemo(() => recordFor({ mapIds: key ? (key.split(',') as FabricMapId[]) : [] }), [key, version])
}
