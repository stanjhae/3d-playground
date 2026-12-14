import { FIGURE } from './figure.ts'
import { WRAP, untrueHems } from './interpret.ts'
import { expandPieces } from '../pattern/mirror.ts'
import type { CanonicalPattern, PatternPoint } from '../pattern/pattern-document.ts'
import type { SketchPoint } from './path.ts'
import { type Sketch, sketchHalves } from './sketch.ts'

/**
 * A pattern's front as a sketch: the way back from Pattern mode to the
 * drawing, for a design whose sketch isn't in this browser (or a template
 * garment never sketched). The front piece is drawn on the figure where it
 * hangs, its width unwrapped (`WRAP`); each set-in sleeve is drawn out from
 * the shoulder point, as long and as wide as it is. Reading the sketch
 * again gives back much the same pattern (`from-pattern.test.ts`). Null
 * when the front isn't one piece (a dress sewn at the waist).
 */
const ARM_DROP = 0.34

export function sketchFromPattern({ pattern }: { pattern: CanonicalPattern }): Sketch | null {
  // The hems as drawn, before the sketch reader trued them to their seams.
  const pieces = expandPieces({ pattern: { ...pattern, pieces: untrueHems({ pieces: pattern.pieces, seams: pattern.seams }) } })
  const upper = pieces.filter((piece) => piece.place.anchor === 'front')
  const lower = pieces.filter((piece) => piece.place.anchor === 'hip-front')

  if (upper.length + lower.length !== 1) {
    return null
  }

  const front = upper[0] ?? lower[0]!
  const anchorY = upper[0] ? FIGURE.shoulderY : 920
  const toSketch = (point: PatternPoint): SketchPoint => {
    const out: SketchPoint = { x: Math.round(point.x / WRAP), y: Math.round(anchorY + front.place.offset[1] + point.y) }
    return point.k === 's' ? { ...out, smooth: true } : out
  }
  const at = (id: string) => {
    const point = front.outline.find((entry) => entry.id === id)
    return point ? toSketch(point) : null
  }
  const halves = sketchHalves({ sketch: { v: 1, mirror: false, points: front.outline.map(toSketch) } })

  if (!halves.ok) {
    return null
  }

  // The sketch's right half is the front's +x: the wearer's left arm.
  const right = withSleeve({ half: halves.right, shoulder: at('shR'), underarm: at('armR'), sleeve: pieces.find((piece) => piece.place.anchor === 'arm-left')?.outline })
  const left = withSleeve({
    half: halves.left,
    shoulder: flip(at('shL')),
    underarm: flip(at('armL')),
    sleeve: pieces.find((piece) => piece.place.anchor === 'arm-right')?.outline,
  })
  const same = right.length === left.length && right.every((point, index) => Math.abs(point.x - left[index]!.x) <= 2 && Math.abs(point.y - left[index]!.y) <= 2)

  if (same) {
    return { v: 1, mirror: true, points: right }
  }

  return { v: 1, mirror: false, points: [...right, ...left.slice(1, -1).reverse().map((point) => ({ ...point, x: -point.x }))] }
}

function flip(point: SketchPoint | null): SketchPoint | null {
  return point ? { ...point, x: -point.x } : null
}

/**
 * The half with its armhole swapped for a sleeve: from the shoulder point
 * out along the arm to the cuff, across it, and back up to the underarm.
 * The sleeve hangs at the arm's angle, or a little further out when it is
 * wide enough to reach the body's side at that angle.
 */
function withSleeve({
  half,
  shoulder,
  underarm,
  sleeve,
}: {
  half: SketchPoint[]
  shoulder: SketchPoint | null
  underarm: SketchPoint | null
  sleeve: PatternPoint[] | undefined
}): SketchPoint[] {
  const same = (a: SketchPoint, b: SketchPoint) => a.x === b.x && a.y === b.y
  const from = shoulder ? half.findIndex((point) => same(point, shoulder)) : -1
  const to = underarm ? half.findIndex((point) => same(point, underarm)) : -1

  if (!sleeve || from < 0 || to <= from) {
    return half
  }

  const ys = sleeve.map((point) => point.y)
  const length = Math.max(...ys) - Math.min(...ys)
  const cuff = Math.max(...sleeve.filter((point) => point.y === Math.min(...ys)).map((point) => Math.abs(point.x)))
  const across = (2 * cuff) / Math.PI
  const s = half[from]!
  const u = half[to]!
  const armDegrees = (ARM_DROP * 180) / Math.PI
  const upTheArm = [-Math.sin(ARM_DROP), Math.cos(ARM_DROP)]
  let best: { outer: SketchPoint; inner: SketchPoint; score: number } | null = null

  // The sleeve's top at `degrees` from straight down (steeper than 45°, so the
  // shoulder still reads as ending at the shoulder point); its cuff tilted
  // `tilt` from square, so its underarm seam can climb back to the underarm.
  for (let degrees = armDegrees; degrees <= 45; degrees += 2.5) {
    for (let tilt = 0; tilt <= 60; tilt += 5) {
      const angle = (degrees * Math.PI) / 180
      const cuffAngle = ((degrees + tilt) * Math.PI) / 180
      const outer = { x: Math.round(s.x + Math.sin(angle) * length), y: Math.round(s.y - Math.cos(angle) * length) }
      const inner = { x: Math.round(outer.x - Math.cos(cuffAngle) * across), y: Math.round(outer.y - Math.sin(cuffAngle) * across) }
      const seam = [u.x - inner.x, u.y - inner.y]
      const climbs = (seam[0]! * upTheArm[0]! + seam[1]! * upTheArm[1]!) / Math.max(1, Math.hypot(seam[0]!, seam[1]!)) > Math.cos((45 * Math.PI) / 180)
      const score = degrees - armDegrees + tilt / 2

      if (inner.x > u.x + 15 && inner.y < u.y - 35 && climbs && (!best || score < best.score)) {
        best = { outer, inner, score }
      }
    }
  }

  // Nothing fits (a sleeve wider than its own length, say): hang it at the arm's angle anyway.
  const angle = ARM_DROP
  const outer = best?.outer ?? { x: Math.round(s.x + Math.sin(angle) * length), y: Math.round(s.y - Math.cos(angle) * length) }
  const inner = best?.inner ?? { x: Math.round(outer.x - Math.cos(angle) * across), y: Math.round(outer.y - Math.sin(angle) * across) }

  return [...half.slice(0, from + 1), outer, inner, ...half.slice(to)]
}
