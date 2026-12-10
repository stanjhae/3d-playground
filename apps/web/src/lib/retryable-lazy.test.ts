import { createElement } from 'react'
import { prerender } from 'react-dom/static'
import { describe, expect, test, vi } from 'vitest'

import { failedAssetUrl, isChunkLoadError, isLoadError } from './load-error'
import { requestLazyRetry, retryableLazy } from './retryable-lazy'

async function html(element: ReturnType<typeof createElement>) {
  const { prelude } = await prerender(element, { onError: () => {} })
  return new Response(prelude).text()
}

describe('retryableLazy (beta audit P1-1)', () => {
  test('a failed import is tried again on the next render, unlike React.lazy', async () => {
    const Panel = ({ word }: { word: string }) => createElement('p', null, word)
    const load = vi
      .fn<() => Promise<{ default: typeof Panel }>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module: /assets/SectionFill-x.js'))
      .mockResolvedValue({ default: Panel })
    const Retryable = retryableLazy(load)

    await expect(html(createElement(Retryable, { word: 'fill' }))).rejects.toThrow(/dynamically imported module/)
    // React renders a failed component again by itself: that must not start a new import (it looped).
    await expect(html(createElement(Retryable, { word: 'fill' }))).rejects.toThrow(/dynamically imported module/)
    expect(load).toHaveBeenCalledTimes(1)

    requestLazyRetry()
    expect(await html(createElement(Retryable, { word: 'fill' }))).toContain('<p>fill</p>')
    expect(load).toHaveBeenCalledTimes(2)
  })

  test('a loaded panel is not imported again', async () => {
    const load = vi.fn(async () => ({ default: () => createElement('span', null, 'ok') }))
    const Retryable = retryableLazy(load)

    await html(createElement(Retryable))
    await html(createElement(Retryable))
    expect(load).toHaveBeenCalledTimes(1)
  })
})

describe('load errors', () => {
  test.each([
    'Failed to fetch dynamically imported module: https://x/assets/a.js',
    'error loading dynamically imported module: https://x/assets/a.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/a.css',
  ])('a chunk that did not arrive: %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true)
    expect(isLoadError(new TypeError(message))).toBe(true)
  })

  test('a model or texture that did not arrive, through useLoader', () => {
    const error = new Error('Could not load /models/hoodie.glb: Failed to fetch')
    expect(isLoadError(error)).toBe(true)
    expect(isChunkLoadError(error)).toBe(false)
    expect(failedAssetUrl(error)).toBe('/models/hoodie.glb')
    expect(failedAssetUrl(new Error('Could not load /models/tee-real-v7.glb: fetch for "/models/tee-real-v7.glb" responded with 404: Not Found'))).toBe(
      '/models/tee-real-v7.glb',
    )
  })

  test('a bare network failure', () => {
    expect(isLoadError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isLoadError(new TypeError('Load failed'))).toBe(true)
  })

  test('bugs and WebGL failures are not load errors', () => {
    expect(isLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false)
    expect(isLoadError(new Error('Error creating WebGL context.'))).toBe(false)
    expect(isLoadError(undefined)).toBe(false)
    expect(failedAssetUrl(new Error('Something else'))).toBeNull()
  })
})
