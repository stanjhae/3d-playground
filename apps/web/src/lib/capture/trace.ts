import type { Grey, Pt } from './rectify.ts'

/**
 * A garment's outline from a flat picture of a sketch (`rectify.ts`), no
 * AI and no OpenCV:
 * 1. ink is what's clearly darker than its neighbourhood (an adaptive
 *    threshold, so shadow across the page doesn't read as ink);
 * 2. small gaps in the line are closed, and everything the page's edge
 *    can't reach is the garment (its line and what it encloses);
 * 3. the largest such shape's edge is traced to sub-pixel accuracy with
 *    marching squares, then moved in by half the pen's width, so it runs
 *    down the middle of the drawn line;
 * 4. Douglas–Peucker drops what the curve fit doesn't need.
 * Millimetres out, from the picture's top-left, y down. Pure.
 */

export type TraceOptions = {
  pxPerMm: number
  /** The neighbourhood ink is judged against, mm across. */
  windowMm?: number
  /** How much darker than its neighbourhood ink is, as a share. */
  contrast?: number
  /** Douglas–Peucker tolerance, mm. */
  simplifyMm?: number
}

export type TraceResult =
  | {
      ok: true
      /** The outline, closed (last point not repeated), counter-clockwise as the page reads (y down). */
      outline: Pt[]
      /** The pen's width as measured, mm; 0 for a filled-in shape. */
      penMm: number
      /** Area enclosed, mm². */
      area: number
    }
  | { ok: false; code: 'no-outline' | 'open-outline'; message: string }

/** Below this the biggest shape is a mark, not a garment: 3 × 3 cm. */
const MIN_AREA_MM2 = 900
/** A line thicker than this is a filled-in shape: its edge is the outline. */
const MAX_PEN_MM = 6

/** Ink: 1 where a pixel is darker than its neighbourhood's mean by `contrast`. */
export function adaptiveThreshold({ image, radius, contrast }: { image: Grey; radius: number; contrast: number }): Uint8Array {
  const { width, height, data } = image
  const stride = width + 1
  const sums = new Float64Array(stride * (height + 1))

  for (let y = 0; y < height; y += 1) {
    let row = 0

    for (let x = 0; x < width; x += 1) {
      row += data[y * width + x]!
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + row
    }
  }

  const out = new Uint8Array(width * height)

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(height, y + radius + 1)

    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(width, x + radius + 1)
      const total = sums[y1 * stride + x1]! - sums[y0 * stride + x1]! - sums[y1 * stride + x0]! + sums[y0 * stride + x0]!
      const mean = total / ((x1 - x0) * (y1 - y0))
      const value = data[y * width + x]!
      out[y * width + x] = value < mean * (1 - contrast) && value < 225 ? 1 : 0
    }
  }

  return out
}

/** A square max (dilate) or min (erode) filter of a 0/1 mask, separable. */
function morph(mask: Uint8Array, width: number, height: number, radius: number, dilate: boolean): Uint8Array {
  const pass = (source: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(source.length)
    const [outer, inner] = horizontal ? [height, width] : [width, height]

    for (let a = 0; a < outer; a += 1) {
      // A running count of set pixels in the window.
      let count = 0
      const at = (b: number) => (horizontal ? a * width + b : b * width + a)

      for (let b = 0; b < Math.min(inner, radius); b += 1) {
        count += source[at(b)]!
      }

      for (let b = 0; b < inner; b += 1) {
        const add = b + radius
        const drop = b - radius - 1

        if (add < inner) {
          count += source[at(add)]!
        }

        if (drop >= 0) {
          count -= source[at(drop)]!
        }

        const span = Math.min(inner - 1, b + radius) - Math.max(0, b - radius) + 1
        out[at(b)] = dilate ? (count > 0 ? 1 : 0) : count === span ? 1 : 0
      }
    }

    return out
  }

  return pass(pass(mask, true), false)
}

/** Closing: dilate, then erode. Joins line ends up to 2 × radius apart. */
export function closeMask(mask: Uint8Array, width: number, height: number, radius: number) {
  return radius < 1 ? mask : morph(morph(mask, width, height, radius, true), width, height, radius, false)
}

/**
 * 1 for each pixel the page's edge can't reach without crossing ink (the
 * garment and its line), labelled by connected shape; and each shape's
 * pixel count.
 */
function enclosedShapes(ink: Uint8Array, width: number, height: number): { labels: Int32Array; sizes: number[]; outside: Uint8Array } {
  const outside = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)
  let head = 0
  let tail = 0
  const push = (index: number) => {
    if (!outside[index] && !ink[index]) {
      outside[index] = 1
      queue[tail++] = index
    }
  }

  for (let x = 0; x < width; x += 1) {
    push(x)
    push((height - 1) * width + x)
  }

  for (let y = 0; y < height; y += 1) {
    push(y * width)
    push(y * width + width - 1)
  }

  while (head < tail) {
    const index = queue[head++]!
    const x = index % width

    if (x > 0) push(index - 1)
    if (x < width - 1) push(index + 1)
    if (index >= width) push(index - width)
    if (index < width * (height - 1)) push(index + width)
  }

  const labels = new Int32Array(width * height).fill(-1)
  const sizes: number[] = []

  for (let start = 0; start < labels.length; start += 1) {
    if (outside[start] || labels[start]! >= 0) {
      continue
    }

    const label = sizes.length
    let size = 0
    head = tail = 0
    labels[start] = label
    queue[tail++] = start

    while (head < tail) {
      const index = queue[head++]!
      size += 1
      const x = index % width
      const visit = (next: number) => {
        if (!outside[next] && labels[next]! < 0) {
          labels[next] = label
          queue[tail++] = next
        }
      }

      if (x > 0) visit(index - 1)
      if (x < width - 1) visit(index + 1)
      if (index >= width) visit(index - width)
      if (index < width * (height - 1)) visit(index + width)
    }

    sizes.push(size)
  }

  return { labels, sizes, outside }
}

/**
 * Marching squares: the closed iso-lines of `field` (sampled at pixel
 * centres, padded with zeros so every line closes) at `level`, in pixel
 * units. Saddles are split by the cell's mean.
 */
export function isoLines({ field, width, height, level }: { field: Float32Array; width: number; height: number; level: number }): Pt[][] {
  // Padded grid: one zero row and column all round.
  const W = width + 2
  const H = height + 2
  const value = (i: number, j: number) => (i <= 0 || j <= 0 || i >= W - 1 || j >= H - 1 ? 0 : field[(j - 1) * width + (i - 1)]!)
  const points = new Map<number, Pt>()
  const links = new Map<number, number[]>()
  const hKey = (i: number, j: number) => (j * W + i) * 2
  const vKey = (i: number, j: number) => (j * W + i) * 2 + 1
  const cross = (key: number, a: number, b: number, pa: Pt, pb: Pt) => {
    if (!points.has(key)) {
      const t = (level - a) / (b - a)
      // Back to unpadded pixel coordinates.
      points.set(key, [pa[0] + (pb[0] - pa[0]) * t - 1, pa[1] + (pb[1] - pa[1]) * t - 1])
    }
  }
  const link = (a: number, b: number) => {
    links.set(a, [...(links.get(a) ?? []), b])
    links.set(b, [...(links.get(b) ?? []), a])
  }

  for (let j = 0; j < H - 1; j += 1) {
    for (let i = 0; i < W - 1; i += 1) {
      const c0 = value(i, j)
      const c1 = value(i + 1, j)
      const c2 = value(i + 1, j + 1)
      const c3 = value(i, j + 1)
      const code = (c0 > level ? 1 : 0) | (c1 > level ? 2 : 0) | (c2 > level ? 4 : 0) | (c3 > level ? 8 : 0)

      if (code === 0 || code === 15) {
        continue
      }

      const top = hKey(i, j)
      const right = vKey(i + 1, j)
      const bottom = hKey(i, j + 1)
      const left = vKey(i, j)
      const crossed: number[] = []

      if ((c0 > level) !== (c1 > level)) {
        cross(top, c0, c1, [i, j], [i + 1, j])
        crossed.push(top)
      }

      if ((c1 > level) !== (c2 > level)) {
        cross(right, c1, c2, [i + 1, j], [i + 1, j + 1])
        crossed.push(right)
      }

      if ((c3 > level) !== (c2 > level)) {
        cross(bottom, c3, c2, [i, j + 1], [i + 1, j + 1])
        crossed.push(bottom)
      }

      if ((c0 > level) !== (c3 > level)) {
        cross(left, c0, c3, [i, j], [i, j + 1])
        crossed.push(left)
      }

      if (crossed.length === 2) {
        link(crossed[0]!, crossed[1]!)
        continue
      }

      // A saddle: which pair of opposite corners the middle joins.
      const middleIn = (c0 + c1 + c2 + c3) / 4 > level
      const diagonal02 = code === 5

      if (diagonal02 === middleIn) {
        // c0 and c2 joined (or c1 and c3 apart): cut off c1 and c3.
        link(top, right)
        link(left, bottom)
      } else {
        link(top, left)
        link(right, bottom)
      }
    }
  }

  const seen = new Set<number>()
  const loops: Pt[][] = []

  for (const start of links.keys()) {
    if (seen.has(start)) {
      continue
    }

    const loop: Pt[] = []
    let previous = -1
    let current = start

    while (!seen.has(current)) {
      seen.add(current)
      loop.push(points.get(current)!)
      const next = links.get(current)!.find((candidate) => candidate !== previous && !seen.has(candidate))

      if (next === undefined) {
        break
      }

      previous = current
      current = next
    }

    if (loop.length >= 3) {
      loops.push(loop)
    }
  }

  return loops
}

/** Signed area, positive when counter-clockwise in a y-up frame (clockwise as a page reads). */
export function polygonArea(points: readonly Pt[]) {
  let area = 0

  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[(i + 1) % points.length]!
    area += x0 * y1 - x1 * y0
  }

  return area / 2
}

function distanceToSegment(p: Pt, a: Pt, b: Pt) {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const len2 = ux * ux + uy * uy
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / len2)) : 0
  return Math.hypot(p[0] - a[0] - ux * t, p[1] - a[1] - uy * t)
}

/** Douglas–Peucker on a closed polyline: split at the point farthest from the first, then each half. */
export function simplifyClosed(points: readonly Pt[], epsilon: number): Pt[] {
  if (points.length < 4) {
    return [...points]
  }

  let far = 0
  let farDistance = -1

  points.forEach((point, index) => {
    const distance = Math.hypot(point[0] - points[0]![0], point[1] - points[0]![1])

    if (distance > farDistance) {
      far = index
      farDistance = distance
    }
  })

  const run = (from: number, to: number): number[] => {
    // Indices strictly after `from` up to `to`, going round.
    const keep: number[] = []
    const stack: [number, number][] = [[from, to]]
    const n = points.length
    const span = (a: number, b: number) => (b - a + n) % n

    while (stack.length > 0) {
      const [a, b] = stack.pop()!
      let worst = -1
      let worstDistance = epsilon

      for (let k = 1; k < span(a, b); k += 1) {
        const index = (a + k) % n
        const distance = distanceToSegment(points[index]!, points[a]!, points[b]!)

        if (distance > worstDistance) {
          worst = index
          worstDistance = distance
        }
      }

      if (worst >= 0) {
        keep.push(worst)
        stack.push([a, worst], [worst, b])
      }
    }

    return keep
  }

  const kept = new Set([0, far, ...run(0, far), ...run(far, 0)])
  return [...kept].sort((a, b) => a - b).map((index) => points[index]!)
}

/** The ink's run along `direction` from `from`, in pixels, up to `limit`. */
function inkRun(ink: Uint8Array, width: number, height: number, from: Pt, direction: Pt, limit: number) {
  for (let step = 0; step <= limit; step += 0.25) {
    const x = Math.round(from[0] + direction[0] * step)
    const y = Math.round(from[1] + direction[1] * step)

    if (x < 0 || y < 0 || x >= width || y >= height || !ink[y * width + x]) {
      return step
    }
  }

  return limit
}

/**
 * The largest shape the page's edge can't reach once the line's gaps up
 * to 2 × `radius` px are closed: its pixels' labels, its label, its size,
 * and how much of it is inside the line rather than line.
 */
function largestShape(ink: Uint8Array, width: number, height: number, radius: number) {
  const closed = closeMask(ink, width, height, radius)
  const { labels, sizes, outside } = enclosedShapes(closed, width, height)
  let best = -1

  sizes.forEach((size, label) => {
    if (best < 0 || size > sizes[best]!) {
      best = label
    }
  })

  let inside = 0

  for (let i = 0; i < labels.length; i += 1) {
    if (labels[i] === best && !closed[i]) {
      inside += 1
    }
  }

  return { labels, best, size: best < 0 ? 0 : sizes[best]!, inside, outside, closed }
}

const FAR = 1e20

/** Squared Euclidean distance to the nearest set pixel, along one line (Felzenszwalb–Huttenlocher). */
function distanceLine(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity

  for (let q = 1; q < n; q += 1) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)

    while (s <= z[k]!) {
      k -= 1
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
    }

    k += 1
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }

  k = 0

  for (let q = 0; q < n; q += 1) {
    while (z[k + 1]! < q) {
      k += 1
    }

    out[q] = (q - v[k]!) ** 2 + f[v[k]!]!
  }
}

/** Each pixel's distance to the nearest pixel where `test` holds, px. */
export function distanceTo(width: number, height: number, test: (index: number) => boolean): Float32Array {
  const grid = new Float64Array(width * height)

  for (let i = 0; i < grid.length; i += 1) {
    grid[i] = test(i) ? 0 : FAR
  }

  const size = Math.max(width, height)
  const f = new Float64Array(size)
  const out = new Float64Array(size)
  const v = new Int32Array(size)
  const z = new Float64Array(size + 1)

  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) f[y] = grid[y * width + x]!
    distanceLine(f, height, out, v, z)
    for (let y = 0; y < height; y += 1) grid[y * width + x] = out[y]!
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) f[x] = grid[y * width + x]!
    distanceLine(f, width, out, v, z)
    for (let x = 0; x < width; x += 1) grid[y * width + x] = out[x]!
  }

  const result = new Float32Array(width * height)

  for (let i = 0; i < result.length; i += 1) {
    result[i] = Math.sqrt(grid[i]!)
  }

  return result
}

/**
 * The drawn line's middle: where a pixel is as far from the page outside
 * the garment as from the garment's inside. Unlike moving the line's
 * outer edge in by half the pen, this follows the line into a sharp notch
 * (an underarm), where the ink has filled the V.
 */
function centreLine(shape: ReturnType<typeof largestShape>, width: number, height: number): Pt[] {
  const { labels, best, outside, closed } = shape
  const toOutside = distanceTo(width, height, (i) => outside[i] === 1)
  const toInside = distanceTo(width, height, (i) => labels[i] === best && !closed[i])
  const field = new Float32Array(width * height)

  for (let i = 0; i < field.length; i += 1) {
    field[i] = toOutside[i]! - toInside[i]!
  }

  // Zero is the middle; the padding marching squares adds reads as outside.
  const shifted = field.map((value) => value + 1e6)
  const loops = isoLines({ field: shifted, width, height, level: 1e6 })
  let line = loops[0] ?? []

  for (const loop of loops) {
    if (Math.abs(polygonArea(loop)) > Math.abs(polygonArea(line))) {
      line = loop
    }
  }

  return polygonArea(line) > 0 ? [...line].reverse() : line
}

/** The shape's edge, counter-clockwise as the page reads, in pixels: marching squares on the shape softened by a pixel. */
function shapeEdge(labels: Int32Array, best: number, width: number, height: number): Pt[] {
  const field = new Float32Array(width * height)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx
          const yy = y + dy

          if (xx >= 0 && yy >= 0 && xx < width && yy < height && labels[yy * width + xx] === best) {
            sum += 1
          }
        }
      }

      field[y * width + x] = sum / 9
    }
  }

  const loops = isoLines({ field, width, height, level: 0.5 })
  let edge = loops[0] ?? []

  for (const loop of loops) {
    if (Math.abs(polygonArea(loop)) > Math.abs(polygonArea(edge))) {
      edge = loop
    }
  }

  // Counter-clockwise as the page reads: negative area in these (y-down) coordinates.
  return polygonArea(edge) > 0 ? [...edge].reverse() : edge
}

/** The pen's width, px: the ink's run inward from the edge at points round it (the median, so a seam or pocket drawn against the edge doesn't count). */
function penWidth(edge: readonly Pt[], ink: Uint8Array, width: number, height: number, limit: number) {
  const runs: number[] = []
  const stride = Math.max(1, Math.floor(edge.length / 240))

  for (let k = 0; k < edge.length; k += stride) {
    const a = edge[(k - 2 + edge.length) % edge.length]!
    const b = edge[(k + 2) % edge.length]!
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])

    if (length === 0) {
      continue
    }

    // Going counter-clockwise as the page reads, the inside is on the left: (dy, -dx) in these y-down coordinates.
    const inward: Pt = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length]
    const start = edge[k]!
    runs.push(inkRun(ink, width, height, [start[0] + inward[0] * 0.5, start[1] + inward[1] * 0.5], inward, limit) + 0.5)
  }

  runs.sort((a, b) => a - b)
  return runs.length > 0 ? runs[Math.floor(runs.length / 2)]! : 0
}

/** The least-squares line through `points`: a point on it and its direction. */
function fitLine(points: readonly Pt[]): { at: Pt; along: Pt } {
  const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length
  const cy = points.reduce((sum, p) => sum + p[1], 0) / points.length
  let xx = 0
  let xy = 0
  let yy = 0

  for (const [x, y] of points) {
    xx += (x - cx) ** 2
    xy += (x - cx) * (y - cy)
    yy += (y - cy) ** 2
  }

  const angle = Math.atan2(2 * xy, xx - yy) / 2
  return { at: [cx, cy], along: [Math.cos(angle), Math.sin(angle)] }
}

/**
 * Sharp notches given back their points. Where two lines meet at a sharp
 * inward angle (an underarm, a crotch), ink fills the V for about a pen's
 * width from its point, and the middle of the line stops short of where
 * they meet. Each side's line, a little way out from the notch, is
 * extended until they cross, and that becomes the notch's point.
 */
export function sharpenNotches(line: readonly Pt[], penPx: number): Pt[] {
  const n = line.length

  if (n < 12 || penPx <= 0) {
    return [...line]
  }

  const arcs = [0]

  for (let i = 1; i <= n; i += 1) {
    const a = line[i - 1]!
    const b = line[i % n]!
    arcs.push(arcs[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }

  const total = arcs[n]!
  const near = Math.max(2, penPx * 1.5)
  const far = Math.max(8, penPx * 6)

  /** The points between `from` and `to` along the line on one side of `index`. */
  const side = (index: number, direction: 1 | -1, from: number, to: number) => {
    const out: Pt[] = []

    for (let k = 1; k < n; k += 1) {
      const j = (index + direction * k + n) % n
      const gap = direction === 1 ? (arcs[j]! - arcs[index]! + total) % total : (arcs[index]! - arcs[j]! + total) % total

      if (gap > to) {
        break
      }

      if (gap >= from) {
        out.push(line[j]!)
      }
    }

    return out
  }

  // Concave turns: going counter-clockwise as the page reads (y down), a notch turns right, a positive cross product here.
  const turns = line.map((point, index) => {
    const before = side(index, -1, near, near + 1)[0]
    const after = side(index, 1, near, near + 1)[0]

    if (!before || !after) {
      return 0
    }

    const ax = point[0] - before[0]
    const ay = point[1] - before[1]
    const bx = after[0] - point[0]
    const by = after[1] - point[1]
    return Math.atan2(ax * by - ay * bx, ax * bx + ay * by)
  })

  const replace = new Map<number, { point: Pt; drop: Set<number> }>()

  turns.forEach((turn, index) => {
    // Sharper than 100° of turn, and the sharpest nearby.
    if (turn < (100 * Math.PI) / 180) {
      return
    }

    for (let k = 1; k < n; k += 1) {
      const gap = Math.min((arcs[(index + k) % n]! - arcs[index]! + total) % total, (arcs[index]! - arcs[(index - k + n) % n]! + total) % total)

      if (gap > near) {
        break
      }

      if (turns[(index + k) % n]! > turn || turns[(index - k + n) % n]! > turn) {
        return
      }
    }

    const a = side(index, -1, near, far)
    const b = side(index, 1, near, far)

    if (a.length < 3 || b.length < 3) {
      return
    }

    const la = fitLine(a)
    const lb = fitLine(b)
    const det = la.along[0] * lb.along[1] - la.along[1] * lb.along[0]

    if (Math.abs(det) < 1e-6) {
      return
    }

    const t = ((lb.at[0] - la.at[0]) * lb.along[1] - (lb.at[1] - la.at[1]) * lb.along[0]) / det
    const point: Pt = [la.at[0] + la.along[0] * t, la.at[1] + la.along[1] * t]
    const here = line[index]!

    // Only a short reach on into the notch: further is a misreading.
    if (Math.hypot(point[0] - here[0], point[1] - here[1]) > penPx * 4 + 2) {
      return
    }

    replace.set(index, { point, drop: new Set([...side(index, -1, 0.01, near), ...side(index, 1, 0.01, near)].map((p) => line.indexOf(p))) })
  })

  if (replace.size === 0) {
    return [...line]
  }

  const dropped = new Set([...replace.values()].flatMap((entry) => [...entry.drop]))
  return line.flatMap((point, index) => (replace.has(index) ? [replace.get(index)!.point] : dropped.has(index) ? [] : [point]))
}

export function traceOutline({ image, pxPerMm, windowMm = 12, contrast = 0.18, simplifyMm = 0.2 }: TraceOptions & { image: Grey }): TraceResult {
  const { width, height } = image
  const ink = adaptiveThreshold({ image, radius: Math.max(3, Math.round((windowMm / 2) * pxPerMm)), contrast })
  const px2 = pxPerMm * pxPerMm
  const limit = MAX_PEN_MM * pxPerMm
  let inkSeen = 0

  // Close the line's gaps as little as will do: closing also fills narrow notches (an underarm), so a well-closed drawing keeps them.
  for (const radius of [0, Math.round(0.5 * pxPerMm), Math.round(1 * pxPerMm), Math.round(2 * pxPerMm)]) {
    const shape = largestShape(ink, width, height, radius)
    inkSeen = Math.max(inkSeen, shape.size)

    if (shape.size / px2 < MIN_AREA_MM2) {
      continue
    }

    const edge = shapeEdge(shape.labels, shape.best, width, height)
    const penPx = penWidth(edge, ink, width, height, limit)
    const filled = penPx >= limit * 0.95

    // A line with almost nothing inside it never closed: try closing wider gaps.
    if (!filled && shape.inside < shape.size * 0.15) {
      continue
    }

    // A filled-in shape's edge is its outline; a drawn line's middle is. Pixel centres sit at (i + ½) / pxPerMm on the page.
    const line = filled ? edge : sharpenNotches(centreLine(shape, width, height), penPx)
    const outline = simplifyClosed(
      line.map(([x, y]): Pt => [(x + 0.5) / pxPerMm, (y + 0.5) / pxPerMm]),
      simplifyMm,
    )
    return { ok: true, outline, penMm: filled ? 0 : penPx / pxPerMm, area: Math.abs(polygonArea(outline)) }
  }

  // A good length of line, but nothing it encloses.
  return inkSeen / px2 >= 40
    ? {
        ok: false,
        code: 'open-outline',
        message: 'The outline has a gap, so we can’t tell inside from out. Close the line all the way round and take the photo again, or trace it by hand.',
      }
    : { ok: false, code: 'no-outline', message: 'We couldn’t find a drawing in the frame. Draw the outline in dark pen, as one closed line, and photograph it in good light.' }
}
