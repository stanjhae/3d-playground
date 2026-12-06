import { afterEach, describe, expect, test } from 'vitest'

import { loadedEditorStore, registerEditorStore, resetEditorStoreHandle, whenEditorStoreLoads } from './editor-store-handle'

type Store = Parameters<typeof registerEditorStore>[0]

/** A stand-in: the handle only passes the store along. */
const fakeStore = (name: string) => ({ name }) as unknown as Store

afterEach(() => {
  resetEditorStoreHandle()
})

describe('editor store handle', () => {
  test('is empty until the store registers', () => {
    expect(loadedEditorStore()).toBeNull()
    const store = fakeStore('a')
    registerEditorStore(store)
    expect(loadedEditorStore()).toBe(store)
  })

  test('runs waiting listeners once, in order, when the store loads', () => {
    const calls: string[] = []
    whenEditorStoreLoads(() => calls.push('analytics'))
    whenEditorStoreLoads(() => calls.push('snapshots'))
    expect(calls).toEqual([])

    registerEditorStore(fakeStore('a'))
    expect(calls).toEqual(['analytics', 'snapshots'])

    registerEditorStore(fakeStore('b'))
    expect(calls).toEqual(['analytics', 'snapshots'])
  })

  test('runs a listener at once when the store has loaded', () => {
    const store = fakeStore('a')
    registerEditorStore(store)
    let seen: Store | null = null
    whenEditorStoreLoads((loaded) => {
      seen = loaded
    })
    expect(seen).toBe(store)
  })
})
