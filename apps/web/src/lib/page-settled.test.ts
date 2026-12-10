import { afterEach, describe, expect, test, vi } from 'vitest'

import { whenIdle, whenPageSettles } from './page-settled'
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
  test('waits for the first route, a quiet moment, then the stage, in that order', async () => {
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
    })

    await Promise.resolve()
    expect(order).toEqual([])
    routeDone()
    await settled
    expect(order).toEqual(['route', 'idle', 'stage', 'idle'])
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
