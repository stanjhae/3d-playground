import { afterEach, describe, expect, test, vi } from 'vitest'

import { RUNWAY_SECONDS_PER_TURN, getPublicScene, loadSceneAssets, nextShareView, runwayStep, share3dMode } from './share-3d'

describe('runway', () => {
  test('steps through the views in order and back to the front', () => {
    expect(nextShareView({ current: null, sleeves: true })).toBe('front')
    expect(nextShareView({ current: 'front', sleeves: true })).toBe('threeQuarter')
    expect(nextShareView({ current: 'back', sleeves: true })).toBe('left')
    expect(nextShareView({ current: 'right', sleeves: true })).toBe('front')
  })

  test('skips the sleeve views on a garment without sleeves', () => {
    expect(nextShareView({ current: 'back', sleeves: false })).toBe('front')
  })

  test('turns once every RUNWAY_SECONDS_PER_TURN, and never jumps on a long frame', () => {
    const second = Array.from({ length: 60 }, () => runwayStep({ delta: 1 / 60 })).reduce((sum, step) => sum + step, 0)
    expect(second * RUNWAY_SECONDS_PER_TURN).toBeCloseTo(2 * Math.PI)
    expect(runwayStep({ delta: 5 })).toBe(runwayStep({ delta: 1 / 20 }))
    expect(runwayStep({ delta: -1 })).toBe(0)
  })
})

describe('the share page 3D view', () => {
  test('loads by itself only where it should', () => {
    expect(share3dMode({ webgl: true, reducedMotion: false, deviceMemory: 8, cores: 8 })).toBe('auto')
    expect(share3dMode({ webgl: true, reducedMotion: false })).toBe('auto')
    expect(share3dMode({ webgl: false, reducedMotion: false })).toBe('off')
    expect(share3dMode({ webgl: false, reducedMotion: true })).toBe('off')
  })

  test('asks first under reduced motion, Save-Data or on a small device', () => {
    expect(share3dMode({ webgl: true, reducedMotion: true })).toBe('ask')
    expect(share3dMode({ webgl: true, reducedMotion: false, saveData: true })).toBe('ask')
    expect(share3dMode({ webgl: true, reducedMotion: false, deviceMemory: 2 })).toBe('ask')
    expect(share3dMode({ webgl: true, reducedMotion: false, cores: 2 })).toBe('ask')
  })

  test('reads the scene of the version the stills show, and nothing else', async () => {
    const asked: string[] = []
    const reply = (body: unknown, status = 200) =>
      (async (url: string) => {
        asked.push(url)
        return new Response(JSON.stringify(body), { status })
      }) as unknown as typeof fetch

    const scene = { seq: 4, document: { panels: {} }, assets: {} }
    expect(await getPublicScene({ slug: 'abc', seq: 4, fetchImpl: reply(scene) })).toEqual({ ok: true, scene })
    expect(asked).toEqual(['/api/flp/public/abc/scene?seq=4'])
    // A republish in between: the stills are of another version.
    expect(await getPublicScene({ slug: 'abc', seq: 3, fetchImpl: reply(scene) })).toEqual({ ok: false })
    expect(await getPublicScene({ slug: 'abc', seq: 4, fetchImpl: reply({}, 404) })).toEqual({ ok: false })
    const offline = (async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    expect(await getPublicScene({ slug: 'abc', seq: 4, fetchImpl: offline })).toEqual({ ok: false })
  })
})

describe('the 3D view’s images', () => {
  const assets = { asset_layerimage01: '/a/layer', asset_fabriccolor01: '/a/color', asset_fabricnormal1: '/a/normal' }
  const fabricMaps = ['asset_fabriccolor01', 'asset_fabricnormal1']

  /** A fetch where `failing` URLs answer 404, and the blobs each made and revoked. */
  function setup({ failing }: { failing: string[] }) {
    let made = 0
    const live = new Set<string>()
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test/${(made += 1)}`
      live.add(url)
      return url
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      live.delete(url)
    })
    const fetchImpl = (async (url: string) => (failing.includes(url) ? new Response('gone', { status: 404 }) : new Response(new Blob(['png'])))) as typeof fetch
    return { fetchImpl, live }
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('all load: every image is drawn', async () => {
    const { fetchImpl, live } = setup({ failing: [] })
    const loaded = await loadSceneAssets({ assets, fabricMaps, fetchImpl })

    expect(Object.keys(loaded.sources).sort()).toEqual(Object.keys(assets).sort())
    expect(loaded.fabricFailed).toBe(false)
    expect(live.size).toBe(3)
  })

  // Review finding: one fabric map's 404 took the whole 3D view down.
  test('a fabric map that fails drops all of the fabric’s maps (the closest preset draws) and keeps the view', async () => {
    const { fetchImpl, live } = setup({ failing: ['/a/normal'] })
    const loaded = await loadSceneAssets({ assets, fabricMaps, fetchImpl })

    expect(Object.keys(loaded.sources)).toEqual(['asset_layerimage01'])
    expect(loaded.fabricFailed).toBe(true)
    // The colour map's blob was made, then let go.
    expect([...live]).toEqual([loaded.sources.asset_layerimage01])
  })

  test('a layer’s image that fails still fails the view, letting go of every blob made', async () => {
    const { fetchImpl, live } = setup({ failing: ['/a/layer'] })

    await expect(loadSceneAssets({ assets, fabricMaps, fetchImpl })).rejects.toThrow('asset unavailable')
    expect(live.size).toBe(0)
  })
})
