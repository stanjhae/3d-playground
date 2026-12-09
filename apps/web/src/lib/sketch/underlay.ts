import { FIGURE } from './figure.ts'
import { type Pt, type SketchPoint } from './path.ts'
import { type Sketch, clampPoint, maxPoints } from './sketch.ts'

/**
 * A photo of a paper sketch under the figure, and its traced outline on
 * it (`lib/capture`). Two handles place it: the top of the drawing (its
 * neck point, or its waist) and its hem, both on the centre line. Moving
 * them moves, scales and turns the photo and the outline together, so the
 * person sets how long the garment is on the body.
 *
 * Drawing millimetres: the traced picture's own, x right and y up from its
 * top-left corner (so y ≤ 0 on the picture). Pure.
 */

/** z ↦ (a + ib)·z + (tx + i·ty): a turn, a scale and a move. */
export type Similarity = { a: number; b: number; tx: number; ty: number }

export function applySimilarity(s: Similarity, [x, y]: Pt): Pt {
  return [s.a * x - s.b * y + s.tx, s.b * x + s.a * y + s.ty]
}

/** The similarity taking `from[0]` to `to[0]` and `from[1]` to `to[1]`. */
export function similarityFrom(from: [Pt, Pt], to: [Pt, Pt]): Similarity {
  const [fx, fy] = [from[1][0] - from[0][0], from[1][1] - from[0][1]]
  const [gx, gy] = [to[1][0] - to[0][0], to[1][1] - to[0][1]]
  const d = fx * fx + fy * fy || 1
  // (g / f) as complex numbers.
  const a = (gx * fx + gy * fy) / d
  const b = (gy * fx - gx * fy) / d
  return { a, b, tx: to[0][0] - (a * from[0][0] - b * from[0][1]), ty: to[0][1] - (b * from[0][0] + a * from[0][1]) }
}

export function invertSimilarity(s: Similarity): Similarity {
  const d = s.a * s.a + s.b * s.b || 1
  const a = s.a / d
  const b = -s.b / d
  return { a, b, tx: -(a * s.tx - b * s.ty), ty: -(b * s.tx + a * s.ty) }
}

/** `second` after `first`. */
export function composeSimilarity(second: Similarity, first: Similarity): Similarity {
  const [tx, ty] = applySimilarity(second, [first.tx, first.ty])
  return { a: second.a * first.a - second.b * first.b, b: second.a * first.b + second.b * first.a, tx, ty }
}

/** The photo's place on the drawing surface's SVG (y down, figure height `FIGURE.height`), for an `<image>` drawn in its own millimetres, y down. */
export function svgTransform(s: Similarity) {
  const r = (value: number) => Math.round(value * 1000) / 1000
  return `matrix(${r(s.a)} ${r(-s.b)} ${r(s.b)} ${r(s.a)} ${r(s.tx)} ${r(FIGURE.height - s.ty)})`
}

export type Anchors = { top: Pt; bottom: Pt }

function bounds(points: readonly SketchPoint[]) {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) }
}

/**
 * Where the drawing's centre line meets its top and its hem: across the
 * middle of the top tenth of the outline (the neck and shoulders, or the
 * waistband), which a one-sided sleeve or hem doesn't pull off centre.
 */
export function outlineAnchors(points: readonly SketchPoint[]): Anchors {
  const box = bounds(points)
  const band = points.filter((point) => point.y >= box.top - (box.top - box.bottom) * 0.1)
  const top = bounds(band.length > 0 ? band : points)
  const centre = (top.left + top.right) / 2
  return { top: [centre, box.top], bottom: [centre, box.bottom] }
}

/** Where a closed outline crosses the vertical line x = `at`: each crossing's height. */
function crossingsAt(points: readonly SketchPoint[], at: number) {
  const out: number[] = []

  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]!

    if ((a.x - at) * (b.x - at) < 0 || (a.x === at && b.x !== at)) {
      const t = a.x === b.x ? 0 : (at - a.x) / (b.x - a.x)
      out.push(a.y + (b.y - a.y) * t)
    }
  })

  return out
}

/**
 * Whether the drawing is legs: its centre line leaves the outline well
 * above the hem (a crotch). Its top is then a waist.
 */
export function looksLikeLegs(points: readonly SketchPoint[]) {
  const box = bounds(points)
  const { top } = outlineAnchors(points)
  const crossings = crossingsAt(points, top[0])
  return crossings.length >= 2 && Math.min(...crossings) - box.bottom > (box.top - box.bottom) * 0.15
}

export type GarmentTop = 'neck' | 'waist'

/** Where the top handle starts: the figure's neck point, or its waist. */
export const TOP_AT: Record<GarmentTop, Pt> = { neck: [0, 1480], waist: [0, FIGURE.waistY] }

/** The top's width on the figure a drawing starts at: about a shoulder line, or a waistband. */
const TOP_WIDTH: Record<GarmentTop, number> = { neck: 380, waist: 340 }

/**
 * Where the two handles start: the top on the figure's neck point (or
 * waist), the hem below it as far as makes the drawing's top as wide as a
 * garment's there. The person moves the hem handle to set the length.
 */
export function defaultHandles({ points, start }: { points: readonly SketchPoint[]; start: GarmentTop }): Anchors {
  const box = bounds(points)
  const band = bounds(points.filter((point) => point.y >= box.top - (box.top - box.bottom) * 0.1))
  const width = Math.max(1, band.right - band.left)
  const height = Math.max(1, box.top - box.bottom)
  const top = TOP_AT[start]
  // No lower than the floor, no shorter than a crop top.
  const length = Math.min(top[1] - 60, Math.max(250, (TOP_WIDTH[start] / width) * height))
  return { top, bottom: [top[0], top[1] - length] }
}

/** The similarity putting the drawing's anchors on the handles. */
export function placement({ anchors, handles }: { anchors: Anchors; handles: Anchors }) {
  return similarityFrom([anchors.top, anchors.bottom], [handles.top, handles.bottom])
}

/** Points this close to the centre line, next to where the outline crosses it, are the crossing. */
const CENTRE_MERGE_MM = 12

/**
 * An unmirrored outline made ready to read: a corner exactly on the centre
 * line where it crosses at the top and at the hem, points hugging the
 * centre beside those crossings dropped (they'd read as touching it), and
 * at most the point budget, the least telling smooth points going first.
 */
export function centreOutline(points: readonly SketchPoint[]): SketchPoint[] {
  const max = maxPoints({ mirror: false })
  let out = points.map((point) => ({ ...point }))
  const n = out.length
  const crossings: { after: number; y: number }[] = []

  out.forEach((a, index) => {
    const b = out[(index + 1) % n]!

    if (a.x === 0) {
      crossings.push({ after: index - 0.5, y: a.y })
    } else if (b.x !== 0 && Math.sign(a.x) !== Math.sign(b.x)) {
      crossings.push({ after: index, y: a.y + ((b.y - a.y) * a.x) / (a.x - b.x) })
    }
  })

  if (crossings.length >= 2) {
    const top = crossings.reduce((best, entry) => (entry.y > best.y ? entry : best))
    const bottom = crossings.reduce((best, entry) => (entry.y < best.y ? entry : best))
    const centres = new Set<number>()
    // Rebuild with the two crossing points in place.
    const rebuilt: SketchPoint[] = []

    out.forEach((point, index) => {
      if (point.x === 0 && (top.after === index - 0.5 || bottom.after === index - 0.5)) {
        centres.add(rebuilt.length)
        rebuilt.push({ x: 0, y: Math.round(point.y) })
        return
      }

      rebuilt.push(point)

      for (const crossing of [top, bottom]) {
        if (crossing.after === index) {
          centres.add(rebuilt.length)
          rebuilt.push({ x: 0, y: Math.round(crossing.y) })
        }
      }
    })

    // Points next to a crossing that hug the centre line go.
    const drop = new Set<number>()

    for (const centre of centres) {
      for (const step of [1, -1]) {
        for (let k = 1; k < rebuilt.length; k += 1) {
          const index = (centre + step * k + rebuilt.length) % rebuilt.length

          if (centres.has(index) || Math.abs(rebuilt[index]!.x) >= CENTRE_MERGE_MM) {
            break
          }

          drop.add(index)
        }
      }
    }

    out = rebuilt.filter((_, index) => !drop.has(index))
  }

  while (out.length > max) {
    // The smooth point whose triangle with its neighbours is smallest.
    let worst = -1
    let worstArea = Infinity

    out.forEach((point, index) => {
      if (!point.smooth) {
        return
      }

      const a = out[(index - 1 + out.length) % out.length]!
      const b = out[(index + 1) % out.length]!
      const area = Math.abs((b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y))

      if (area < worstArea) {
        worst = index
        worstArea = area
      }
    })

    out.splice(worst < 0 ? out.length - 1 : worst, 1)
  }

  return out
}

/** A traced outline (drawing mm) placed on the figure by `transform`: an unmirrored sketch, whole millimetres. */
export function placeOutline({ points, transform }: { points: readonly SketchPoint[]; transform: Similarity }): Sketch {
  const placed = points.map((point) => {
    const [x, y] = applySimilarity(transform, [point.x, point.y])
    return clampPoint({ point: { x, y, smooth: point.smooth }, mirror: false })
  })
  return { v: 1, mirror: false, points: centreOutline(placed) }
}

/**
 * The sketch moved with the handles: by `delta` (new placement after the
 * old). A mirrored half only scales and moves up or down, so it stays a
 * right half on the centre line.
 */
export function moveSketch({ sketch, delta }: { sketch: Sketch; delta: Similarity }): Sketch {
  if (!sketch.mirror) {
    return placeOutline({ points: sketch.points, transform: delta })
  }

  const k = Math.hypot(delta.a, delta.b)
  const [, y0] = applySimilarity(delta, [0, 0])
  return {
    v: 1,
    mirror: true,
    points: sketch.points.map((point) => clampPoint({ point: { x: point.x * k, y: y0 + point.y * k, smooth: point.smooth }, mirror: true })),
  }
}
