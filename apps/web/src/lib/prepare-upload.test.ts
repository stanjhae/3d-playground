import { describe, expect, it } from 'vitest'

import { MAX_LAYER_SRC_CHARS } from './look-thumbnail'
import { CLOUD_UPLOAD_LIMITS, GUEST_UPLOAD_LIMITS, fittedSize, isHeic } from './prepare-upload'

describe('prepare-upload', () => {
  it('fits the long side and keeps the shape', () => {
    expect(fittedSize({ width: 6000, height: 8000, maxDimension: 4096 })).toEqual({ width: 3072, height: 4096 })
    expect(fittedSize({ width: 800, height: 600, maxDimension: 4096 })).toEqual({ width: 800, height: 600 })
  })

  it('keeps a guest image inside the draft cap once written as a data URL', () => {
    const dataUrlChars = Math.ceil(GUEST_UPLOAD_LIMITS.maxBytes / 3) * 4 + 'data:image/jpeg;base64,'.length
    expect(dataUrlChars).toBeLessThanOrEqual(MAX_LAYER_SRC_CHARS)
  })

  it('matches the server limits for a cloud upload', () => {
    expect(CLOUD_UPLOAD_LIMITS).toMatchObject({ maxBytes: 10_485_760, maxDimension: 4096 })
  })

  it('knows a HEIC photo by type or name', () => {
    expect(isHeic({ file: { type: 'image/heic' } })).toBe(true)
    expect(isHeic({ file: { type: '', name: 'IMG_0001.HEIC' } })).toBe(true)
    expect(isHeic({ file: { type: 'image/jpeg', name: 'a.jpg' } })).toBe(false)
  })
})
