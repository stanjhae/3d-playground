import { describe, expect, test, vi } from 'vitest'

import { chunkIsGone, claimReload, failedChunkUrl, installChunkSkewReload } from './chunk-skew-reload'

const CHUNK = 'https://beta.example/assets/SectionFill-OLDHASH1.js'

function memoryStorage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) }
}

function response({ status, type }: { status: number; type: string }) {
  return { status, headers: new Headers({ 'content-type': type }) }
}

function setup({ online, answer }: { online: boolean; answer: () => Promise<ReturnType<typeof response>> }) {
  const target = new EventTarget()
  const reload = vi.fn()
  const fetch = vi.fn(answer)
  const storage = memoryStorage()
  installChunkSkewReload({
    target: target as unknown as Window,
    online: () => online,
    fetch,
    storage: () => storage,
    reload,
  })
  const fail = async () => {
    const event = new Event('vite:preloadError', { cancelable: true }) as Event & { payload?: unknown }
    event.payload = new TypeError(`Failed to fetch dynamically imported module: ${CHUNK}`)
    target.dispatchEvent(event)
    await new Promise((resolve) => setTimeout(resolve, 0))
    return event
  }
  return { reload, fetch, fail }
}

describe('reloading for a stale build (deploy skew)', () => {
  test('offline: no check, no reload; the panel keeps its Retry', async () => {
    const { reload, fetch, fail } = setup({ online: false, answer: async () => response({ status: 404, type: 'text/html' }) })
    const event = await fail()
    expect(fetch).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  test('online, and the chunk is gone after a deploy: one reload per session', async () => {
    const { reload, fetch, fail } = setup({ online: true, answer: async () => response({ status: 404, type: 'text/html; charset=utf-8' }) })
    await fail()
    expect(fetch).toHaveBeenCalledWith(CHUNK, { method: 'HEAD', cache: 'no-store' })
    expect(reload).toHaveBeenCalledTimes(1)

    await fail()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('online, but the chunk is still there (a flaky connection): no reload', async () => {
    const { reload, fail } = setup({ online: true, answer: async () => response({ status: 200, type: 'text/javascript' }) })
    await fail()
    expect(reload).not.toHaveBeenCalled()
  })

  test('online, but the check itself fails: no reload', async () => {
    const { reload, fail } = setup({
      online: true,
      answer: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await fail()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('the parts', () => {
  test('the chunk URL, where the browser names it', () => {
    expect(failedChunkUrl(new TypeError(`Failed to fetch dynamically imported module: ${CHUNK}`))).toBe(CHUNK)
    expect(failedChunkUrl(new TypeError(`error loading dynamically imported module: ${CHUNK}`))).toBe(CHUNK)
    expect(failedChunkUrl(new Error('Unable to preload CSS for /assets/a-OLD.css'))).toBe('/assets/a-OLD.css')
    expect(failedChunkUrl(new TypeError('Importing a module script failed.'))).toBeNull()
  })

  test('a 200 with the site’s HTML in place of the chunk is gone too', async () => {
    expect(await chunkIsGone({ url: CHUNK, fetch: async () => response({ status: 200, type: 'text/html' }) })).toBe(true)
  })

  test('blocked storage never reloads', () => {
    expect(
      claimReload({
        storage: () => {
          throw new Error('SecurityError')
        },
      }),
    ).toBe(false)
  })
})
