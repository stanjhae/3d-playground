import { afterEach, describe, expect, test, vi } from 'vitest'

import { picturesLoading, whenIdle, whenPageSettles, whenPicturesSettle } from './page-settled'
import { markGarmentShown, markStageMounted, stageLoading, useStageStatus, whenStageSettles } from './stage-status'

afterEach(() => {
  markStageMounted({ mounted: false })
  vi.useRealTimers()
})

describe('the studio stage status (beta audit P1-3)', () => {
  test('is loading from the stage mounting until its garment shows, and again while a new one loads', () => {
    expect(stageLoading(useStageStatus.getState())).toBe(false)
    markStageMounted({ mounted: true })
    expect(stageLoading(useStageStatus.getState())).toBe(true)
    markGarmentShown({ shown: true })
    expect(stageLoading(useStageStatus.getState())).toBe(false)
    markGarmentShown({ shown: false })
    expect(stageLoading(useStageStatus.getState())).toBe(true)
    markStageMounted({ mounted: false })
    expect(stageLoading(useStageStatus.getState())).toBe(false)
  })

  test('settles at once without a stage, when the garment shows, or at the time limit', async () => {
    await whenStageSettles({ timeoutMs: 10_000 })

    markStageMounted({ mounted: true })
    let settled = false
    const waiting = whenStageSettles({ timeoutMs: 10_000 }).then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    markGarmentShown({ shown: true })
    await waiting
    expect(settled).toBe(true)

    vi.useFakeTimers()
    markGarmentShown({ shown: false })
    const timedOut = whenStageSettles({ timeoutMs: 500 })
    vi.advanceTimersByTime(500)
    await timedOut
  })
})

describe('whenPageSettles', () => {
  test('waits for the first route, a quiet moment, the stage, then the first pictures, in that order', async () => {
    const order: string[] = []
    let routeDone: () => void = () => {}
    const firstRoute = new Promise<void>((resolve) => (routeDone = resolve))
    const settled = whenPageSettles({
      firstRoute: firstRoute.then(() => order.push('route')),
      idle: async () => {
        order.push('idle')
      },
      stage: async () => {
        order.push('stage')
      },
      pictures: async () => {
        order.push('pictures')
      },
    })

    await Promise.resolve()
    expect(order).toEqual([])
    routeDone()
    await settled
    expect(order).toEqual(['route', 'idle', 'stage', 'pictures', 'idle'])
  })

  test('idle uses requestIdleCallback with a time limit where there is one', async () => {
    const requestIdleCallback = vi.fn((callback: () => void) => {
      callback()
      return 1
    })
    await whenIdle({ timeoutMs: 1234, win: { requestIdleCallback } })
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 1234 })
  })
})

/** A stand-in document: whether something is busy, and its pictures. */
function fakeDocument({ busy = false, images = [] }: { busy?: boolean; images?: Array<{ loading?: string; complete: boolean }> }) {
  const elements = images.map((image) => ({ complete: image.complete, getAttribute: (name: string) => (name === 'loading' ? (image.loading ?? null) : null) }))

  return {
    elements,
    doc: {
      querySelector: (selector: string) => (selector === '[aria-busy="true"]' && busy ? ({} as Element) : null),
      querySelectorAll: () => elements as unknown as NodeListOf<Element>,
    } as unknown as Pick<Document, 'querySelector' | 'querySelectorAll'>,
  }
}

describe('whenPicturesSettle (LCP work, 13 Dec)', () => {
  test('a busy list or an unfinished picture that is not lazy is still loading; a lazy one is not', () => {
    expect(picturesLoading(fakeDocument({}))).toBe(false)
    expect(picturesLoading(fakeDocument({ busy: true }))).toBe(true)
    expect(picturesLoading(fakeDocument({ images: [{ complete: false }] }))).toBe(true)
    expect(picturesLoading(fakeDocument({ images: [{ loading: 'eager', complete: false }] }))).toBe(true)
    expect(picturesLoading(fakeDocument({ images: [{ loading: 'lazy', complete: false }] }))).toBe(false)
    expect(picturesLoading(fakeDocument({ images: [{ complete: true }, { loading: 'lazy', complete: false }] }))).toBe(false)
  })

  test('resolves when the pictures finish, or at the time limit', async () => {
    vi.useFakeTimers()
    const page = fakeDocument({ images: [{ loading: 'eager', complete: false }] })
    let settled = false
    const waiting = whenPicturesSettle({ doc: page.doc, pollMs: 100 }).then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(300)
    expect(settled).toBe(false)
    page.elements[0]!.complete = true
    await vi.advanceTimersByTimeAsync(100)
    await waiting
    expect(settled).toBe(true)

    const stuck = fakeDocument({ busy: true })
    let gaveUp = false
    const timedOut = whenPicturesSettle({ doc: stuck.doc, timeoutMs: 1000, pollMs: 100 }).then(() => (gaveUp = true))
    await vi.advanceTimersByTimeAsync(900)
    expect(gaveUp).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    await timedOut
    expect(gaveUp).toBe(true)
  })
})
