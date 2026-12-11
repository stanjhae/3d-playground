import { afterEach, describe, expect, test, vi } from 'vitest'

import { isHardwareKey, noteKey, resetKeyboardSeen, touchFirstSnapshot } from './viewport'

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
