/**
 * Light background removal for uploads (no ML model): the plain colour round
 * the edges of a logo or product shot is flood-filled away from the border,
 * so the same colour inside the artwork (the white of an eye, a letter's
 * counter) stays unless it touches the background. Pure, so it runs and is
 * tested without a canvas.
 */

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

export type Rgb = { r: number; g: number; b: number }

/** Alpha below this already counts as see-through. */
const CLEAR_ALPHA = 16
/** Longest distance between two RGB colours. */
const MAX_DISTANCE = Math.sqrt(3 * 255 * 255)

export const TOLERANCE_RANGE = { min: 0, max: 0.4, step: 0.01, initial: 0.12 } as const

function distance({ data, at, colour }: { data: Uint8ClampedArray; at: number; colour: Rgb }) {
  const dr = data[at]! - colour.r
  const dg = data[at + 1]! - colour.g
  const db = data[at + 2]! - colour.b
  return Math.sqrt(dr * dr + dg * dg + db * db) / MAX_DISTANCE
}

function borderIndexes({ width, height }: { width: number; height: number }) {
  const indexes: number[] = []

  for (let x = 0; x < width; x++) {
    indexes.push(x, (height - 1) * width + x)
  }

  for (let y = 1; y < height - 1; y++) {
    indexes.push(y * width, y * width + width - 1)
  }

  return indexes
}

/**
 * The colour most of the border shares, or null when the border is already
 * see-through. Border pixels are bucketed coarsely so JPEG noise in a plain
 * backdrop still counts as one colour; the bucket's average is returned.
 */
export function edgeColour({ pixels }: { pixels: Pixels }): { colour: Rgb; share: number } | null {
  const { data, width, height } = pixels
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
  let opaque = 0
  const border = borderIndexes({ width, height })

  for (const index of border) {
    const at = index * 4

    if (data[at + 3]! < CLEAR_ALPHA) {
      continue
    }

    opaque++
    const key = ((data[at]! >> 4) << 8) | ((data[at + 1]! >> 4) << 4) | (data[at + 2]! >> 4)
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 }
    bucket.count++
    bucket.r += data[at]!
    bucket.g += data[at + 1]!
    bucket.b += data[at + 2]!
    buckets.set(key, bucket)
  }

  if (opaque < border.length / 2) {
    return null
  }

  let best: { count: number; r: number; g: number; b: number } | null = null

  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) {
      best = bucket
    }
  }

  return best
    ? {
        colour: { r: best.r / best.count, g: best.g / best.count, b: best.b / best.count },
        share: best.count / border.length,
      }
    : null
}

export type BackgroundRemoval = {
  pixels: Pixels
  /** Share of the image made see-through, 0–1. */
  removed: number
  colour: Rgb | null
}

/**
 * Clears every pixel within `tolerance` (0–1 of the widest colour gap) of
 * the edge colour that connects to the border, and softens the pixels
 * just inside that edge so no hard fringe of the old colour is left.
 */
export function removeBackground({
  pixels,
  tolerance,
}: {
  pixels: Pixels
  tolerance: number
}): BackgroundRemoval {
  const { width, height } = pixels
  const data = new Uint8ClampedArray(pixels.data)
  const found = edgeColour({ pixels })

  if (!found) {
    return { pixels: { data, width, height }, removed: 0, colour: null }
  }

  const { colour } = found
  const total = width * height
  const background = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0
  // A colour gap of 0 would remove nothing on a JPEG; a little is always allowed.
  const limit = Math.max(0.01, tolerance)
  const passable = (index: number) => {
    const at = index * 4
    return data[at + 3]! < CLEAR_ALPHA || distance({ data, at, colour }) <= limit
  }

  for (const index of borderIndexes({ width, height })) {
    if (!background[index] && passable(index)) {
      background[index] = 1
      queue[tail++] = index
    }
  }

  const visit = (next: number) => {
    if (!background[next] && passable(next)) {
      background[next] = 1
      queue[tail++] = next
    }
  }

  while (head < tail) {
    const index = queue[head++]!
    const x = index % width

    if (x > 0) visit(index - 1)
    if (x < width - 1) visit(index + 1)
    if (index >= width) visit(index - width)
    if (index < total - width) visit(index + width)
  }

  let removed = 0

  for (let index = 0; index < total; index++) {
    if (background[index]) {
      data[index * 4 + 3] = 0
      removed++
      continue
    }

    // A pixel touching the cleared area that is still close to its colour is
    // an anti-aliased edge: fade it by how close it is.
    const x = index % width
    const touches =
      (x > 0 && background[index - 1]) ||
      (x < width - 1 && background[index + 1]) ||
      (index >= width && background[index - width]) ||
      (index < total - width && background[index + width])

    if (touches) {
      const gap = distance({ data, at: index * 4, colour })
      const fade = Math.min(1, Math.max(0, (gap - limit) / limit))
      data[index * 4 + 3] = Math.round(data[index * 4 + 3]! * fade)
    }
  }

  return { pixels: { data, width, height }, removed: removed / total, colour }
}
