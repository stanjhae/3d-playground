import { LAYER_SCALE_RANGE, layerScaleRange } from './layer-scale'

export type Point = { x: number; y: number }

/**
 * How two fingers moved between their first touch and now: how far apart
 * they spread (`scale`), how far they turned (`turn`, radians, positive is
 * clockwise on screen) and how far their midpoint travelled (`pan`, px).
 */
export function twoFingerChange({ start, now }: { start: [Point, Point]; now: [Point, Point] }) {
  const span = (pair: [Point, Point]) => Math.hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y)
  const angle = (pair: [Point, Point]) => Math.atan2(pair[1].y - pair[0].y, pair[1].x - pair[0].x)
  const mid = (pair: [Point, Point]) => ({ x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 })
  let turn = angle(now) - angle(start)

  // The shorter way round, so crossing ±π never flips a mark over.
  if (turn > Math.PI) turn -= Math.PI * 2
  if (turn < -Math.PI) turn += Math.PI * 2

  const from = mid(start)
  const to = mid(now)

  return {
    scale: span(now) / Math.max(1, span(start)),
    turn,
    pan: { x: to.x - from.x, y: to.y - from.y },
  }
}

/** The size range the inspector's slider allows, so a pinch never escapes it. */
export { LAYER_SCALE_RANGE }

export function pinchedPlacement({
  scale,
  rotation,
  change,
  kind,
}: {
  scale: number
  rotation: number
  change: { scale: number; turn: number }
  /** The item's kind: a word pinches smaller than a graphic. */
  kind?: string
}) {
  const range = layerScaleRange({ kind })
  return {
    scale: Math.min(range.max, Math.max(range.min, scale * change.scale)),
    // Layer rotation runs anticlockwise (panel y points up); screen turn runs clockwise.
    rotation: rotation - change.turn,
  }
}
