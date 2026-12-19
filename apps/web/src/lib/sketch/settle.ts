import { type Pt, type SketchPoint, allCrossings, flattenPath } from './path.ts'
import { CENTRE_SNAP_MM, type Sketch, removeLoop } from './sketch.ts'
import type { InterpretRefusal } from './interpret.ts'

/**
 * Calmer feedback (client, 18 Dec: "red flashes while I'm still moving
 * it"): the outline is read when a finger lifts, not on every move, and
 * what can be put right safely is put right then, said once in plain
 * words, instead of being refused:
 * - an end of a mirrored half that stops just short of the centre line
 *   goes onto it (the reading already treats it as on it; now it shows);
 * - drawn whole, the top and bottom points just off the centre go onto it;
 * - a small loop where the line crosses itself (a wobble at a corner, a
 *   curl at the end of a stroke) is taken out, as "Remove the loop" would.
 * A big loop stays for the person to decide: taking it out could remove a
 * sleeve.
 */
export type Settled = { sketch: Sketch; fixed: string[] }

/** A loop of at most this share of the outline's points is a wobble, removed by itself. */
const SMALL_LOOP_SHARE = 0.25
/** …and at most this many points. */
const SMALL_LOOP_POINTS = 4
/** …and encloses at most this much, mm² (about 7 × 7 cm): a curl, not a sleeve. */
const SMALL_LOOP_AREA = 5_000
/** …and every point it takes out is this close to the crossing, mm: a curl there, not a cuff further off. */
const SMALL_LOOP_REACH = 100

function area(points: readonly Pt[]) {
  let sum = 0

  for (let i = 0; i < points.length; i += 1) {
    const [x1, y1] = points[i]!
    const [x2, y2] = points[(i + 1) % points.length]!
    sum += x1 * y2 - x2 * y1
  }

  return Math.abs(sum) / 2
}

export function settleSketch({ sketch }: { sketch: Sketch }): Settled {
  const fixed: string[] = []
  let next = snapToCentre(sketch)

  if (next !== sketch) {
    fixed.push('We put the end of the line on the centre line.')
  }

  let removed = 0

  // One loop at a time, each a small one, until none is left or the next is too big to guess at.
  for (let pass = 0; pass < 4; pass += 1) {
    const loop = smallLoop(next)

    if (!loop) {
      break
    }

    next = loop
    removed += 1
  }

  if (removed > 0) {
    fixed.push(removed === 1 ? 'We took out a small loop where the line crossed itself.' : `We took out ${removed} small loops where the line crossed itself.`)
  }

  return { sketch: next, fixed }
}

function snapToCentre(sketch: Sketch): Sketch {
  const points = sketch.points

  if (points.length < 2) {
    return sketch
  }

  const near = (point: SketchPoint) => point.x !== 0 && Math.abs(point.x) <= CENTRE_SNAP_MM
  let changed = false
  const out = points.map((point) => ({ ...point }))

  if (sketch.mirror) {
    for (const index of [0, points.length - 1]) {
      if (near(points[index]!)) {
        out[index]!.x = 0
        changed = true
      }
    }
  } else {
    // Drawn whole: the outline's top (the neckline's middle) and its bottom (the hem's).
    const top = points.reduce((best, point, index) => (point.y > points[best]!.y ? index : best), 0)
    const bottom = points.reduce((best, point, index) => (point.y < points[best]!.y ? index : best), 0)

    for (const index of new Set([top, bottom])) {
      if (near(points[index]!) && Math.abs(points[index]!.x) <= CENTRE_SNAP_MM / 2) {
        out[index]!.x = 0
        changed = true
      }
    }
  }

  return changed ? { ...sketch, points: out } : sketch
}

/** The sketch with one small loop taken out, or null when there is none small enough. */
function smallLoop(sketch: Sketch): Sketch | null {
  const closed = !sketch.mirror
  const { points: flat } = flattenPath({ points: sketch.points, closed })
  const crossings = allCrossings(flat, { closed })

  for (const crossing of crossings) {
    // The two parts the crossing splits the line into; the loop is the smaller (drawn as a half, only the part between the passes).
    const inner = [...flat.slice(crossing.i + 1, crossing.j + 1), crossing.at]
    const outer = [...flat.slice(crossing.j + 1), ...flat.slice(0, crossing.i + 1), crossing.at]
    const loopArea = closed ? Math.min(area(inner), area(outer)) : area(inner)

    if (loopArea > SMALL_LOOP_AREA) {
      continue
    }

    const without = removeLoop({ sketch, at: crossing.at })

    if (!without) {
      continue
    }

    const dropped = sketch.points.length - without.points.length + 1
    const kept = new Set(without.points.map((point) => `${point.x},${point.y}`))
    const reach = Math.max(0, ...sketch.points.filter((point) => !kept.has(`${point.x},${point.y}`)).map((point) => Math.hypot(point.x - crossing.at[0], point.y - crossing.at[1])))

    if (reach <= SMALL_LOOP_REACH && dropped <= SMALL_LOOP_POINTS && dropped <= Math.max(2, Math.ceil(sketch.points.length * SMALL_LOOP_SHARE)) && without.points.length >= 3) {
      return without
    }
  }

  return null
}

/**
 * How a reading that isn't a garment yet is shown. Guidance (the outline
 * isn't finished, doesn't start at the shoulders or the waist, wanders
 * over the centre line) is neutral text and a grey mark: it's a next step,
 * not a mistake. A refusal, in red, is kept for an outline that can't be
 * sewn as it is: it crosses itself, a hem the body can't go through, a
 * corner too sharp to sew, a sleeve too big for its armhole.
 */
export type ReadingTone = 'guide' | 'refuse'

const HARD: ReadonlySet<InterpretRefusal['code']> = new Set(['crosses-itself', 'unsewable', 'too-narrow', 'sleeve-too-big'])

export function readingTone(code: InterpretRefusal['code']): ReadingTone {
  return HARD.has(code) ? 'refuse' : 'guide'
}
