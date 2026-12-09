import { PNG_SIGNATURE, concatBytes, deflate, pngChunk, pngHeader } from '../image-fixtures.ts'
import { flattenPath } from '../sketch/path.ts'
import type { Sketch } from '../sketch/sketch.ts'
import { type Homography, type Pt, type Rgba, applyHomography, invertHomography, solveHomography } from './rectify.ts'
import { CORNERS, MARKER_BITS, MARKER_IDS, type Paper, type PaperSize, PAPERS, drawingFrame, markerRect } from './sheet.ts'

/**
 * Test pictures: the sketch sheet with an outline drawn on it, rendered
 * to a bitmap, then "photographed" through a known perspective, so the
 * tests know exactly where every line is. Not part of the app.
 */

const PAPER_TONE = 246
const INK_TONE = 38

/** The page as a picture at `pxPerMm`: markers, the frame and `outline` (closed, paper mm) in a `penMm` line. */
export function drawSheet({
  paper: size = 'a4',
  pxPerMm = 8,
  outline,
  penMm = 0.8,
  markers = true,
  gap,
}: {
  paper?: PaperSize
  pxPerMm?: number
  outline?: readonly Pt[]
  penMm?: number
  markers?: boolean
  /** Leaves out the outline's segment at this index (an unclosed line). */
  gap?: number
}): Rgba & { paper: Paper; pxPerMm: number } {
  const paper = PAPERS[size]
  const width = Math.round(paper.width * pxPerMm)
  const height = Math.round(paper.height * pxPerMm)
  const grey = new Uint8Array(width * height).fill(PAPER_TONE)
  const fillRect = (x: number, y: number, w: number, h: number, tone: number) => {
    for (let j = Math.round(y * pxPerMm); j < Math.round((y + h) * pxPerMm); j += 1) {
      for (let i = Math.round(x * pxPerMm); i < Math.round((x + w) * pxPerMm); i += 1) {
        grey[j * width + i] = tone
      }
    }
  }

  if (markers) {
    for (const corner of CORNERS) {
      const rect = markerRect({ paper, corner })
      const bits = MARKER_BITS[MARKER_IDS[size][corner]]!
      const cell = rect.width / 8
      fillRect(rect.x, rect.y, rect.width, rect.height, 0)

      for (let row = 0; row < 6; row += 1) {
        for (let column = 0; column < 6; column += 1) {
          if (bits[row * 6 + column] === '1') {
            fillRect(rect.x + (column + 1) * cell, rect.y + (row + 1) * cell, cell, cell, PAPER_TONE)
          }
        }
      }
    }

    const frame = drawingFrame({ paper })
    const line = 0.25
    fillRect(frame.x, frame.y, frame.width, line, 172)
    fillRect(frame.x, frame.y + frame.height - line, frame.width, line, 172)
    fillRect(frame.x, frame.y, line, frame.height, 172)
    fillRect(frame.x + frame.width - line, frame.y, line, frame.height, 172)
  }

  if (outline) {
    const half = penMm / 2

    outline.forEach((a, index) => {
      if (index === gap) {
        return
      }

      const b = outline[(index + 1) % outline.length]!
      const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - half) * pxPerMm) - 1)
      const x1 = Math.min(width - 1, Math.ceil((Math.max(a[0], b[0]) + half) * pxPerMm) + 1)
      const y0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - half) * pxPerMm) - 1)
      const y1 = Math.min(height - 1, Math.ceil((Math.max(a[1], b[1]) + half) * pxPerMm) + 1)
      const ux = b[0] - a[0]
      const uy = b[1] - a[1]
      const len2 = ux * ux + uy * uy

      for (let j = y0; j <= y1; j += 1) {
        for (let i = x0; i <= x1; i += 1) {
          const px = (i + 0.5) / pxPerMm
          const py = (j + 0.5) / pxPerMm
          const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * ux + (py - a[1]) * uy) / len2)) : 0
          const d = Math.hypot(px - a[0] - ux * t, py - a[1] - uy * t)

          if (d <= half) {
            grey[j * width + i] = INK_TONE
          }
        }
      }
    })
  }

  const data = new Uint8ClampedArray(width * height * 4)

  for (let i = 0; i < grey.length; i += 1) {
    data[i * 4] = grey[i]!
    data[i * 4 + 1] = grey[i]!
    data[i * 4 + 2] = Math.max(0, grey[i]! - 6)
    data[i * 4 + 3] = 255
  }

  return { width, height, data, paper, pxPerMm }
}

/**
 * The page photographed: each photo pixel looks up the page through
 * `paperToPhoto`'s inverse (bilinear), on a dark table, with light falling
 * off across the frame.
 */
export function photograph({ sheet, paperToPhoto, width, height, shade = 0.3 }: { sheet: ReturnType<typeof drawSheet>; paperToPhoto: Homography; width: number; height: number; shade?: number }): Rgba {
  const toPaper = invertHomography(paperToPhoto)
  const data = new Uint8ClampedArray(width * height * 4)

  for (let j = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const [mx, my] = applyHomography(toPaper, [i + 0.5, j + 0.5])
      const sx = mx * sheet.pxPerMm - 0.5
      const sy = my * sheet.pxPerMm - 0.5
      const light = 1 - shade * (i / width) * (0.5 + 0.5 * (j / height))
      const o = (j * width + i) * 4

      if (sx < 0 || sy < 0 || sx > sheet.width - 1 || sy > sheet.height - 1) {
        data[o] = 70 * light
        data[o + 1] = 58 * light
        data[o + 2] = 50 * light
        data[o + 3] = 255
        continue
      }

      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const x1 = Math.min(sheet.width - 1, x0 + 1)
      const y1 = Math.min(sheet.height - 1, y0 + 1)
      const fx = sx - x0
      const fy = sy - y0

      for (let k = 0; k < 3; k += 1) {
        const at = (x: number, y: number) => sheet.data[(y * sheet.width + x) * 4 + k]!
        const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx
        const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx
        data[o + k] = (top + (bottom - top) * fy) * light
      }

      data[o + 3] = 255
    }
  }

  return { width, height, data }
}

/** A perspective view of the page: its four corners where a phone held a little off square would see them. */
export function tiltedView({ paper: size = 'a4', corners }: { paper?: PaperSize; corners: [Pt, Pt, Pt, Pt] }): Homography {
  const paper = PAPERS[size]
  return solveHomography({
    from: [
      [0, 0],
      [paper.width, 0],
      [paper.width, paper.height],
      [0, paper.height],
    ],
    to: corners,
  })!
}

/**
 * A sketch's whole outline (figure mm) laid in the sheet's frame, top-
 * centred, as a designer draws a flat: as large as fits (or at `scale`).
 * Closed, paper mm.
 */
export function sketchOnPaper({ sketch, paper: size = 'a4', scale: fixed, top = 15 }: { sketch: Sketch; paper?: PaperSize; scale?: number; top?: number }): Pt[] {
  const half = sketch.points
  const whole = sketch.mirror ? [...half, ...half.slice(1, -1).reverse().map((point) => ({ ...point, x: -point.x }))] : half
  const flat = flattenPath({ points: whole, closed: true, steps: 16 }).points
  const frame = drawingFrame({ paper: PAPERS[size] })
  const highest = Math.max(...flat.map(([, y]) => y))
  const lowest = Math.min(...flat.map(([, y]) => y))
  const widest = Math.max(...flat.map(([x]) => Math.abs(x)))
  const scale = fixed ?? Math.min((frame.width * 0.85) / (2 * widest), (frame.height - 2 * top) / (highest - lowest))
  const centre = frame.x + frame.width / 2
  return flat.map(([x, y]): Pt => [centre + x * scale, frame.y + top + (highest - y) * scale])
}

/** Farthest any point of `a` is from the closed polyline `b`, and the other way round (Hausdorff), mm. */
export function outlineDistance(a: readonly Pt[], b: readonly Pt[]) {
  const toLine = (p: Pt, line: readonly Pt[]) => {
    let best = Infinity

    for (let i = 0; i < line.length; i += 1) {
      const s = line[i]!
      const e = line[(i + 1) % line.length]!
      const ux = e[0] - s[0]
      const uy = e[1] - s[1]
      const len2 = ux * ux + uy * uy
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - s[0]) * ux + (p[1] - s[1]) * uy) / len2)) : 0
      best = Math.min(best, Math.hypot(p[0] - s[0] - ux * t, p[1] - s[1] - uy * t))
    }

    return best
  }

  const densify = (line: readonly Pt[]) =>
    line.flatMap((p, i) => {
      const q = line[(i + 1) % line.length]!
      const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.5))
      return Array.from({ length: steps }, (_, k): Pt => [p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps])
    })

  return Math.max(Math.max(...densify(a).map((p) => toLine(p, b))), Math.max(...densify(b).map((p) => toLine(p, a))))
}

/** `image` as an 8-bit RGBA PNG file: a photo to hand the app in a browser test. */
export async function encodePng(image: Rgba) {
  const stride = 1 + image.width * 4
  const raw = new Uint8Array(stride * image.height)

  for (let y = 0; y < image.height; y += 1) {
    raw.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), y * stride + 1)
  }

  return concatBytes([PNG_SIGNATURE, pngHeader({ width: image.width, height: image.height }), pngChunk({ type: 'IDAT', data: await deflate({ bytes: raw }) }), pngChunk({ type: 'IEND' })])
}
