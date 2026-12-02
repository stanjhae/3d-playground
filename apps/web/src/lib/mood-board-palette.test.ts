import { describe, expect, it } from 'vitest'

import { droppedUpload } from './graphic-drag'
import { paletteFromPixels } from './mood-board-palette'

/** RGBA pixels: `count` of each colour, in order. */
function pixels(parts: Array<{ rgb: [number, number, number]; count: number; alpha?: number }>) {
  return parts.flatMap(({ rgb, count, alpha = 255 }) => Array.from({ length: count }, () => [...rgb, alpha])).flat()
}

describe('paletteFromPixels', () => {
  it('finds the main colours, most common first', () => {
    const data = pixels([
      { rgb: [200, 20, 30], count: 500 },
      { rgb: [20, 40, 200], count: 300 },
      { rgb: [250, 250, 250], count: 120 },
      { rgb: [10, 10, 10], count: 60 },
      { rgb: [40, 180, 60], count: 20 },
    ])
    expect(paletteFromPixels({ data })).toEqual(['#c8141e', '#1428c8', '#fafafa', '#0a0a0a', '#28b43c'])
  })

  it('gives fewer colours for a plainer image, and none for a clear one', () => {
    expect(paletteFromPixels({ data: pixels([{ rgb: [255, 0, 255], count: 64 }]) })).toEqual(['#ff00ff'])
    expect(paletteFromPixels({ data: pixels([{ rgb: [255, 0, 255], count: 64, alpha: 0 }]) })).toEqual([])
  })

  it('is the same every time', () => {
    const data = pixels([
      { rgb: [120, 80, 40], count: 50 },
      { rgb: [125, 82, 44], count: 50 },
      { rgb: [30, 90, 160], count: 40 },
    ])
    expect(paletteFromPixels({ data })).toEqual(paletteFromPixels({ data }))
  })
})

describe('droppedUpload', () => {
  const transfer = (value: string) => ({ getData: () => value, types: ['application/x-flv-upload'] }) as unknown as DataTransfer
  const origin = globalThis.location?.origin ?? ''

  it('takes our own upload and object URL only', () => {
    const good = { assetId: 'asset_0123456789abcdef', aspect: 1.5, src: `blob:${origin}/x` }
    expect(droppedUpload({ dataTransfer: transfer(JSON.stringify(good)) })).toEqual(good)
    expect(droppedUpload({ dataTransfer: transfer(JSON.stringify({ ...good, src: 'https://evil.example/x.png' })) })).toBeNull()
    expect(droppedUpload({ dataTransfer: transfer(JSON.stringify({ ...good, assetId: '../x' })) })).toBeNull()
    expect(droppedUpload({ dataTransfer: transfer('not json') })).toBeNull()
    expect(droppedUpload({ dataTransfer: null })).toBeNull()
  })
})
