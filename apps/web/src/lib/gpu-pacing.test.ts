import { describe, expect, it } from 'vitest'

import { type FenceContext, GPU_PACING_MAX_WAIT_MS, createGpuPacer, isFenceContext } from './gpu-pacing'

/** A context whose fences signal when the test says the GPU has caught up. */
function fakeContext({ lost = false }: { lost?: boolean } = {}) {
  const fences: Array<{ signalled: boolean; deleted: boolean }> = []
  const context: FenceContext = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    UNSIGNALED: 0x9118,
    fenceSync: () => {
      const fence = { signalled: false, deleted: false }
      fences.push(fence)
      return fence
    },
    getSyncParameter: (sync) => (lost ? null : (sync as { signalled: boolean }).signalled ? 0x9119 : 0x9118),
    flush: () => undefined,
    deleteSync: (sync) => {
      ;(sync as { deleted: boolean }).deleted = true
    },
  }
  return { context, fences }
}

describe('createGpuPacer', () => {
  it('draws the first frame at once', () => {
    const { context } = fakeContext()
    expect(createGpuPacer({ context }).ready()).toBe(true)
  })

  it('holds the next frame until the GPU has finished the last one', () => {
    const { context, fences } = fakeContext()
    const pacer = createGpuPacer({ context, now: () => 0 })
    pacer.drew()

    expect(pacer.ready()).toBe(false)
    expect(pacer.ready()).toBe(false)

    fences[0]!.signalled = true
    expect(pacer.ready()).toBe(true)
    // The passed fence is let go, and none holds the frame after it.
    expect(fences[0]!.deleted).toBe(true)
    expect(pacer.ready()).toBe(true)
  })

  it('keeps one fence: each frame drawn replaces the last', () => {
    const { context, fences } = fakeContext()
    const pacer = createGpuPacer({ context, now: () => 0 })
    pacer.drew()
    pacer.drew()

    expect(fences).toHaveLength(2)
    expect(fences[0]!.deleted).toBe(true)
    expect(fences[1]!.deleted).toBe(false)
  })

  it('stops holding frames for a fence that never signals', () => {
    const { context } = fakeContext()
    let now = 0
    const pacer = createGpuPacer({ context, now: () => now })
    pacer.drew()

    now = GPU_PACING_MAX_WAIT_MS - 1
    expect(pacer.ready()).toBe(false)
    now = GPU_PACING_MAX_WAIT_MS
    expect(pacer.ready()).toBe(true)
  })

  it('never holds frames on a lost context', () => {
    const { context } = fakeContext({ lost: true })
    const pacer = createGpuPacer({ context, now: () => 0 })
    pacer.drew()
    expect(pacer.ready()).toBe(true)
  })

  it('draws on when fences cannot be made', () => {
    const { context } = fakeContext()
    const pacer = createGpuPacer({ context: { ...context, fenceSync: () => null }, now: () => 0 })
    pacer.drew()
    expect(pacer.ready()).toBe(true)
  })
})

describe('isFenceContext', () => {
  it('is a WebGL2 context, not a WebGL1 one', () => {
    expect(isFenceContext(fakeContext().context)).toBe(true)
    expect(isFenceContext({ getParameter: () => null })).toBe(false)
    expect(isFenceContext(null)).toBe(false)
  })
})
