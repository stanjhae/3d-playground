import type { Point2 } from '../pattern/triangulate.ts'

/**
 * SVG path data as subpaths of straight and cubic segments, absolute
 * coordinates. Quadratics are raised to cubics and arcs split into
 * cubics, so everything after this deals in two kinds of edge.
 */
export type PathSegment = { to: Point2; c1?: Point2; c2?: Point2 }
export type Subpath = { start: Point2; segments: PathSegment[]; closed: boolean }

/** An affine transform [a b c d e f], as SVG's `matrix()`. */
export type Affine = [number, number, number, number, number, number]
export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]

export function apply(m: Affine, [x, y]: Point2): Point2 {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

export function multiply(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g

function numbers(text: string) {
  return (text.match(NUMBER) ?? []).map(Number)
}

/** The `transform` attribute as one matrix. */
export function parseTransform(text: string | undefined): Affine {
  let out = IDENTITY

  for (const match of (text ?? '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = numbers(match[2]!)
    let m: Affine = IDENTITY

    switch (match[1]) {
      case 'matrix':
        m = v.length >= 6 ? [v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!] : IDENTITY
        break
      case 'translate':
        m = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]
        break
      case 'scale':
        m = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]
        break
      case 'rotate': {
        const r = ((v[0] ?? 0) * Math.PI) / 180
        const rot: Affine = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]
        m = v.length >= 3 ? multiply(multiply([1, 0, 0, 1, v[1]!, v[2]!], rot), [1, 0, 0, 1, -v[1]!, -v[2]!]) : rot
        break
      }
      case 'skewX':
        m = [1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0]
        break
      case 'skewY':
        m = [1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]
        break
    }

    out = multiply(out, m)
  }

  return out
}

/** An elliptical arc as cubics (SVG implementation notes, F.6), each at most a quarter turn. */
function arcToCubics(from: Point2, rxIn: number, ryIn: number, angle: number, large: boolean, sweep: boolean, to: Point2): PathSegment[] {
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)

  if (rx === 0 || ry === 0 || (from[0] === to[0] && from[1] === to[1])) {
    return [{ to }]
  }

  const phi = (angle * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (from[0] - to[0]) / 2
  const dy = (from[1] - to[1]) / 2
  const x1 = cos * dx + sin * dy
  const y1 = -sin * dx + cos * dy
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)

  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }

  const sign = large === sweep ? -1 : 1
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const coefficient = sign * Math.sqrt(Math.max(0, numerator / (rx * rx * y1 * y1 + ry * ry * x1 * x1)))
  const cx1 = (coefficient * rx * y1) / ry
  const cy1 = (-coefficient * ry * x1) / rx
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2
  const angleOf = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const theta = angleOf(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let delta = angleOf((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)

  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI

  const parts = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)))
  const step = delta / parts
  const k = (4 / 3) * Math.tan(step / 4)
  const point = (t: number): Point2 => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos]
  const tangent = (t: number): Point2 => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos]
  const out: PathSegment[] = []

  for (let i = 0; i < parts; i += 1) {
    const t0 = theta + step * i
    const t1 = t0 + step
    const p0 = point(t0)
    const p1 = i === parts - 1 ? to : point(t1)
    const d0 = tangent(t0)
    const d1 = tangent(t1)
    out.push({ c1: [p0[0] + k * d0[0], p0[1] + k * d0[1]], c2: [p1[0] - k * d1[0], p1[1] - k * d1[1]], to: p1 })
  }

  return out
}

/** Path data (`d`) as subpaths. Unreadable data ends the path where it stops making sense. */
export function parsePath(d: string): Subpath[] {
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []
  const out: Subpath[] = []
  let current: Subpath | null = null
  let point: Point2 = [0, 0]
  let start: Point2 = [0, 0]
  let lastControl: Point2 | null = null
  let lastQuad: Point2 | null = null
  let command = ''
  let i = 0

  const isCommand = (token: string | undefined) => token !== undefined && /^[A-Za-z]$/.test(token)
  const take = (count: number) => {
    const values: number[] = []

    for (let k = 0; k < count; k += 1) {
      const token = tokens[i]

      if (token === undefined || isCommand(token)) {
        return null
      }

      values.push(Number(token))
      i += 1
    }

    return values
  }
  const segment = (seg: PathSegment) => {
    if (!current) {
      current = { start: point, segments: [], closed: false }
      out.push(current)
    }

    current.segments.push(seg)
    point = seg.to
  }

  while (i < tokens.length) {
    if (isCommand(tokens[i])) {
      command = tokens[i]!
      i += 1
    } else if (!command) {
      break
    }

    const relative = command === command.toLowerCase()
    const base: Point2 = relative ? point : [0, 0]
    const at = (x: number, y: number): Point2 => [base[0] + x, base[1] + y]
    const upper = command.toUpperCase()

    if (upper === 'Z') {
      if (current) {
        current.closed = true
        point = start
      }

      current = null
      lastControl = null
      lastQuad = null
      // Z takes no numbers: a number after it starts an implicit command, which SVG doesn't allow.
      if (!isCommand(tokens[i])) {
        command = ''
      }

      continue
    }

    if (upper === 'M') {
      const v = take(2)

      if (!v) break

      point = at(v[0]!, v[1]!)
      start = point
      current = { start: point, segments: [], closed: false }
      out.push(current)
      // Further pairs are line-tos.
      command = relative ? 'l' : 'L'
      lastControl = null
      lastQuad = null
      continue
    }

    if (upper === 'L' || upper === 'T') {
      const v = take(2)

      if (!v) break

      if (upper === 'T') {
        const control: Point2 = lastQuad ? [2 * point[0] - lastQuad[0], 2 * point[1] - lastQuad[1]] : point
        const to = at(v[0]!, v[1]!)
        segment({ c1: [point[0] + ((control[0] - point[0]) * 2) / 3, point[1] + ((control[1] - point[1]) * 2) / 3], c2: [to[0] + ((control[0] - to[0]) * 2) / 3, to[1] + ((control[1] - to[1]) * 2) / 3], to })
        lastQuad = control
      } else {
        segment({ to: at(v[0]!, v[1]!) })
        lastQuad = null
      }

      lastControl = null
      continue
    }

    if (upper === 'H' || upper === 'V') {
      const v = take(1)

      if (!v) break

      segment({ to: upper === 'H' ? [relative ? point[0] + v[0]! : v[0]!, point[1]] : [point[0], relative ? point[1] + v[0]! : v[0]!] })
      lastControl = null
      lastQuad = null
      continue
    }

    if (upper === 'C' || upper === 'S') {
      const v = take(upper === 'C' ? 6 : 4)

      if (!v) break

      const c1: Point2 = upper === 'C' ? at(v[0]!, v[1]!) : lastControl ? [2 * point[0] - lastControl[0], 2 * point[1] - lastControl[1]] : point
      const c2 = upper === 'C' ? at(v[2]!, v[3]!) : at(v[0]!, v[1]!)
      const to = upper === 'C' ? at(v[4]!, v[5]!) : at(v[2]!, v[3]!)
      segment({ c1, c2, to })
      lastControl = c2
      lastQuad = null
      continue
    }

    if (upper === 'Q') {
      const v = take(4)

      if (!v) break

      const control = at(v[0]!, v[1]!)
      const to = at(v[2]!, v[3]!)
      segment({ c1: [point[0] + ((control[0] - point[0]) * 2) / 3, point[1] + ((control[1] - point[1]) * 2) / 3], c2: [to[0] + ((control[0] - to[0]) * 2) / 3, to[1] + ((control[1] - to[1]) * 2) / 3], to })
      lastQuad = control
      lastControl = null
      continue
    }

    if (upper === 'A') {
      const v = take(7)

      if (!v) break

      for (const seg of arcToCubics(point, v[0]!, v[1]!, v[2]!, v[3] !== 0, v[4] !== 0, at(v[5]!, v[6]!))) {
        segment(seg)
      }

      lastControl = null
      lastQuad = null
      continue
    }

    break
  }

  return out.filter((sub) => sub.segments.length > 0)
}

/** A subpath under a transform. */
export function transformSubpath(sub: Subpath, m: Affine): Subpath {
  return {
    start: apply(m, sub.start),
    closed: sub.closed,
    segments: sub.segments.map((seg) => ({ to: apply(m, seg.to), ...(seg.c1 ? { c1: apply(m, seg.c1) } : {}), ...(seg.c2 ? { c2: apply(m, seg.c2) } : {}) })),
  }
}

/** The subpath as a polyline: curves in `steps` pieces each, the start not repeated at the end. */
export function flattenSubpath(sub: Subpath, steps = 16): Point2[] {
  const out: Point2[] = [sub.start]
  let from = sub.start

  for (const seg of sub.segments) {
    if (seg.c1 && seg.c2) {
      for (let k = 1; k <= steps; k += 1) {
        const t = k / steps
        const u = 1 - t
        out.push([
          u * u * u * from[0] + 3 * u * u * t * seg.c1[0] + 3 * u * t * t * seg.c2[0] + t * t * t * seg.to[0],
          u * u * u * from[1] + 3 * u * u * t * seg.c1[1] + 3 * u * t * t * seg.c2[1] + t * t * t * seg.to[1],
        ])
      }
    } else {
      out.push(seg.to)
    }

    from = seg.to
  }

  const last = out[out.length - 1]!

  if (out.length > 1 && Math.hypot(last[0] - sub.start[0], last[1] - sub.start[1]) < 1e-6) {
    out.pop()
  }

  return out
}

/** A closed subpath whose last segment ends where it started, or one closed with Z. */
export function isClosed(sub: Subpath, epsilon = 0.05) {
  const last = sub.segments[sub.segments.length - 1]!.to
  return sub.closed || Math.hypot(last[0] - sub.start[0], last[1] - sub.start[1]) <= epsilon
}
