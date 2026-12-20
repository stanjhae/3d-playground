import { describe, expect, test } from 'vitest'

import { SURFACE_CHOICES } from '../../lib/fabric-detail'
import { BASE_FABRIC_IDS } from '../../lib/fabrics'
import { type ClothSwatchId, clothSwatchSrc, swatchGround } from './ClothSwatch'

const IDS: ClothSwatchId[] = [...BASE_FABRIC_IDS, ...SURFACE_CHOICES.flatMap((id) => (id === 'preset' ? [] : [`surface-${id}` as const]))]

// The built-in, as the app's own types don't include Node's.
const { existsSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as { existsSync: (path: URL) => boolean }

describe('the choosers’ swatches', () => {
  // A new fabric or surface needs its picture: `pnpm cloth-swatches`.
  test.each(IDS)('%s has its baked picture', (id) => {
    expect(existsSync(new URL(`../../../public${clothSwatchSrc({ id })}`, import.meta.url))).toBe(true)
  })
})

describe('the colour a swatch is drawn in', () => {
  test('a colour with room for shading is the garment’s own', () => {
    expect(swatchGround({ color: '#f3efe6' })).toBe('#f3efe6')
    expect(swatchGround({ color: '#e0141f' })).toBe('#e0141f')
  })

  test('near-black is lifted to charcoal, so its weave and folds show', () => {
    expect(swatchGround({ color: '#000000' })).toBe('#484848')
    expect(swatchGround({ color: '#16181d' })).toMatch(/^#4[0-9a-f]4[0-9a-f]4[0-9a-f]$/)
  })

  test('a dark colour keeps its hue', () => {
    const blue = swatchGround({ color: '#0a1a4a' })
    expect(parseInt(blue.slice(5), 16)).toBeGreaterThan(parseInt(blue.slice(1, 3), 16))
  })
})
