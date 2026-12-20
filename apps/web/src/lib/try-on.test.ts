import { afterEach, describe, expect, test, vi } from 'vitest'

import { isTryOn, isTryOnAvailable } from './try-on'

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

describe('isTryOnAvailable', () => {
  test('the tee and a real model can be worn, picked or not', () => {
    expect(isTryOnAvailable({ garmentId: 'tee', document: {} })).toBe(true)
    expect(isTryOnAvailable({ garmentId: 'crop', document: { modelFrame: {} } })).toBe(true)
  })

  test('a garment with no real model, or any Pattern design, cannot', () => {
    expect(isTryOnAvailable({ garmentId: 'gown', document: {} })).toBe(false)
    expect(isTryOnAvailable({ garmentId: 'tee', document: { pattern: {} } })).toBe(false)
    expect(isTryOnAvailable({ garmentId: 'crop', document: { modelFrame: {}, pattern: {} } })).toBe(false)
  })

  test('isTryOn is never on where it is not available', () => {
    const documents = [{}, { modelFrame: {} }, { pattern: {} }, { modelFrame: {}, pattern: {} }]

    for (const garmentId of ['tee', 'coat']) {
      for (const document of documents) {
        if (!isTryOnAvailable({ garmentId, document })) {
          expect(isTryOn({ ...tee, garmentId, document })).toBe(false)
        }
      }
    }
  })
})

describe('with VITE_FLP_FIGURE_DRAPE', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  test('a figure wears a Pattern design, whatever garment it was cut from', async () => {
    vi.stubEnv('VITE_FLP_FIGURE_DRAPE', 'true')
    vi.resetModules()
    const flagged = await import('./try-on')
    expect(flagged.isTryOnAvailable({ garmentId: 'gown', document: { pattern: {} } })).toBe(true)
    expect(flagged.isTryOn({ ...tee, document: { pattern: {} } })).toBe(true)
    expect(flagged.isTryOn({ ...tee, avatarHidden: true, document: { pattern: {} } })).toBe(false)
  })
})
