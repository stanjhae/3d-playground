import { beforeEach, describe, expect, test } from 'vitest'

import { useSessionStore } from './auth/session-store'
import { createEmptyCanonicalDocument } from './canonical-document'
import type { GraphicLayer } from './design-document'
import { activeTemplate, useEditorStore } from './editor-store'
import { SHARP_DPI, panelPrintSize, printQuality, printResolution, printWarning } from './print-resolution'

const ASSET = 'asset_0123456789abcdef'
const store = () => useEditorStore.getState()

describe('panel print sizes', () => {
  test('a measured template gives the panel’s real width and height', () => {
    expect(panelPrintSize({ template: { id: 'hoodie', version: 1 }, panel: 'front' })).toEqual({
      widthCm: 54,
      heightCm: 63.1,
      measured: true,
    })
    expect(panelPrintSize({ template: { id: 'hoodie', version: 1 }, panel: 'back' })).toMatchObject({ widthCm: 54.3, heightCm: 65.1 })
  })

  test('a pattern frame counts as measured; an unknown panel is estimated from its shape', () => {
    expect(panelPrintSize({ template: null, panel: 'front', panelAspect: 0.8 })).toEqual({ widthCm: 50, heightCm: 62.5, measured: false })
    expect(panelPrintSize({ template: null, panel: 'left' })).toEqual({ widthCm: 30, heightCm: 30, measured: false })
    expect(panelPrintSize({ template: { id: 'vest', version: 1 }, panel: 'front' })).toMatchObject({ widthCm: 72.2, heightCm: 83.2, measured: true })
  })
})

test('quality bands follow common DTG guidance', () => {
  expect(printQuality({ dpi: 300 })).toBe('sharp')
  expect(printQuality({ dpi: SHARP_DPI })).toBe('sharp')
  expect(printQuality({ dpi: 149 })).toBe('soft')
  expect(printQuality({ dpi: 74 })).toBe('blurry')
})

describe('an uploaded image on the tee', () => {
  beforeEach(() => {
    useSessionStore.setState({ status: 'signed-in', account: { userId: 'user-a', email: null }, accessToken: 't', accountEpoch: 1 })
    store().reset()
    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: '0f6e8b8c-3c1d-4f7a-9a52-2f1c5b7e9d10', headSeq: 1, title: 'Tee' },
    })
    store().addUploadedImage({ assetId: ASSET, aspect: 1, src: 'blob:square' })
  })

  function placed() {
    return store().document.layers.find((layer): layer is GraphicLayer => layer.kind === 'graphic')!
  }

  test('measures against the template’s real panel, and a square prints square', () => {
    const layer = placed()
    const panelSize = panelPrintSize({ template: activeTemplate(), panel: layer.panel })
    const resolution = printResolution({ layer, pixels: { width: 1000, height: 1000 }, panelSize })

    expect(panelSize.measured).toBe(true)
    expect(resolution.printWidthCm).toBeCloseTo(resolution.printHeightCm, 0)
    // Pixels over inches, on the narrower axis.
    expect(resolution.dpi).toBe(Math.round(Math.min(1000 / (resolution.printWidthCm / 2.54), 1000 / (resolution.printHeightCm / 2.54))))
  })

  test('the same pixels print sharp small and blurry large', () => {
    const layer = placed()
    const panelSize = panelPrintSize({ template: activeTemplate(), panel: layer.panel })
    const small = printResolution({ layer: { ...layer, scale: layer.scale / 4 }, pixels: { width: 600, height: 600 }, panelSize })
    const large = printResolution({ layer: { ...layer, scale: layer.scale * 2 }, pixels: { width: 600, height: 600 }, panelSize })

    expect(small.dpi).toBeGreaterThan(large.dpi)
    expect(printWarning({ resolution: { ...small, quality: 'sharp' } })).toBeNull()
    expect(large.quality).not.toBe('sharp')
    expect(printWarning({ resolution: large })?.title).toMatch(/print blurry at this size/)
  })

  test('the warning says how large it prints sharp, keeping its shape', () => {
    const layer = placed()
    const panelSize = panelPrintSize({ template: activeTemplate(), panel: layer.panel })
    const resolution = printResolution({ layer: { ...layer, scale: layer.scale * 2 }, pixels: { width: 300, height: 300 }, panelSize })

    expect(resolution.sharpWidthCm).toBeCloseTo((300 / SHARP_DPI) * 2.54, 1)
    expect(printWarning({ resolution })?.detail).toContain(`${resolution.sharpWidthCm.toFixed(0)} × ${resolution.sharpHeightCm.toFixed(0)} cm`)
  })
})
