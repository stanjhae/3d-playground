import { describe, expect, test } from 'vitest'

import { isTryOn } from './try-on'

const tee = { createStep: 'share', avatarId: 'atelier-tall', avatarHidden: false, garmentId: 'tee', document: {} }

describe('isTryOn', () => {
  test('on Preview & Publish, a chosen figure wears the tee or a real model', () => {
    expect(isTryOn(tee)).toBe(true)
    expect(isTryOn({ ...tee, garmentId: 'coat', document: { modelFrame: {} } })).toBe(true)
    expect(isTryOn({ ...tee, garmentId: 'coat' })).toBe(false)
    expect(isTryOn({ ...tee, createStep: 'design' })).toBe(false)
    expect(isTryOn({ ...tee, avatarId: null })).toBe(false)
    expect(isTryOn({ ...tee, avatarHidden: true })).toBe(false)
  })

  // Beta audit, 10 Dec (P0-2): its drape is one body's; on a figure it read as a torn shell.
  test('a Pattern design is shown on its own, whatever figure is picked', () => {
    expect(isTryOn({ ...tee, document: { pattern: {} } })).toBe(false)
    expect(isTryOn({ ...tee, garmentId: 'coat', document: { modelFrame: {}, pattern: {} } })).toBe(false)
  })
})
