import { describe, expect, test } from 'vitest'

import { backfillCap, createBackfillQueue } from './thumbnail-backfill'

describe('backfilled 3D card stills (beta audit 6 Dec)', () => {
  test('a phone draws fewer, and Save-Data none', () => {
    expect(backfillCap({})).toBe(12)
    expect(backfillCap({ coarsePointer: true })).toBe(4)
    expect(backfillCap({ saveData: true })).toBe(0)
  })

  test('designs are drawn one at a time, in the order their cards asked', () => {
    const queue = createBackfillQueue({ cap: 12 })
    queue.request({ designId: 'a', seq: 2 })
    queue.request({ designId: 'b', seq: 5 })
    queue.request({ designId: 'a', seq: 2 })

    expect(queue.size()).toBe(2)
    expect(queue.take()).toEqual({ designId: 'a', seq: 2 })
    expect(queue.take()).toEqual({ designId: 'b', seq: 5 })
    expect(queue.take()).toBeNull()
  })

  test('a version is tried once a session: a failure is not drawn again and again', () => {
    const queue = createBackfillQueue({ cap: 12 })
    queue.request({ designId: 'a', seq: 2 })
    queue.take()
    queue.request({ designId: 'a', seq: 2 })
    expect(queue.size()).toBe(0)

    // A newer save of it is a new picture.
    queue.request({ designId: 'a', seq: 3 })
    expect(queue.take()).toEqual({ designId: 'a', seq: 3 })
  })

  test('a newer save replaces the version waiting', () => {
    const queue = createBackfillQueue({ cap: 12 })
    queue.request({ designId: 'a', seq: 2 })
    queue.request({ designId: 'a', seq: 3 })

    expect(queue.take()).toEqual({ designId: 'a', seq: 3 })
    expect(queue.take()).toBeNull()
  })

  test('the cap stops the session drawing more, however many cards ask', () => {
    const queue = createBackfillQueue({ cap: 2 })

    for (const designId of ['a', 'b', 'c']) {
      queue.request({ designId, seq: 1 })
    }

    expect(queue.take()).not.toBeNull()
    expect(queue.take()).not.toBeNull()
    expect(queue.size()).toBe(0)
    expect(queue.take()).toBeNull()
  })

  test('listeners hear each change, and stop when asked', () => {
    const queue = createBackfillQueue({ cap: 12 })
    let heard = 0
    const stop = queue.subscribe(() => {
      heard += 1
    })
    queue.request({ designId: 'a', seq: 1 })
    queue.take()
    stop()
    queue.request({ designId: 'b', seq: 1 })

    expect(heard).toBe(2)
  })
})
