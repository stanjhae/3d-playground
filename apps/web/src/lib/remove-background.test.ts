import { describe, expect, test } from 'vitest'

import { type Pixels, edgeColour, removeBackground } from './remove-background'

type Rgba = [number, number, number, number]

/** A `size` square of `paper` with `paint` called for each pixel. */
function picture({ size, paper, paint }: { size: number; paper: Rgba; paint?: (x: number, y: number) => Rgba | null }): Pixels {
  const data = new Uint8ClampedArray(size * size * 4)

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      data.set(paint?.(x, y) ?? paper, (y * size + x) * 4)
    }
  }

  return { data, width: size, height: size }
}

const alphaAt = (pixels: Pixels, x: number, y: number) => pixels.data[(y * pixels.width + x) * 4 + 3]

const WHITE: Rgba = [255, 255, 255, 255]
const RED: Rgba = [200, 20, 30, 255]

/** A red ring on white: white outside it and white in its hole. */
const ring = picture({
  size: 40,
  paper: WHITE,
  paint: (x, y) => {
    const d = Math.hypot(x - 20, y - 20)
    return d < 14 && d > 7 ? RED : null
  },
})

describe('remove background', () => {
  test('the edge colour is the one most of the border shares', () => {
    expect(edgeColour({ pixels: ring })).toMatchObject({ colour: { r: 255, g: 255, b: 255 }, share: 1 })
  })

  test('clears the background that touches the edges and keeps the artwork', () => {
    const result = removeBackground({ pixels: ring, tolerance: 0.1 })

    expect(alphaAt(result.pixels, 0, 0)).toBe(0)
    expect(alphaAt(result.pixels, 39, 20)).toBe(0)
    expect(alphaAt(result.pixels, 30, 20)).toBe(255)
    expect(result.removed).toBeGreaterThan(0.5)
  })

  test('the same colour enclosed by the artwork stays', () => {
    const result = removeBackground({ pixels: ring, tolerance: 0.1 })

    expect(alphaAt(result.pixels, 20, 20)).toBe(255)
  })

  test('a slightly noisy backdrop (a JPEG’s) still clears, and a higher tolerance takes more', () => {
    const noisy = picture({
      size: 30,
      paper: WHITE,
      paint: (x, y) => (x > 10 && x < 20 && y > 10 && y < 20 ? RED : [250 - ((x * 7 + y * 3) % 9), 252, 249 - (y % 5), 255]),
    })
    const tight = removeBackground({ pixels: noisy, tolerance: 0 })
    const loose = removeBackground({ pixels: noisy, tolerance: 0.1 })

    expect(loose.removed).toBeGreaterThan(tight.removed)
    expect(alphaAt(loose.pixels, 15, 15)).toBe(255)
    expect(alphaAt(loose.pixels, 2, 2)).toBe(0)
  })

  test('an image already see-through at the edges is left as it is', () => {
    const clear = picture({ size: 10, paper: [0, 0, 0, 0], paint: (x, y) => (x === 5 && y === 5 ? RED : null) })
    const result = removeBackground({ pixels: clear, tolerance: 0.2 })

    expect(result.removed).toBe(0)
    expect(result.colour).toBeNull()
    expect(result.pixels.data).toEqual(clear.data)
  })

  test('the original pixels are not changed', () => {
    const before = new Uint8ClampedArray(ring.data)
    removeBackground({ pixels: ring, tolerance: 0.3 })

    expect(ring.data).toEqual(before)
  })
})
