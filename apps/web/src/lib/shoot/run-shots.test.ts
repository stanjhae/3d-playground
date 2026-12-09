import { describe, expect, test, vi } from 'vitest'

import { runShots } from './run-shots'
import { SHOOT_ANGLES, SHOT_SIZE } from './shoot-presets'

function harness({ abortAfterTakes = Infinity, missing = [] as string[] } = {}) {
  const controller = new AbortController()
  const made: string[] = []
  const revoked: string[] = []
  const taken: string[] = []
  const progress: number[] = []
  const run = runShots({
    angles: SHOOT_ANGLES,
    take: (angle) => {
      taken.push(angle.id)

      if (taken.length >= abortAfterTakes) {
        controller.abort()
      }

      return missing.includes(angle.id) ? null : { angle: angle.id }
    },
    encode: async () => new Blob(['png'], { type: 'image/png' }),
    nextFrame: async () => {},
    onProgress: ({ done }) => progress.push(done),
    signal: controller.signal,
    size: SHOT_SIZE,
    createUrl: () => {
      const url = `blob:${made.length}`
      made.push(url)
      return url
    },
    revokeUrl: (url) => revoked.push(url),
  })

  return { run, made, revoked, taken, progress }
}

describe('runShots', () => {
  test('takes every angle in order, one PNG and URL each, at the shot size', async () => {
    const { run, made, revoked, progress } = harness()
    const shots = await run
    expect(shots!.map((shot) => shot.id)).toEqual(SHOOT_ANGLES.map((angle) => angle.id))
    expect(shots!.every((shot) => shot.width === SHOT_SIZE.width && shot.height === SHOT_SIZE.height)).toBe(true)
    expect(made).toHaveLength(SHOOT_ANGLES.length)
    expect(revoked).toEqual([])
    expect(progress).toEqual(SHOOT_ANGLES.map((_, index) => index))
  })

  test('an angle that draws nothing is left out', async () => {
    const shots = await harness({ missing: ['side'] }).run
    expect(shots!.map((shot) => shot.id)).not.toContain('side')
    expect(shots).toHaveLength(SHOOT_ANGLES.length - 1)
  })

  test('closed mid-shoot: stops, revokes every URL it made, and returns nothing', async () => {
    const { run, made, revoked, taken } = harness({ abortAfterTakes: 2 })
    expect(await run).toBeNull()
    // The second shot was drawn as the panel closed; nothing after it.
    expect(taken).toEqual(SHOOT_ANGLES.slice(0, 2).map((angle) => angle.id))
    expect(made).toHaveLength(1)
    expect(revoked).toEqual(made)
  })

  test('already closed: takes nothing', async () => {
    const controller = new AbortController()
    controller.abort()
    const take = vi.fn(() => ({}))
    const shots = await runShots({
      angles: SHOOT_ANGLES,
      take,
      encode: async () => new Blob([]),
      nextFrame: async () => {},
      onProgress: () => {},
      signal: controller.signal,
      size: SHOT_SIZE,
    })
    expect(shots).toBeNull()
    expect(take).not.toHaveBeenCalled()
  })
})
