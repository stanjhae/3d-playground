/**
 * The selection frame round a picked graphic or word, the same on the flat
 * sides and the 3D garment, modelled on Word and Excel (client review, 19
 * Dec): four corner handles scale, four side handles stretch, and a rotate
 * handle sits on a short stalk above the top edge.
 *
 * Everything here is in screen pixels (y down), so one set of maths serves
 * the flat canvas, where a panel point maps straight to the screen, and
 * the 3D garment, where the frame's corners are panel points laid on the
 * cloth and projected (`CornerHandles`). What a drag does to the layer
 * stays in `layer-hit.ts` (`scaleCorner`, `stretchEdge`) and `resize-3d.ts`.
 */

export type Pt = { x: number; y: number }

export type FrameCorner = 'top-left' | 'top-right' | 'bottom-right' | 'bottom-left'
export type FrameEdge = 'top' | 'right' | 'bottom' | 'left'
export type FrameHandle = FrameCorner | FrameEdge | 'rotate'

/** Corners in the order the 3D handles and `layerCornerPoints` use. */
export const FRAME_CORNERS: readonly FrameCorner[] = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
/** Each side between two corners (indices into `FRAME_CORNERS`). */
export const FRAME_EDGES: readonly { edge: FrameEdge; between: readonly [number, number] }[] = [
  { edge: 'top', between: [0, 1] },
  { edge: 'right', between: [1, 2] },
  { edge: 'bottom', between: [2, 3] },
  { edge: 'left', between: [3, 0] },
]

/**
 * The least a handle answers to, in CSS pixels, however small it is drawn
 * (WCAG 2.5.8 asks 24; Apple and Material 44-48; the studio keeps 44).
 */
export const FRAME_TARGET_PX = 44
/** The stalk from the top edge's middle to the rotate handle's centre. */
export const FRAME_STALK_PX = 30
/** Drawn sizes: a corner's dot, a side's square, the rotate button. */
export const FRAME_CORNER_DOT_PX = 14
export const FRAME_EDGE_DOT_PX = 11
export const FRAME_ROTATE_DOT_PX = 24

/** Every handle's accessible name, as a screen reader and a tooltip say it. */
export const FRAME_HANDLE_NAMES: Record<FrameHandle, string> = {
  'top-left': 'Resize from top-left corner',
  'top-right': 'Resize from top-right corner',
  'bottom-right': 'Resize from bottom-right corner',
  'bottom-left': 'Resize from bottom-left corner',
  top: 'Stretch top side',
  right: 'Stretch right side',
  bottom: 'Stretch bottom side',
  left: 'Stretch left side',
  rotate: 'Rotate handle',
}

function mid(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function centreOf(corners: readonly Pt[]): Pt {
  return { x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length }
}

export type FramePoints = {
  centre: Pt
  corners: readonly [Pt, Pt, Pt, Pt]
  /** Top, right, bottom, left; null where the item doesn't stretch. */
  edges: readonly [Pt, Pt, Pt, Pt] | null
  /** Where the stalk leaves the frame (a side's middle) and where the rotate handle sits. */
  stalk: { from: Pt; to: Pt }
  /** The stalk hangs below the frame: above it, it would leave `bounds`. */
  rotateBelow: boolean
}

/**
 * Where every handle of a frame sits on screen, from its four corners
 * (top-left, top-right, bottom-right, bottom-left, in the item's own turn).
 * The rotate handle goes out from the top edge's middle, away from the
 * centre, `stalkPx` on screen; when that would leave `bounds` (the panel,
 * the stage) and below would not, it hangs from the bottom edge instead.
 */
export function framePoints({
  corners,
  stretches,
  stalkPx = FRAME_STALK_PX,
  bounds,
}: {
  corners: readonly [Pt, Pt, Pt, Pt]
  stretches: boolean
  stalkPx?: number
  bounds?: { left: number; top: number; right: number; bottom: number }
}): FramePoints {
  const centre = centreOf(corners)
  const sides = FRAME_EDGES.map(({ between: [a, b] }) => mid(corners[a]!, corners[b]!)) as [Pt, Pt, Pt, Pt]
  const outFrom = (from: Pt): Pt => {
    const dx = from.x - centre.x
    const dy = from.y - centre.y
    const length = Math.hypot(dx, dy)
    // A frame with no height on screen: straight up.
    const [ux, uy] = length > 0.5 ? [dx / length, dy / length] : [0, -1]
    return { x: from.x + ux * stalkPx, y: from.y + uy * stalkPx }
  }
  const above = { from: sides[0], to: outFrom(sides[0]) }
  const below = { from: sides[2], to: outFrom(sides[2]) }
  const outside = (p: Pt) =>
    bounds ? Math.max(0, bounds.left - p.x, p.x - bounds.right, bounds.top - p.y, p.y - bounds.bottom) : 0
  const rotateBelow = outside(above.to) > 0 && outside(below.to) < outside(above.to)

  return { centre, corners, edges: stretches ? sides : null, stalk: rotateBelow ? below : above, rotateBelow }
}

function inside(point: Pt, quad: readonly Pt[]) {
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

/**
 * What a press at `at` takes hold of: a handle, the item itself (`move`),
 * or nothing. Each handle answers within half of `targetPx` of its centre,
 * the nearest winning, so a 44 px finger reaches a handle drawn 14 px
 * wide. The middle half of the frame always moves the item, however
 * small it is on screen, so a tiny mark can still be dragged; its handles
 * then answer from just outside it.
 */
export function hitFrame({ points, at, targetPx = FRAME_TARGET_PX }: { points: FramePoints; at: Pt; targetPx?: number }): FrameHandle | 'move' | null {
  const core = points.corners.map((corner) => ({ x: points.centre.x + (corner.x - points.centre.x) * 0.5, y: points.centre.y + (corner.y - points.centre.y) * 0.5 }))

  if (inside(at, core)) {
    return 'move'
  }

  const reach = targetPx / 2
  let best: { handle: FrameHandle; distance: number } | null = null
  // Each reaches a full half-target; `weight` only ranks handles whose reaches overlap.
  const consider = (handle: FrameHandle, p: Pt, weight = 1) => {
    const raw = Math.hypot(at.x - p.x, at.y - p.y)
    const distance = raw * weight

    if (raw <= reach && (!best || distance < best.distance)) {
      best = { handle, distance }
    }
  }

  consider('rotate', points.stalk.to)
  points.corners.forEach((corner, index) => consider(FRAME_CORNERS[index]!, corner))
  // A side gives way to a corner or the rotate handle at the same distance.
  points.edges?.forEach((side, index) => consider(FRAME_EDGES[index]!.edge, side, 1.15))

  if (best) {
    return (best as { handle: FrameHandle }).handle
  }

  return inside(at, points.corners) ? 'move' : null
}

/**
 * Whether the frame is seen mirrored on screen: its width runs left while
 * its height runs up (the inside of a panel, a back seen through). With y
 * down, an unmirrored frame's (across, up) pair has a negative determinant.
 */
export function frameMirrored(corners: readonly [Pt, Pt, Pt, Pt]) {
  const across = { x: corners[1].x - corners[0].x, y: corners[1].y - corners[0].y }
  const up = { x: corners[0].x - corners[3].x, y: corners[0].y - corners[3].y }
  return across.x * up.y - across.y * up.x > 0
}

/**
 * A turn by the rotate handle: the angle the pointer has swept round the
 * centre on screen since the press, added to the rotation it started at.
 * Rotation is counter-clockwise on the cloth (`PlaceableLayer.rotation`);
 * on screen, with y down, a clockwise sweep has a positive angle, so the
 * two run opposite ways unless the frame is seen mirrored.
 */
export function turnFromDrag({ centre, from, to, start, mirrored = false }: { centre: Pt; from: Pt; to: Pt; start: number; mirrored?: boolean }) {
  const swept = Math.atan2(to.y - centre.y, to.x - centre.x) - Math.atan2(from.y - centre.y, from.x - centre.x)
  // The shorter way round, so crossing ±180° never jumps a whole turn.
  const wrapped = Math.atan2(Math.sin(swept), Math.cos(swept))
  return start + (mirrored ? wrapped : -wrapped)
}

/** Rotation snaps to every eighth of a turn: 0, 45, 90 degrees and on. */
export const TURN_SNAP_STEP = Math.PI / 4
/** How near (radians) a turn must come before it snaps: about 5 degrees, gentle enough to pass through. */
export const TURN_SNAP_WITHIN = (5 * Math.PI) / 180

/**
 * A turn pulled to the nearest 45 degrees when within `within` of it.
 * `snapped` is the angle it holds, in whole degrees (0 to 315), or null
 * when free: the frame shows it while it holds.
 */
export function snapTurn({ rotation, within = TURN_SNAP_WITHIN }: { rotation: number; within?: number }): { rotation: number; snapped: number | null } {
  const target = Math.round(rotation / TURN_SNAP_STEP) * TURN_SNAP_STEP

  if (Math.abs(target - rotation) > within) {
    return { rotation, snapped: null }
  }

  return { rotation: target, snapped: turnDegrees(target) }
}

/** A rotation as whole degrees 0 to 359, as the readout says it. */
export function turnDegrees(rotation: number) {
  const degrees = Math.round((rotation * 180) / Math.PI)
  return ((degrees % 360) + 360) % 360
}

/** How far, in panel width, a centre pulls to the centre front line when moved on the 3D garment. */
export const CENTRE_SNAP_WITHIN = 0.012

/** An item's centre pulled onto the centre front (or centre back) line, x 0.5, when near it. */
export function snapToCentreLine({ x, within = CENTRE_SNAP_WITHIN }: { x: number; within?: number }): { x: number; snapped: boolean } {
  return Math.abs(x - 0.5) <= within ? { x: 0.5, snapped: true } : { x, snapped: false }
}

/** The keyboard's turn: Alt (Option) with ← or →, one degree, or fifteen with Shift. */
export const KEY_TURN_DEGREES = { small: 1, large: 15 } as const

/**
 * The rotation step a key press asks for (radians, counter-clockwise
 * positive), or null. Alt+→ turns clockwise, as the frame's handle does
 * when dragged right over the top; Alt+← the other way. Plain arrows
 * nudge and ⌘/Ctrl+arrows resize (`studio-keys.ts`).
 */
export function turnKeyStep({ key, altKey, shiftKey, metaKey = false, ctrlKey = false }: { key: string; altKey: boolean; shiftKey: boolean; metaKey?: boolean; ctrlKey?: boolean }) {
  if (!altKey || metaKey || ctrlKey || (key !== 'ArrowLeft' && key !== 'ArrowRight')) {
    return null
  }

  const degrees = shiftKey ? KEY_TURN_DEGREES.large : KEY_TURN_DEGREES.small
  return ((key === 'ArrowRight' ? -1 : 1) * degrees * Math.PI) / 180
}

export type Rect = { left: number; top: number; right: number; bottom: number }
export type BarSide = 'above' | 'below' | 'right' | 'left'

/** The gap between the frame (its handles' reach) and the action bar. */
export const BAR_GAP_PX = 8

/**
 * Where the action bar goes beside a selection, as Word's mini toolbar:
 * above it by default, below when there's no room above, then to the
 * right or the left. `frame` is everything a press could take (the
 * handles' reach included), so the bar never covers a handle; it is kept
 * inside `stage`. With no room on any side (a selection filling the
 * stage), it takes the place that overlaps the frame least. `avoid` is
 * the stage's own notes and switches: the bar never covers one, in the
 * fallback too, unless the stage has no clear place at all.
 */
export function placeActionBar({
  frame,
  stage,
  bar,
  avoid = [],
  gap = BAR_GAP_PX,
}: {
  frame: Rect
  stage: Rect
  bar: { width: number; height: number }
  avoid?: readonly Rect[]
  gap?: number
}): { left: number; top: number; side: BarSide } {
  const clampX = (left: number) => Math.min(Math.max(left, stage.left + gap), Math.max(stage.left + gap, stage.right - gap - bar.width))
  const clampY = (top: number) => Math.min(Math.max(top, stage.top + gap), Math.max(stage.top + gap, stage.bottom - gap - bar.height))
  const midX = (frame.left + frame.right) / 2 - bar.width / 2
  const midY = (frame.top + frame.bottom) / 2 - bar.height / 2
  const options: { side: BarSide; left: number; top: number; fits: boolean }[] = [
    { side: 'above', left: clampX(midX), top: frame.top - gap - bar.height, fits: frame.top - gap - bar.height >= stage.top + gap },
    { side: 'below', left: clampX(midX), top: frame.bottom + gap, fits: frame.bottom + gap + bar.height <= stage.bottom - gap },
    { side: 'right', left: frame.right + gap, top: clampY(midY), fits: frame.right + gap + bar.width <= stage.right - gap },
    { side: 'left', left: frame.left - gap - bar.width, top: clampY(midY), fits: frame.left - gap - bar.width >= stage.left + gap },
  ]
  const covered = ({ box, left, top }: { box: Rect; left: number; top: number }) =>
    Math.max(0, Math.min(box.right, left + bar.width) - Math.max(box.left, left)) * Math.max(0, Math.min(box.bottom, top + bar.height) - Math.max(box.top, top))
  const onChrome = ({ left, top }: { left: number; top: number }) => avoid.reduce((sum, box) => sum + covered({ box, left, top }), 0)
  const fitting = options.find((option) => option.fits && onChrome(option) === 0)

  if (fitting) {
    return { left: fitting.left, top: fitting.top, side: fitting.side }
  }

  // No side is clear: each side kept in the stage, and the same side moved just past each obstacle.
  const places = options.flatMap((option) => {
    const lefts = [option.left, ...avoid.flatMap((box) => [box.left - gap - bar.width, box.right + gap])].map(clampX)
    const tops = [option.top, ...avoid.flatMap((box) => [box.top - gap - bar.height, box.bottom + gap])].map(clampY)
    return lefts.flatMap((left) => tops.map((top) => ({ side: option.side, left, top })))
  })
  // Off the obstacles first, then off the frame; a tie keeps the earlier side.
  const best = places.reduce((a, b) => {
    const chrome = onChrome(b) - onChrome(a)
    return chrome < 0 || (chrome === 0 && covered({ box: frame, ...b }) < covered({ box: frame, ...a })) ? b : a
  })
  return { left: best.left, top: best.top, side: best.side }
}

/** The box round a frame's handles, each grown by half a finger, for `placeActionBar`. */
export function frameReach({ points, targetPx = FRAME_TARGET_PX }: { points: Pick<FramePoints, 'corners' | 'stalk'>; targetPx?: number }): Rect {
  const all = [...points.corners, points.stalk.to]
  const half = targetPx / 2
  return {
    left: Math.min(...all.map((p) => p.x)) - half,
    top: Math.min(...all.map((p) => p.y)) - half,
    right: Math.max(...all.map((p) => p.x)) + half,
    bottom: Math.max(...all.map((p) => p.y)) + half,
  }
}

/**
 * What used to read "Mirror to other side": a copy of the item on the
 * opposite side (the back of a front print, the other sleeve). Named and
 * drawn apart from Flip horizontal and Flip vertical, which turn the item
 * over where it is (client review, 19 Dec: the two were confused).
 */
export const COPY_TO_OTHER_SIDE = 'Copy to other side'
