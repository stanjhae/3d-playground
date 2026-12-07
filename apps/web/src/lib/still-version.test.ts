import { describe, expect, test } from 'vitest'

import { STILL_RENDERER_VERSION, isStillVersion, picturesOutdated, stillSupersedes } from './still-version'

describe('picturesOutdated', () => {
  test('pictures stored before versions were recorded are old', () => {
    expect(picturesOutdated({ stillVersions: [null, null, null], current: 2 })).toBe(true)
  })

  test('one older picture among current ones is enough to offer a refresh', () => {
    expect(picturesOutdated({ stillVersions: [2, 2, 1, 2], current: 2 })).toBe(true)
    expect(picturesOutdated({ stillVersions: [2, null], current: 2 })).toBe(true)
  })

  test('pictures from the current studio, or a newer one, are not', () => {
    expect(picturesOutdated({ stillVersions: [2, 2, 2], current: 2 })).toBe(false)
    expect(picturesOutdated({ stillVersions: [3], current: 2 })).toBe(false)
  })

  test('no pictures means nothing to refresh', () => {
    expect(picturesOutdated({ stillVersions: [] })).toBe(false)
  })

  test('defaults to the current studio version', () => {
    expect(picturesOutdated({ stillVersions: [STILL_RENDERER_VERSION] })).toBe(false)
    expect(picturesOutdated({ stillVersions: [STILL_RENDERER_VERSION - 1] })).toBe(true)
  })
})

describe('stillSupersedes', () => {
  test('a newer studio replaces an older or unrecorded picture', () => {
    expect(stillSupersedes({ stored: null, incoming: 2 })).toBe(true)
    expect(stillSupersedes({ stored: 1, incoming: 2 })).toBe(true)
  })

  test('the same or an older studio keeps the stored picture (write-once)', () => {
    expect(stillSupersedes({ stored: 2, incoming: 2 })).toBe(false)
    expect(stillSupersedes({ stored: 3, incoming: 2 })).toBe(false)
  })

  test('an upload that records no version never replaces anything', () => {
    expect(stillSupersedes({ stored: null, incoming: null })).toBe(false)
    expect(stillSupersedes({ stored: 1, incoming: null })).toBe(false)
  })
})

describe('isStillVersion', () => {
  test('accepts whole numbers the database allows', () => {
    expect(isStillVersion(1)).toBe(true)
    expect(isStillVersion(1000)).toBe(true)
  })

  test('refuses anything else', () => {
    for (const value of [0, -1, 1.5, 1001, '2', null, undefined]) {
      expect(isStillVersion(value)).toBe(false)
    }
  })
})
