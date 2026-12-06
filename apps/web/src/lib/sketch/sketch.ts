import { FIGURE } from './figure.ts'
import { type Pt, type SketchPoint, firstCrossing, flattenPath, signedArea } from './path.ts'

/**
 * A garment sketch: its front outline on the figure (`figure.ts`), in
 * millimetres. Mirrored (the default), `points` are the right half only,
 * an open path from the middle of the neckline (or waistband) down and
 * round to the middle of the hem; the left half is its mirror image.
 * Unmirrored, `points` go all the way round, closed.
 */
export type Sketch = { v: 1; mirror: boolean; points: SketchPoint[] }

export const SKETCH_LIMITS = {
  /** Points in a mirrored half; an unmirrored outline may have twice as many. */
  halfPoints: 30,
  x: FIGURE.width / 2,
  y: FIGURE.height,
} as const

/** A sketch end this close to the centre line is on it. */
export const CENTRE_SNAP_MM = 40

export function emptySketch({ mirror = true }: { mirror?: boolean } = {}): Sketch {
  return { v: 1, mirror, points: [] }
}

/** Most points a sketch may have. */
export function maxPoints({ mirror }: { mirror: boolean }) {
  return mirror ? SKETCH_LIMITS.halfPoints : SKETCH_LIMITS.halfPoints * 2
}

/** A point held to the canvas (and, mirrored, to the right half), whole millimetres. */
export function clampPoint({ point, mirror }: { point: SketchPoint; mirror: boolean }): SketchPoint {
  const x = Math.round(Math.min(SKETCH_LIMITS.x, Math.max(mirror ? 0 : -SKETCH_LIMITS.x, point.x)))
  const y = Math.round(Math.min(SKETCH_LIMITS.y, Math.max(0, point.y)))
  return point.smooth ? { x, y, smooth: true } : { x, y }
}

/** A stored sketch, checked; null when it isn't one. */
export function readSketch(value: unknown): Sketch | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const { v, mirror, points } = value as Record<string, unknown>

  if (v !== 1 || typeof mirror !== 'boolean' || !Array.isArray(points) || points.length > maxPoints({ mirror })) {
    return null
  }

  const read: SketchPoint[] = []

  for (const point of points) {
    const { x, y, smooth } = (point ?? {}) as Record<string, unknown>

    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      return null
    }

    read.push(clampPoint({ point: { x, y, smooth: smooth === true }, mirror }))
  }

  return { v: 1, mirror, points: read }
}

/**
 * Mirroring on: the whole outline, the right half and its mirror image.
 * Mirroring off: the right half, as far as it can be read (the part right
 * of the centre line), so turning mirroring back on keeps the drawing.
 */
export function toggleMirror({ sketch }: { sketch: Sketch }): Sketch {
  if (sketch.mirror) {
    const half = normaliseHalf(sketch.points)
    const left = half
      .slice(1, -1)
      .reverse()
      .map((point) => ({ ...point, x: -point.x }))
    return { v: 1, mirror: false, points: [...half, ...left] }
  }

  const halves = sketchHalves({ sketch })
  return { v: 1, mirror: true, points: halves.ok ? halves.right : sketch.points.filter((point) => point.x >= 0).slice(0, SKETCH_LIMITS.halfPoints) }
}

/** A mirrored half, top to bottom, its ends on the centre line. */
function normaliseHalf(points: readonly SketchPoint[]): SketchPoint[] {
  if (points.length < 2) {
    return [...points]
  }

  const half = points[0]!.y < points[points.length - 1]!.y ? [...points].reverse() : [...points]
  const first = half[0]!
  const last = half[half.length - 1]!

  if (first.x <= CENTRE_SNAP_MM) {
    half[0] = { ...first, x: 0 }
  } else {
    half.unshift({ x: 0, y: first.y })
  }

  if (last.x <= CENTRE_SNAP_MM) {
    half[half.length - 1] = { ...last, x: 0 }
  } else {
    half.push({ x: 0, y: last.y })
  }

  return half
}

export type SketchRefusal = {
  ok: false
  code: 'too-few-points' | 'crosses-itself' | 'crosses-centre' | 'one-sided' | 'too-small' | 'touches-centre'
  message: string
  /** Where the problem is, for a marker on the canvas. */
  at?: Pt
}

export type SketchHalves = {
  ok: true
  /** Each half top to bottom, its ends at x = 0; the left half mirrored onto +x. */
  right: SketchPoint[]
  left: SketchPoint[]
  /** The whole outline, counter-clockwise, flattened. */
  outline: Pt[]
}

function refuse(code: SketchRefusal['code'], message: string, at?: Pt): SketchRefusal {
  return at ? { ok: false, code, message, at: [Math.round(at[0]), Math.round(at[1])] } : { ok: false, code, message }
}

/** Below this the outline is a scribble, not a garment: 20 × 20 cm. */
const MIN_AREA_MM2 = 40_000

/** Splits an unmirrored outline at the two places it crosses the centre line. */
function splitAtCentre(points: readonly SketchPoint[]): { right: SketchPoint[]; left: SketchPoint[] } | SketchRefusal {
  const n = points.length
  const crossings: { after: number; point: SketchPoint }[] = []

  for (let i = 0; i < n; i += 1) {
    const a = points[i]!
    const b = points[(i + 1) % n]!

    if (a.x === 0) {
      crossings.push({ after: i, point: { x: 0, y: a.y, smooth: a.smooth } })
    } else if (b.x !== 0 && Math.sign(a.x) !== Math.sign(b.x)) {
      const t = a.x / (a.x - b.x)
      crossings.push({ after: i, point: { x: 0, y: Math.round(a.y + (b.y - a.y) * t), smooth: Boolean(a.smooth || b.smooth) } })
    }
  }

  if (crossings.length !== 2) {
    const where = crossings[2]?.point
    return refuse(
      crossings.length < 2 ? 'one-sided' : 'crosses-centre',
      crossings.length < 2
        ? 'Draw across the figure’s centre line: the outline should go round the middle of the body.'
        : 'The outline crosses the centre line more than twice. It should cross once at the top and once at the hem.',
      where ? [where.x, where.y] : undefined,
    )
  }

  const [first, second] = crossings as [(typeof crossings)[0], (typeof crossings)[0]]
  // The points strictly between one crossing and the next, going round.
  const run = (from: (typeof crossings)[0], to: (typeof crossings)[0]) => {
    const out: SketchPoint[] = []

    for (let i = (from.after + 1) % n; i !== (to.after + 1) % n; i = (i + 1) % n) {
      const point = points[i]!

      if (point.x !== 0) {
        out.push(point)
      }
    }

    return out
  }
  const one = run(first, second)
  const two = run(second, first)
  const top = first.point.y >= second.point.y ? first.point : second.point
  const bottom = top === first.point ? second.point : first.point
  const plus = one.length > 0 && one[0]!.x > 0 ? one : two
  const minus = plus === one ? two : one

  if (plus.length === 0 || minus.length === 0 || plus.some((point) => point.x < 0) || minus.some((point) => point.x > 0)) {
    return refuse('one-sided', 'Draw both sides of the garment, crossing the centre line at the top and at the hem.')
  }

  const orient = (half: SketchPoint[]) => {
    // Each half runs top to bottom.
    const ordered = Math.abs(half[0]!.y - top.y) + Math.abs(half[half.length - 1]!.y - bottom.y) <= Math.abs(half[0]!.y - bottom.y) + Math.abs(half[half.length - 1]!.y - top.y) ? half : [...half].reverse()
    return [{ ...top, x: 0 }, ...ordered.map((point) => ({ ...point, x: Math.abs(point.x) })), { ...bottom, x: 0 }]
  }

  return { right: orient(plus), left: orient(minus) }
}

/**
 * The sketch as two halves and a whole outline, or why it can't be read:
 * too few points, an outline that crosses itself or the centre line, or one
 * too small to be a garment.
 */
export function sketchHalves({ sketch }: { sketch: Sketch }): SketchHalves | SketchRefusal {
  if (sketch.points.length < (sketch.mirror ? 3 : 5)) {
    return refuse('too-few-points', sketch.mirror ? 'Draw the right half of the garment, from the middle of the neckline to the middle of the hem.' : 'Draw the garment’s whole outline.')
  }

  let right: SketchPoint[]
  let left: SketchPoint[]

  if (sketch.mirror) {
    right = normaliseHalf(sketch.points)
    left = right
    const inner = right.slice(1, -1)
    const across = inner.find((point) => point.x < 0)

    if (across) {
      return refuse('crosses-centre', 'With mirroring on, draw only the right half: part of the outline crosses the centre line.', [across.x, across.y])
    }
  } else {
    const split = splitAtCentre(sketch.points)

    if ('ok' in split) {
      return split
    }

    ;({ right, left } = split)
  }

  const touching = [...right.slice(1, -1), ...left.slice(1, -1)].find((point) => point.x < 8)

  if (touching) {
    return refuse('touches-centre', 'The outline touches the centre line partway down, which would cut the garment in two. Move that point out.', [touching.x, touching.y])
  }

  // Counter-clockwise: up the right half from the hem, then down the left.
  const whole: SketchPoint[] = [...[...right].reverse(), ...left.slice(1, -1).map((point) => ({ ...point, x: -point.x }))]
  const outline = flattenPath({ points: whole, closed: true }).points
  const crossing = firstCrossing(outline)

  if (crossing) {
    return refuse('crosses-itself', 'The outline crosses over itself here. Redraw that part so the lines don’t cross.', crossing)
  }

  if (Math.abs(signedArea(outline)) < MIN_AREA_MM2) {
    return refuse('too-small', 'That outline is too small to be a garment. Draw it over the figure, at the figure’s size.')
  }

  return { ok: true, right, left, outline }
}
