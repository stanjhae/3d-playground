import { FIGURE } from './figure.ts'
import { type Pt, type SketchPoint, allCrossings, flattenPath, signedArea } from './path.ts'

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

/**
 * What a refusal shows on the canvas (client feedback, 11 Dec, clips 9
 * and 10: say where, and how to fix it). All in sketch millimetres, on the
 * side of the figure the problem is on.
 */
export type RefusalMark = {
  /** The stretch of outline at fault, in drawing order, to highlight. */
  span?: Pt[]
  /** A short name beside it: the part, such as "Hem". */
  label?: string
  /** Every place the outline crosses itself, each with a "Remove the loop". */
  crossings?: Pt[]
  /** A dashed line to reach: the hem's least width, the waist to start at. */
  ghost?: [Pt, Pt]
}

export type SketchRefusal = {
  ok: false
  code: 'too-few-points' | 'crosses-itself' | 'crosses-centre' | 'one-sided' | 'too-small' | 'touches-centre'
  message: string
  /** Where the problem is, for a marker on the canvas. */
  at?: Pt
  mark?: RefusalMark
}

export type SketchHalves = {
  ok: true
  /** Each half top to bottom, its ends at x = 0; the left half mirrored onto +x. */
  right: SketchPoint[]
  left: SketchPoint[]
  /** The whole outline, counter-clockwise, flattened. */
  outline: Pt[]
}

const round = ([x, y]: Pt): Pt => [Math.round(x), Math.round(y)]

/** A refusal; its location and marks rounded to whole millimetres. */
export function refusal<C extends string>(code: C, message: string, at?: Pt, mark?: RefusalMark): { ok: false; code: C; message: string; at?: Pt; mark?: RefusalMark } {
  const out: { ok: false; code: C; message: string; at?: Pt; mark?: RefusalMark } = { ok: false, code, message }

  if (at) {
    out.at = round(at)
  }

  if (mark) {
    out.mark = {
      ...mark,
      ...(mark.span ? { span: mark.span.map(round) } : {}),
      ...(mark.crossings ? { crossings: mark.crossings.map(round) } : {}),
      ...(mark.ghost ? { ghost: [round(mark.ghost[0]), round(mark.ghost[1])] as [Pt, Pt] } : {}),
    }
  }

  return out
}

function refuse(code: SketchRefusal['code'], message: string, at?: Pt, mark?: RefusalMark): SketchRefusal {
  return refusal(code, message, at, mark)
}

const pt = (point: SketchPoint): Pt => [point.x, point.y]

/** A point and its neighbours along the outline, for a short highlight round it. */
function around(points: readonly SketchPoint[], index: number, closed: boolean): Pt[] {
  const n = points.length
  const before = closed ? points[(index - 1 + n) % n] : points[index - 1]
  const after = closed ? points[(index + 1) % n] : points[index + 1]
  return [...(before ? [pt(before)] : []), pt(points[index]!), ...(after ? [pt(after)] : [])]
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

  if (crossings.length > 2) {
    const where = crossings[2]!.point
    return refuse(
      'crosses-centre',
      `The outline crosses the centre line ${crossings.length} times (marked). It should cross only twice: once at the neckline or waist, once at the hem. Move the points at the extra crossings to one side.`,
      [where.x, where.y],
      { label: 'Centre line', crossings: crossings.map((entry) => [entry.point.x, entry.point.y] as Pt) },
    )
  }

  if (crossings.length < 2) {
    // The point nearest the centre line is where the outline should have crossed it.
    const nearest = points.reduce((best, point) => (Math.abs(point.x) < Math.abs(best.x) ? point : best))
    return refuse(
      'one-sided',
      'The outline stays on one side of the centre line. Draw it all the way round the body, across the centre line at the top and at the hem, or turn Mirror on to draw half.',
      [nearest.x, nearest.y],
      { label: 'Centre line', span: around(points, points.indexOf(nearest), true) },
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
    const stray = plus.find((point) => point.x < 0) ?? minus.find((point) => point.x > 0)
    return refuse(
      'one-sided',
      'One side of the outline wanders across the centre line. Draw each side on its own side of the figure, crossing the centre line only at the top and at the hem.',
      stray ? [stray.x, stray.y] : undefined,
      stray ? { label: 'Centre line', span: around(points, points.indexOf(stray), true) } : undefined,
    )
  }

  const orient = (half: SketchPoint[]) => {
    // Each half runs top to bottom.
    const ordered = Math.abs(half[0]!.y - top.y) + Math.abs(half[half.length - 1]!.y - bottom.y) <= Math.abs(half[0]!.y - bottom.y) + Math.abs(half[half.length - 1]!.y - top.y) ? half : [...half].reverse()
    return [{ ...top, x: 0 }, ...ordered.map((point) => ({ ...point, x: Math.abs(point.x) })), { ...bottom, x: 0 }]
  }

  return { right: orient(plus), left: orient(minus) }
}

/**
 * Every place the whole outline crosses itself. Mirrored, a loop in the
 * drawn half shows twice; only the drawn (right) half's are reported.
 */
function selfCrossings({ outline, mirror }: { outline: readonly Pt[]; mirror: boolean }): Pt[] {
  const all = allCrossings(outline).map((crossing) => crossing.at)
  const drawn = mirror ? all.filter((at) => at[0] >= 0) : all
  return drawn.length > 0 ? drawn : all
}

/**
 * "Remove the loop": the points between the two passes of the outline over
 * the crossing nearest `at` go, and the outline turns a corner there. Of the
 * two parts a crossing splits a closed outline into, the smaller is the loop.
 * Null when there is no loop to remove there.
 */
export function removeLoop({ sketch, at }: { sketch: Sketch; at: Pt }): Sketch | null {
  const closed = !sketch.mirror
  const { points: flat, anchors } = flattenPath({ points: sketch.points, closed })
  const crossings = allCrossings(flat, { closed })

  if (crossings.length === 0) {
    return null
  }

  const distance = (point: Pt) => Math.hypot(point[0] - at[0], point[1] - at[1])
  const nearest = crossings.reduce((best, crossing) => (distance(crossing.at) < distance(best.at) ? crossing : best))
  const inner: number[] = []
  const outer: number[] = []

  anchors.forEach((anchor, index) => (anchor > nearest.i && anchor <= nearest.j ? inner : outer).push(index))

  const drop = closed && outer.length < inner.length ? outer : inner

  if (drop.length === 0) {
    return null
  }

  const dropped = new Set(drop)
  const corner = clampPoint({ point: { x: nearest.at[0], y: nearest.at[1] }, mirror: sketch.mirror })
  const kept: SketchPoint[] = []

  sketch.points.forEach((point, index) => {
    if (index === drop[0] && drop === inner) {
      kept.push(corner)
    }

    if (!dropped.has(index)) {
      kept.push(point)
    }
  })

  if (drop === outer) {
    // The loop ran round past the start: what's left is the run inside the crossing, closed at the corner.
    kept.push(corner)
  }

  return { ...sketch, points: kept }
}

/**
 * The sketch as two halves and a whole outline, or why it can't be read:
 * too few points, an outline that crosses itself or the centre line, or one
 * too small to be a garment.
 */
export function sketchHalves({ sketch }: { sketch: Sketch }): SketchHalves | SketchRefusal {
  if (sketch.points.length < (sketch.mirror ? 3 : 5)) {
    const last = sketch.points[sketch.points.length - 1]
    return refuse(
      'too-few-points',
      sketch.mirror
        ? 'Keep going: draw the right half of the garment, from the middle of the neckline round to the middle of the hem.'
        : 'Keep going: draw the garment’s whole outline, all the way round.',
      last ? [last.x, last.y] : undefined,
    )
  }

  let right: SketchPoint[]
  let left: SketchPoint[]

  if (sketch.mirror) {
    right = normaliseHalf(sketch.points)
    left = right
    const inner = right.slice(1, -1)
    const across = inner.find((point) => point.x < 0)

    if (across) {
      return refuse(
        'crosses-centre',
        'With Mirror on, draw only the right half: this point is left of the centre line. Drag it to the right, or turn Mirror off to draw both sides.',
        [across.x, across.y],
        { label: 'Centre line', span: around(sketch.points, sketch.points.indexOf(across), false) },
      )
    }
  } else {
    const split = splitAtCentre(sketch.points)

    if ('ok' in split) {
      return split
    }

    ;({ right, left } = split)
  }

  // Each half is on +x here; the left half is drawn at −x unless mirrored.
  const touchingRight = right.slice(1, -1).findIndex((point) => point.x < 8)
  const touchingLeft = sketch.mirror ? -1 : left.slice(1, -1).findIndex((point) => point.x < 8)

  if (touchingRight >= 0 || touchingLeft >= 0) {
    const onLeft = touchingRight < 0
    const half = onLeft ? left : right
    const index = (onLeft ? touchingLeft : touchingRight) + 1
    const flip = (point: Pt): Pt => (onLeft ? [-point[0], point[1]] : point)
    const touching = half[index]!
    return refuse(
      'touches-centre',
      'The outline touches the centre line partway down (marked), which would cut the garment in two. Drag that point out to the side.',
      flip([touching.x, touching.y]),
      { label: 'Centre line', span: around(half, index, false).map(flip) },
    )
  }

  // Counter-clockwise: up the right half from the hem, then down the left.
  const whole: SketchPoint[] = [...[...right].reverse(), ...left.slice(1, -1).map((point) => ({ ...point, x: -point.x }))]
  const outline = flattenPath({ points: whole, closed: true }).points
  const crossings = selfCrossings({ outline, mirror: sketch.mirror })

  if (crossings.length > 0) {
    return refuse(
      'crosses-itself',
      crossings.length === 1
        ? 'The outline crosses over itself (marked), making a loop. Remove the loop, or drag the points so the lines don’t cross.'
        : `The outline crosses over itself in ${crossings.length} places (marked 1 to ${crossings.length}). Remove each loop, or drag the points so the lines don’t cross.`,
      crossings[0],
      { label: 'Loop', crossings },
    )
  }

  if (Math.abs(signedArea(outline)) < MIN_AREA_MM2) {
    const top = outline.reduce((best, point) => (point[1] > best[1] ? point : best))
    return refuse(
      'too-small',
      'That outline is too small to be a garment (marked). Draw it over the figure at the figure’s size: from the neckline (or waist) down to where the hem should fall.',
      top,
      { label: 'Too small', span: [...outline, outline[0]!] },
    )
  }

  return { ok: true, right, left, outline }
}
