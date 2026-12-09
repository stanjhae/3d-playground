import { useEffect, useMemo, useState } from 'react'
import { NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture, TextureLoader } from 'three'

import { disposeFabricMapClones } from './apply-overrides'
import type { MaterialOverride } from './design-schema'
import { type FabricMapId, customMapKey, fabricMapFiles, isFabricMapId, surfaceMapKey } from './fabric-maps'

/**
 * The fabric maps a garment needs, loaded when a fabric is first worn rather
 * than all up front: 16 cloths' colour, roughness and normal maps come to
 * about 420 KiB, and a garment wears one or two. One texture per file for
 * the page; each material clones it with its own repeat. The presets' maps
 * stay for the page; an imported fabric's are counted by who uses them,
 * and freed when the last lets go (`releaseCustomMap`).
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

  // Let go of while it loaded (an imported map nothing uses any more).
  const forgotten = () => loading.get(url) !== promise

  const promise: Promise<Texture | null> = new TextureLoader()
    .loadAsync(url)
    .then((texture) => {
      if (forgotten()) {
        texture.dispose()
        return null
      }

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
      if (!forgotten()) {
        settled.add(url)
      }

      return texture
    })
  loading.set(url, promise)
  return promise
}

/** How long an imported map nobody uses is kept, so a remount or a new set of maps that still names it doesn't load it again. */
export const CUSTOM_MAP_GRACE_MS = 2_000

/** How many users each imported fabric's map has, by URL. Preset maps are never counted. */
const customUsers = new Map<string, number>()

/** Takes a use of an imported fabric's map, loading it if needed. Pair each with `releaseCustomMap`. */
export function acquireCustomMap({ url, color }: { url: string; color: boolean }): Promise<Texture | null> {
  customUsers.set(url, (customUsers.get(url) ?? 0) + 1)
  return settled.has(url) ? Promise.resolve(loaded.get(url) ?? null) : load({ url, color })
}

/**
 * Lets go of a use. When the last one goes (and none comes back within
 * `CUSTOM_MAP_GRACE_MS`), the texture and every clone made of it are
 * disposed and forgotten, as is a load still under way.
 */
export function releaseCustomMap({ url }: { url: string }) {
  const users = customUsers.get(url)

  if (users === undefined) {
    return
  }

  if (users > 1) {
    customUsers.set(url, users - 1)
    return
  }

  customUsers.delete(url)
  setTimeout(() => {
    if (customUsers.has(url)) {
      return
    }

    const texture = loaded.get(url)

    if (texture) {
      disposeFabricMapClones({ map: texture })
      texture.dispose()
    }

    loaded.delete(url)
    loading.delete(url)
    settled.delete(url)
  }, CUSTOM_MAP_GRACE_MS)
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

/** An imported fabric's maps as `load` takes them: colour maps in sRGB, the rest as data. */
function customFiles({ custom }: { custom: readonly (MaterialOverride['custom'] | undefined)[] }) {
  const files = new Map<string, boolean>()

  for (const entry of custom) {
    if (entry?.maps.color) files.set(entry.maps.color, true)
    if (entry?.maps.normal) files.set(entry.maps.normal, false)
    if (entry?.maps.roughness) files.set(entry.maps.roughness, false)
  }

  return files
}

/**
 * Imported fabrics' maps that have loaded, keyed by `customMapKey`. Each is
 * its own upload, so they come and go with the design: held while this
 * garment names them, freed once nothing does; a failed one leaves
 * the closest preset drawn (`apply-overrides.ts` waits for all of a
 * fabric's maps).
 */
function useCustomTextures({ custom }: { custom: readonly (MaterialOverride['custom'] | undefined)[] }) {
  const files = customFiles({ custom })
  const key = [...files].map(([url, color]) => `${color ? 'c' : 'd'}${url}`).sort().join('\n')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    const urls = key ? key.split('\n') : []

    for (const entry of urls) {
      const url = entry.slice(1)
      const ready = settled.has(url)
      const pending = acquireCustomMap({ url, color: entry.startsWith('c') })

      if (!ready) {
        void pending.then(() => {
          if (live) {
            setVersion((value) => value + 1)
          }
        })
      }
    }

    return () => {
      live = false

      for (const entry of urls) {
        releaseCustomMap({ url: entry.slice(1) })
      }
    }
  }, [key])

  return useMemo(() => {
    const record: Record<string, Texture> = {}

    for (const entry of key ? key.split('\n') : []) {
      const texture = loaded.get(entry.slice(1))

      if (texture) {
        record[customMapKey({ url: entry.slice(1) })] = texture
      }
    }

    return record
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` marks a load landing
  }, [key, version])
}

/**
 * The maps of the fabrics named in `mapIds` that have loaded so far. Each
 * fabric's three files arrive together: the record gains them in one
 * re-render once all have loaded, so a cloth never shows a colour map
 * without its finish. An imported fabric's own maps (`custom`) are added
 * by `customMapKey`.
 */
export function useFabricTextures({
  mapIds,
  custom = [],
}: {
  mapIds: readonly (string | undefined)[]
  custom?: readonly (MaterialOverride['custom'] | undefined)[]
}) {
  const imported = useCustomTextures({ custom })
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
  const presets = useMemo(() => recordFor({ mapIds: key ? (key.split(',') as FabricMapId[]) : [] }), [key, version])
  return useMemo(() => (Object.keys(imported).length > 0 ? { ...presets, ...imported } : presets), [presets, imported])
}
