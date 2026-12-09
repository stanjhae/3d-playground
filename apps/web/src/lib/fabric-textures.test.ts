import { BoxGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Texture, TextureLoader } from 'three'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { applyDesignOverrides } from './apply-overrides'
import type { MaterialOverride } from './design-schema'
import { customMapKey } from './fabric-maps'
import { CUSTOM_MAP_GRACE_MS, acquireCustomMap, preloadFabricMaps, releaseCustomMap } from './fabric-textures'

/** Each load of a URL gives a new texture, remembered with whether it was disposed. */
function fakeLoader() {
  const textures: Array<{ url: string; texture: Texture<HTMLImageElement>; disposed: () => boolean }> = []
  const pending: Array<() => void> = []
  let hold = false

  vi.spyOn(TextureLoader.prototype, 'loadAsync').mockImplementation((url: string) => {
    const texture = new Texture<HTMLImageElement>()
    let disposed = false
    texture.addEventListener('dispose', () => {
      disposed = true
    })
    textures.push({ url, texture, disposed: () => disposed })

    return hold ? new Promise((resolve) => pending.push(() => resolve(texture))) : Promise.resolve(texture)
  })

  return {
    textures,
    holdLoads: () => {
      hold = true
    },
    landLoads: () => pending.splice(0).forEach((land) => land()),
  }
}

/** The clone a material draws of `map`, as the garment would make it. */
function cloneOf({ url, map }: { url: string; map: Texture }) {
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
  mesh.name = 'body'
  const override: MaterialOverride = { meshName: 'body', color: '#3a5f8c', mapId: 'denim-twill', custom: { maps: { color: url }, repeat: [2, 2] } }
  applyDesignOverrides({ root: mesh, overrides: [override], maps: { [customMapKey({ url })]: map } })
  const clone = (mesh.material as MeshPhysicalMaterial).map!
  let disposed = false
  clone.addEventListener('dispose', () => {
    disposed = true
  })
  return { clone, disposed: () => disposed }
}

let urlCount = 0
const nextUrl = () => `blob:test/fabric-${(urlCount += 1)}`

describe('an imported fabric’s maps are freed when nothing uses them', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  // Review finding: they stayed in the module's cache, and on the GPU, for the life of the page.
  test('the last release disposes the texture and its clones, and a later use loads it again', async () => {
    const loader = fakeLoader()
    const url = nextUrl()

    const map = (await acquireCustomMap({ url, color: true }))!
    await acquireCustomMap({ url, color: true })
    const { clone, disposed: cloneDisposed } = cloneOf({ url, map })
    expect(clone).not.toBe(map)

    releaseCustomMap({ url })
    vi.advanceTimersByTime(CUSTOM_MAP_GRACE_MS + 1)
    expect(loader.textures[0]!.disposed()).toBe(false)

    releaseCustomMap({ url })
    vi.advanceTimersByTime(CUSTOM_MAP_GRACE_MS - 1)
    expect(loader.textures[0]!.disposed()).toBe(false)
    vi.advanceTimersByTime(2)
    expect(loader.textures[0]!.disposed()).toBe(true)
    expect(cloneDisposed()).toBe(true)

    const again = await acquireCustomMap({ url, color: true })
    expect(loader.textures).toHaveLength(2)
    expect(again).toBe(loader.textures[1]!.texture)
    releaseCustomMap({ url })
  })

  test('a use taken again within the grace keeps it (a remount, or new maps that still name it)', async () => {
    const loader = fakeLoader()
    const url = nextUrl()

    await acquireCustomMap({ url, color: false })
    releaseCustomMap({ url })
    await acquireCustomMap({ url, color: false })
    vi.advanceTimersByTime(CUSTOM_MAP_GRACE_MS * 2)

    expect(loader.textures).toHaveLength(1)
    expect(loader.textures[0]!.disposed()).toBe(false)
    releaseCustomMap({ url })
  })

  test('let go of while still loading: the texture is disposed when it lands, never kept', async () => {
    const loader = fakeLoader()
    loader.holdLoads()
    const url = nextUrl()

    const pending = acquireCustomMap({ url, color: true })
    releaseCustomMap({ url })
    vi.advanceTimersByTime(CUSTOM_MAP_GRACE_MS + 1)
    loader.landLoads()

    expect(await pending).toBeNull()
    expect(loader.textures[0]!.disposed()).toBe(true)

    // The next use loads afresh rather than finding a disposed one.
    const next = acquireCustomMap({ url, color: true })
    loader.landLoads()
    expect(await next).toBe(loader.textures[1]!.texture)
    releaseCustomMap({ url })
  })

  test('the presets’ maps are never freed', async () => {
    const loader = fakeLoader()
    await preloadFabricMaps({ mapId: 'denim-twill' })
    const urls = loader.textures.map((entry) => entry.url)

    for (const url of urls) {
      releaseCustomMap({ url })
    }

    vi.advanceTimersByTime(CUSTOM_MAP_GRACE_MS * 2)
    expect(loader.textures.length).toBeGreaterThan(0)
    expect(loader.textures.every((entry) => !entry.disposed())).toBe(true)
  })
})
