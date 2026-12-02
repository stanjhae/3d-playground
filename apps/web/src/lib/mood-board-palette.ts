/**
 * The colours of a mood board image (4 Dec): a small k-means over a
 * thumbnail's pixels, the five largest clusters, most common first. Runs
 * in an idle callback so a busy studio stays smooth; the image is drawn at
 * most 48 px on its long side first, so it is a couple of thousand pixels.
 */

export const PALETTE_SIZE = 5
const THUMB = 48
const ITERATIONS = 8

type Rgb = [number, number, number]

const hex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0')).join('')}`

const distance = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/**
 * RGBA pixels → up to `count` hex colours, most pixels first. Nearly clear
 * pixels are ignored. Deterministic: the first centre is the most common
 * coarse colour and each next one the pixel farthest from those chosen
 * (k-means++ without the dice), so the same image always gives the same
 * palette. Colours closer than a just-visible step are merged.
 */
export function paletteFromPixels({ data, count = PALETTE_SIZE }: { data: ArrayLike<number>; count?: number }): string[] {
  const pixels: Rgb[] = []

  for (let index = 0; index + 3 < data.length; index += 4) {
    if (data[index + 3]! >= 128) {
      pixels.push([data[index]!, data[index + 1]!, data[index + 2]!])
    }
  }

  if (pixels.length === 0) {
    return []
  }

  // Seed: the most common colour on a coarse 4-bit grid.
  const buckets = new Map<number, number>()

  for (const [r, g, b] of pixels) {
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    buckets.set(key, (buckets.get(key) ?? 0) + 1)
  }

  const [topKey] = [...buckets.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))
  const centres: Rgb[] = [[((topKey >> 8) << 4) + 8, (((topKey >> 4) & 15) << 4) + 8, ((topKey & 15) << 4) + 8]]

  while (centres.length < count) {
    let farthest: Rgb | null = null
    let far = 0

    for (const pixel of pixels) {
      const nearest = Math.min(...centres.map((centre) => distance(pixel, centre)))

      if (nearest > far) {
        far = nearest
        farthest = pixel
      }
    }

    // Fewer distinct colours than asked for.
    if (!farthest || far < 64) {
      break
    }

    centres.push([...farthest])
  }

  let sizes = new Array<number>(centres.length).fill(0)

  for (let round = 0; round < ITERATIONS; round += 1) {
    const sums = centres.map(() => [0, 0, 0])
    sizes = new Array<number>(centres.length).fill(0)

    for (const pixel of pixels) {
      let best = 0
      let bestDistance = Infinity

      centres.forEach((centre, index) => {
        const d = distance(pixel, centre)

        if (d < bestDistance) {
          bestDistance = d
          best = index
        }
      })

      sizes[best]! += 1
      sums[best]![0]! += pixel[0]
      sums[best]![1]! += pixel[1]
      sums[best]![2]! += pixel[2]
    }

    centres.forEach((centre, index) => {
      const size = sizes[index]!

      if (size > 0) {
        centres[index] = [sums[index]![0]! / size, sums[index]![1]! / size, sums[index]![2]! / size]
      } else {
        centres[index] = centre
      }
    })
  }

  const ranked = centres
    .map((centre, index) => ({ colour: hex(centre), size: sizes[index]! }))
    .filter((entry) => entry.size > 0)
    .sort((a, b) => b.size - a.size)
  const out: string[] = []

  for (const entry of ranked) {
    if (!out.includes(entry.colour)) {
      out.push(entry.colour)
    }
  }

  return out.slice(0, count)
}

function whenIdle() {
  return new Promise<void>((resolve) => {
    const idle = (globalThis as { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number })
      .requestIdleCallback

    if (idle) {
      idle(() => resolve(), { timeout: 1500 })
    } else {
      setTimeout(resolve, 50)
    }
  })
}

/** The palette of an image the page can read (a same-origin object URL). */
export async function extractPalette({ src, count = PALETTE_SIZE }: { src: string; count?: number }): Promise<string[]> {
  const image = new Image()
  image.decoding = 'async'
  image.src = src

  try {
    await image.decode()
  } catch {
    return []
  }

  await whenIdle()
  const long = Math.max(image.naturalWidth, image.naturalHeight, 1)
  const width = Math.max(1, Math.round((image.naturalWidth / long) * THUMB))
  const height = Math.max(1, Math.round((image.naturalHeight / long) * THUMB))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (!context) {
    return []
  }

  context.drawImage(image, 0, 0, width, height)

  try {
    return paletteFromPixels({ data: context.getImageData(0, 0, width, height).data, count })
  } catch {
    // A canvas the page can't read (never for our own object URLs).
    return []
  }
}
