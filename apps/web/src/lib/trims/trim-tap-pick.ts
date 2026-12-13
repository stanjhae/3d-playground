/**
 * Picking a pocket, button, label or fitting by a tap on the 3D garment
 * (beta check, 13 Dec: they could only be picked on the flat side). The
 * scene (`GarmentTrims`) lays each trim's box on the cloth and projects it
 * to the screen; this decides which one a tap meant.
 */

type Point = { x: number; y: number }

/** The least a trim answers to on screen, by finger (the studio's 44 px) and by mouse (WCAG 2.5.8's 24). */
export const TRIM_TARGET_PX = { touch: 44, mouse: 24 } as const

/** How far a press may wander, in CSS pixels, and how long it may last, and still be a tap (as `PlaceOnGarment`). */
export const TAP_SLOP_PX = 6
export const TAP_MS = 700

/** Two trims whose middles are this close in depth (metres) lie on the same cloth: the smaller is the one on top. */
const SAME_DEPTH = 0.03

export type TrimOnScreen = {
  id: string
  /** Its box's corners on screen, in order round it. */
  quad: readonly Point[]
  /** How far its middle is from the camera. */
  depth: number
}

/** Whether a press and its lift make a tap: one that neither wandered nor lingered. */
export function isTap({ from, to, ms }: { from: Point; to: Point; ms: number }) {
  return Math.hypot(to.x - from.x, to.y - from.y) <= TAP_SLOP_PX && ms <= TAP_MS
}

function inside(point: Point, quad: readonly Point[]) {
  let within = false

  for (let i = 0, j = quad.length - 1; i < quad.length; j = i, i += 1) {
    const a = quad[i]!
    const b = quad[j]!

    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      within = !within
    }
  }

  return within
}

function toSegment(point: Point, a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

/** How far a point is from a quad on screen: 0 inside it. */
export function distanceToQuad(point: Point, quad: readonly Point[]) {
  if (quad.length >= 3 && inside(point, quad)) {
    return 0
  }

  let least = Infinity

  for (let i = 0; i < quad.length; i += 1) {
    least = Math.min(least, toSegment(point, quad[i]!, quad[(i + 1) % quad.length]!))
  }

  return least
}

function area(quad: readonly Point[]) {
  let sum = 0

  for (let i = 0; i < quad.length; i += 1) {
    const a = quad[i]!
    const b = quad[(i + 1) % quad.length]!
    sum += a.x * b.y - b.x * a.y
  }

  return Math.abs(sum) / 2
}

/** Its narrowest width on screen, across its box's two pairs of opposite sides. */
function narrowest(quad: readonly Point[]) {
  if (quad.length !== 4) {
    return 0
  }

  const [a, b, c, d] = quad as [Point, Point, Point, Point]
  const across = Math.hypot((a.x + d.x - b.x - c.x) / 2, (a.y + d.y - b.y - c.y) / 2)
  const down = Math.hypot((a.x + b.x - c.x - d.x) / 2, (a.y + b.y - c.y - d.y) / 2)
  return Math.min(across, down)
}

/**
 * The trim a tap at `tap` meant, or null. A trim narrower on screen than
 * the target (`TRIM_TARGET_PX`) answers to a tap that far round it, so a
 * button or a belt loop is a finger's width; a large pocket answers only
 * on itself. Where several answer, the one under the tap beats one only
 * near it, then the nearest to the camera, then (on the same cloth, a
 * button on a pocket) the smaller.
 */
export function pickTrimOnScreen({ tap, trims, touch }: { tap: Point; trims: readonly TrimOnScreen[]; touch: boolean }) {
  const target = touch ? TRIM_TARGET_PX.touch : TRIM_TARGET_PX.mouse
  const hits = trims
    .map((trim) => ({ trim, distance: distanceToQuad(tap, trim.quad), reach: Math.max(0, (target - narrowest(trim.quad)) / 2), area: area(trim.quad) }))
    .filter((hit) => hit.distance <= hit.reach)

  hits.sort((a, b) => {
    const onA = a.distance === 0
    const onB = b.distance === 0

    if (onA !== onB) {
      return onA ? -1 : 1
    }

    if (Math.abs(a.trim.depth - b.trim.depth) > SAME_DEPTH) {
      return a.trim.depth - b.trim.depth
    }

    return onA ? a.area - b.area : a.distance - b.distance
  })

  return hits[0]?.trim.id ?? null
}
