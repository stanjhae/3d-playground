import { describe, expect, test } from 'vitest'

import { STALE_CHUNK_RELOAD_WINDOW_MS, claimStaleChunkReload, installStaleChunkReload } from './stale-chunk-reload'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  }
}

function harness({ storage = () => memoryStorage() as Storage }: { storage?: () => Storage } = {}) {
  const target = new EventTarget()
  let reloads = 0
  let clock = 1_000_000

  installStaleChunkReload({
    target: target as unknown as Window,
    storage,
    reload: () => {
      reloads += 1
    },
    now: () => clock,
  })

  return {
    reloads: () => reloads,
    advance: (ms: number) => {
      clock += ms
    },
    /** Fires the event; true when the error was let through. */
    fire: () => target.dispatchEvent(new Event('vite:preloadError', { cancelable: true })),
  }
}

describe('reloading once for a stale chunk after a deploy', () => {
  test('the first failed chunk reloads the page and swallows the error', () => {
    const shared = memoryStorage() as Storage
    const h = harness({ storage: () => shared })

    expect(h.fire()).toBe(false)
    expect(h.reloads()).toBe(1)
  })

  test('another failure straight after the reload lets the error through instead of looping', () => {
    const shared = memoryStorage() as Storage
    const before = harness({ storage: () => shared })
    before.fire()

    // The reloaded page, same session storage.
    const after = harness({ storage: () => shared })
    expect(after.fire()).toBe(true)
    expect(after.reloads()).toBe(0)

    // A later deploy in the same session is recovered again.
    after.advance(STALE_CHUNK_RELOAD_WINDOW_MS)
    expect(after.fire()).toBe(false)
    expect(after.reloads()).toBe(1)
  })

  test('storage that throws never reloads', () => {
    const blocked = harness({
      storage: () => {
        throw new DOMException('denied', 'SecurityError')
      },
    })
    expect(blocked.fire()).toBe(true)
    expect(blocked.reloads()).toBe(0)

    const failing = { getItem: () => null, setItem: () => { throw new Error('quota') } }
    expect(claimStaleChunkReload({ storage: failing, now: 1 })).toBe(false)
  })
})
