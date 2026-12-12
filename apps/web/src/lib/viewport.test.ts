import { afterEach, describe, expect, test, vi } from 'vitest'

import { attributeStore, isHardwareKey, noteKey, resetKeyboardSeen, touchFirstSnapshot } from './viewport'

function stubScreen({ coarse }: { coarse: boolean }) {
  vi.stubGlobal('window', {
    matchMedia: (query: string) => ({ matches: query.includes('coarse') ? coarse : false, addEventListener() {}, removeEventListener() {} }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetKeyboardSeen()
})

describe('touchFirstSnapshot', () => {
  test('a phone (no hover, a finger) is touch-first', () => {
    stubScreen({ coarse: true })
    expect(touchFirstSnapshot()).toBe(true)
  })

  test('a laptop is not', () => {
    stubScreen({ coarse: false })
    expect(touchFirstSnapshot()).toBe(false)
  })

  test('a tablet stops being touch-first once a hardware key is pressed', () => {
    stubScreen({ coarse: true })
    noteKey({ key: 'Tab', ctrlKey: false, metaKey: false, altKey: false })
    expect(touchFirstSnapshot()).toBe(false)
  })

  test('typing on the on-screen keyboard keeps it touch-first', () => {
    stubScreen({ coarse: true })
    noteKey({ key: 'a', ctrlKey: false, metaKey: false, altKey: false })
    noteKey({ key: 'Unidentified', ctrlKey: false, metaKey: false, altKey: false })
    expect(touchFirstSnapshot()).toBe(true)
  })
})

describe('isHardwareKey', () => {
  test('a shortcut chord or a navigation key is a keyboard', () => {
    expect(isHardwareKey({ key: 'z', ctrlKey: true, metaKey: false, altKey: false })).toBe(true)
    expect(isHardwareKey({ key: 'k', ctrlKey: false, metaKey: true, altKey: false })).toBe(true)
    expect(isHardwareKey({ key: 'Escape', ctrlKey: false, metaKey: false, altKey: false })).toBe(true)
    expect(isHardwareKey({ key: 'ArrowLeft', ctrlKey: false, metaKey: false, altKey: false })).toBe(true)
  })

  test('letters and the virtual keyboard are not', () => {
    expect(isHardwareKey({ key: 'a', ctrlKey: false, metaKey: false, altKey: false })).toBe(false)
    expect(isHardwareKey({ key: 'Enter', ctrlKey: false, metaKey: false, altKey: false })).toBe(false)
    expect(isHardwareKey({ key: 'Unidentified', ctrlKey: false, metaKey: false, altKey: false })).toBe(false)
  })
})

describe('attributeStore (review of #556)', () => {
  test('tells its subscriber when the studio marks itself wide, and reads the mark', () => {
    const marks = new Set<string>()
    const root = { hasAttribute: (name: string) => marks.has(name) }
    let notify: (() => void) | null = null
    let watched: MutationObserverInit | null = null
    let disconnected = false
    class FakeObserver {
      constructor(callback: () => void) {
        notify = callback
      }
      observe(_target: never, options: MutationObserverInit) {
        watched = options
      }
      disconnect() {
        disconnected = true
      }
    }
    const store = attributeStore({ root, name: 'data-studio-wide', Observer: FakeObserver })
    let changes = 0
    const stop = store.subscribe(() => {
      changes += 1
    })
    expect(watched).toEqual({ attributes: true, attributeFilter: ['data-studio-wide'] })
    expect(store.snapshot()).toBe(false)

    // The studio's effect sets it after the stage has rendered: the stage hears of it.
    marks.add('data-studio-wide')
    notify!()
    expect(changes).toBe(1)
    expect(store.snapshot()).toBe(true)

    stop()
    expect(disconnected).toBe(true)
  })

  test('with no page, never marked', () => {
    expect(attributeStore({ root: null, name: 'data-studio-wide' }).snapshot()).toBe(false)
  })
})
