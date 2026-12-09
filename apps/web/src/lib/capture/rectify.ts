import type { Rect } from './sheet.ts'

/**
 * From a photo of a sheet to a flat, true-scale picture of it: the
 * homography from paper millimetres to photo pixels (from the markers, or
 * the four corners the person drags), then the picture resampled through
 * it at a known number of pixels per millimetre. Pure: images are plain
 * RGBA arrays, as `ImageData` holds them.
 */

export type Pt = [number, number]

/** An RGBA picture, row by row from the top-left. */
export type Rgba = { width: number; height: number; data: Uint8ClampedArray }

/** A grey picture: 0 black, 255 white. */
export type Grey = { width: number; height: number; data: Uint8Array }

/** Row-major 3 × 3. */
export type Homography = [number, number, number, number, number, number, number, number, number]

export function applyHomography(h: Homography, [x, y]: Pt): Pt {
  const w = h[6] * x + h[7] * y + h[8]
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]
}

function multiply(a: Homography, b: Homography): Homography {
  const out = new Array(9).fill(0) as Homography

  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      let sum = 0

      for (let k = 0; k < 3; k += 1) {
        sum += a[row * 3 + k]! * b[k * 3 + column]!
      }

      out[row * 3 + column] = sum
    }
  }

  return out
}

export function invertHomography(h: Homography): Homography {
  const [a, b, c, d, e, f, g, i, j] = h
  const A = e * j - f * i
  const B = -(d * j - f * g)
  const C = d * i - e * g
  const det = a * A + b * B + c * C
  return [A / det, -(b * j - c * i) / det, (b * f - c * e) / det, B / det, (a * j - c * g) / det, -(a * f - c * d) / det, C / det, -(a * i - b * g) / det, (a * e - b * d) / det]
}

/** Moves points to their centroid and scales them to an average distance of √2 (Hartley), for a well-conditioned solve. */
function normaliser(points: readonly Pt[]): Homography {
  const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length
  const cy = points.reduce((sum, p) => sum + p[1], 0) / points.length
  const spread = points.reduce((sum, p) => sum + Math.hypot(p[0] - cx, p[1] - cy), 0) / points.length || 1
  const s = Math.SQRT2 / spread
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1]
}

/** Solves a small square system in place (Gaussian elimination, partial pivoting); null when singular. */
function solve(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length

  for (let column = 0; column < n; column += 1) {
    let pivot = column

    for (let row = column + 1; row < n; row += 1) {
      if (Math.abs(matrix[row]![column]!) > Math.abs(matrix[pivot]![column]!)) {
        pivot = row
      }
    }

    if (Math.abs(matrix[pivot]![column]!) < 1e-12) {
      return null
    }

    ;[matrix[column], matrix[pivot]] = [matrix[pivot]!, matrix[column]!]
    ;[rhs[column], rhs[pivot]] = [rhs[pivot]!, rhs[column]!]

    for (let row = column + 1; row < n; row += 1) {
      const factor = matrix[row]![column]! / matrix[column]![column]!

      for (let k = column; k < n; k += 1) {
        matrix[row]![k]! -= factor * matrix[column]![k]!
      }

      rhs[row]! -= factor * rhs[column]!
    }
  }

  const out = new Array<number>(n).fill(0)

  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = rhs[row]!

    for (let k = row + 1; k < n; k += 1) {
      sum -= matrix[row]![k]! * out[k]!
    }

    out[row] = sum / matrix[row]![row]!
  }

  return out
}

/**
 * The homography taking each `from` point to its `to` point: exact for
 * four, least squares for more (the markers give sixteen). Null when the
 * points can't define one (fewer than four, or three in a line).
 */
export function solveHomography({ from, to }: { from: readonly Pt[]; to: readonly Pt[] }): Homography | null {
  if (from.length < 4 || from.length !== to.length) {
    return null
  }

  const nFrom = normaliser(from)
  const nTo = normaliser(to)
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0))
  const atb = new Array<number>(8).fill(0)

  from.forEach((point, index) => {
    const [x, y] = applyHomography(nFrom, point)
    const [u, v] = applyHomography(nTo, to[index]!)
    const rows: [number[], number][] = [
      [[x, y, 1, 0, 0, 0, -u * x, -u * y], u],
      [[0, 0, 0, x, y, 1, -v * x, -v * y], v],
    ]

    for (const [row, value] of rows) {
      for (let i = 0; i < 8; i += 1) {
        atb[i]! += row[i]! * value

        for (let j = 0; j < 8; j += 1) {
          ata[i]![j]! += row[i]! * row[j]!
        }
      }
    }
  })

  const h = solve(ata, atb)

  if (!h || h.some((value) => !Number.isFinite(value))) {
    return null
  }

  const normalised = [...h, 1] as Homography
  const out = multiply(invertHomography(nTo), multiply(normalised, nFrom))
  const scale = out[8]
  return Math.abs(scale) < 1e-12 ? null : (out.map((value) => value / scale) as Homography)
}

/** Root-mean-square distance, in `to` units, between each `from` point mapped and its `to` point. */
export function reprojectionError({ h, from, to }: { h: Homography; from: readonly Pt[]; to: readonly Pt[] }) {
  const total = from.reduce((sum, point, index) => {
    const [x, y] = applyHomography(h, point)
    return sum + (x - to[index]![0]) ** 2 + (y - to[index]![1]) ** 2
  }, 0)
  return Math.sqrt(total / Math.max(1, from.length))
}

/** Luminance (Rec. 601), 0–255. */
export function toGrey(image: Rgba): Grey {
  const out = new Uint8Array(image.width * image.height)

  for (let i = 0, j = 0; i < out.length; i += 1, j += 4) {
    out[i] = (image.data[j]! * 299 + image.data[j + 1]! * 587 + image.data[j + 2]! * 114 + 500) / 1000
  }

  return { width: image.width, height: image.height, data: out }
}

/**
 * `area` of the paper (millimetres) as a flat picture at `pxPerMm`, sampled
 * from `image` through `paperToImage` (bilinear). Pixel (i, j) is centred
 * on paper point (area.x + (i + ½) / pxPerMm, area.y + (j + ½) / pxPerMm).
 * Paper that falls outside the photo comes out white.
 */
export function rectify({ image, paperToImage, area, pxPerMm }: { image: Rgba; paperToImage: Homography; area: Rect; pxPerMm: number }): Rgba {
  const width = Math.max(1, Math.round(area.width * pxPerMm))
  const height = Math.max(1, Math.round(area.height * pxPerMm))
  const out = new Uint8ClampedArray(width * height * 4)
  const { data, width: w, height: hgt } = image
  const h = paperToImage

  for (let j = 0; j < height; j += 1) {
    const py = area.y + (j + 0.5) / pxPerMm

    for (let i = 0; i < width; i += 1) {
      const px = area.x + (i + 0.5) / pxPerMm
      const wz = h[6] * px + h[7] * py + h[8]
      // Pixel centres sit at +½ in the photo too.
      const sx = (h[0] * px + h[1] * py + h[2]) / wz - 0.5
      const sy = (h[3] * px + h[4] * py + h[5]) / wz - 0.5
      const o = (j * width + i) * 4

      if (!(sx >= 0 && sy >= 0 && sx <= w - 1 && sy <= hgt - 1)) {
        out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255
        continue
      }

      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const x1 = Math.min(w - 1, x0 + 1)
      const y1 = Math.min(hgt - 1, y0 + 1)
      const fx = sx - x0
      const fy = sy - y0
      const a = (y0 * w + x0) * 4
      const b = (y0 * w + x1) * 4
      const c = (y1 * w + x0) * 4
      const d = (y1 * w + x1) * 4

      for (let k = 0; k < 3; k += 1) {
        const top = data[a + k]! + (data[b + k]! - data[a + k]!) * fx
        const bottom = data[c + k]! + (data[d + k]! - data[c + k]!) * fx
        out[o + k] = top + (bottom - top) * fy
      }

      out[o + 3] = 255
    }
  }

  return { width, height, data: out }
}
