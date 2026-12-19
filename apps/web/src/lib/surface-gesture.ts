import type { DesignTool } from './editor-store'

export type SurfaceGesture = 'drag-layer' | 'place-text' | 'stroke' | 'none'

/**
 * What a press on the garment surface (2D panel or 3D cloth) does.
 *
 * Ink only goes down while the Draw tool is on and the view is not held for
 * turning: with any other tool a drag on the cloth turns the garment, so a
 * shopper rotating it never paints by accident.
 *
 * With Draw on, a press always draws, over a placed graphic or word too: a
 * stroke that started on a flame just placed grabbed it and flung it round
 * to the back, and no ink went down (beginner audit, 10 Dec). Moving an item
 * takes another tool (Text, Graphics, Upload) or its own handles on the flat
 * panel. A press made while something is picked lets go of it as a side
 * effect and still draws; only a tap that never moved is dropped
 * (`isTapStroke`), so clicking off a word leaves no dot (2 Dec).
 *
 * On the 3D cloth the camera's Orbit view is for turning, so there a drag
 * turns the garment even with Draw on ("I accidentally painted when
 * rotating"): drawing on the cloth needs a view such as Front or 3/4. The
 * flat panels never orbit, so they always draw. With Pockets & buttons
 * open no print is pickable: a press there is a trim's or turns the garment. By touch the rule is one
 * finger draws, two fingers turn (`ClothTwoFinger`), so there one finger
 * draws on Orbit too: a phone could not start drawing once a turn had put the
 * camera on Orbit (client clip 2, 11 Dec).
 */
export function surfaceGesture({
  designTool,
  wordArmed,
  hitsLayer,
  rotatingView,
  orbiting = false,
  pointerType = 'mouse',
}: {
  designTool: DesignTool
  /** Text tool with "Tap to place" on and a word typed. */
  wordArmed: boolean
  hitsLayer: boolean
  rotatingView: boolean
  /** The 3D camera is on Orbit (never for the flat panels). */
  orbiting?: boolean
  pointerType?: string
}): SurfaceGesture {
  if (rotatingView) {
    return 'none'
  }

  // Pockets & buttons: a press is a trim's (`GarmentTrims`) or turns the
  // garment, never a print's, so the graphic beneath a pocket is never
  // grabbed (client review, 19 Dec).
  if (designTool === 'trims') {
    return 'none'
  }

  if (designTool === 'draw') {
    return orbiting && pointerType !== 'touch' ? 'none' : 'stroke'
  }

  // With any other tool a press on a placed mark takes hold of it, even with a word armed.
  if (hitsLayer) {
    return 'drag-layer'
  }

  return wordArmed ? 'place-text' : 'none'
}

/** How far a press may wander, in panel shares, and still be a tap rather than a line. */
export const TAP_REACH = 0.01

/**
 * A stroke that never left the spot it began on: a tap. A tap made to let go
 * of what was picked is dropped rather than kept as a dot of ink.
 */
export function isTapStroke({ points }: { points: readonly { x: number; y: number }[] }) {
  const [first] = points

  if (!first) {
    return true
  }

  return points.every((point) => Math.hypot(point.x - first.x, point.y - first.y) <= TAP_REACH)
}

/** Said over the 3D stage while Draw is on, with a mouse on Orbit (third outside test pass). */
export const ORBIT_DRAW_NOTE = 'Orbit turns the garment. Pick a view, such as Front, to draw on it.'

/**
 * The line on the 3D stage while Draw is on: where a stroke lands and how
 * to turn the garment, by input. On touch it always shows (client clip 2,
 * 11 Dec: the old note was small and only shown on Orbit); with a mouse,
 * only on Orbit.
 */
export function drawStageNote({ preset, label, touch }: { preset: string; label: string; touch: boolean }) {
  const side = preset === 'threeQuarter' ? 'the 3/4 view' : `the ${label.toLowerCase()}`

  if (touch) {
    return `${preset === 'orbit' ? 'Drawing where you turned it' : `Drawing on ${side}`}. Two fingers turn the garment.`
  }

  // With a mouse a fixed view draws where the pointer is: only Orbit, which turns instead, needs a line.
  return preset === 'orbit' ? ORBIT_DRAW_NOTE : null
}

/** How far (px) and how long (ms) a mouse press may go and still be a tap that places something, as trims do. */
export const PLACE_TAP_PX = 6
export const PLACE_TAP_MS = 700
/**
 * A finger's: Android counts a tap as one that drifts less than its touch
 * slop, about 8 dp, and a phone tap lasts longer than a click. The client's
 * 392 px phone dropped sloppy taps silently (review of #556).
 */
export const PLACE_TAP_TOUCH_PX = 14
export const PLACE_TAP_TOUCH_MS = 1000

/** Why a press on the garment placed nothing: it moved (and turned the garment), or it was held. */
export type PlacementMiss = 'moved' | 'held'

/**
 * Whether a press that would place a word was a tap, and if not, why.
 * Taken on release, so a finger that moves turns the garment instead of
 * dropping the word where the turn began (client clip 3, 11 Dec). A finger
 * or pen is given more room than a mouse.
 */
export function placementMiss({
  from,
  to,
  elapsedMs,
  pointerType = 'mouse',
}: {
  from: { x: number; y: number }
  to: { x: number; y: number }
  elapsedMs: number
  pointerType?: string
}): PlacementMiss | null {
  const finger = pointerType !== 'mouse'

  if (Math.hypot(to.x - from.x, to.y - from.y) > (finger ? PLACE_TAP_TOUCH_PX : PLACE_TAP_PX)) {
    return 'moved'
  }

  return elapsedMs > (finger ? PLACE_TAP_TOUCH_MS : PLACE_TAP_MS) ? 'held' : null
}

/** A press that places a word on the 3D garment (`placementMiss`). */
export function isPlacementTap(press: Parameters<typeof placementMiss>[0]) {
  return placementMiss(press) === null
}

/** Said, and shown in the Tap to place prompt, when a press placed nothing: the word stays armed. */
export function placementMissNote({ miss, touch }: { miss: PlacementMiss; touch: boolean }) {
  const verb = touch ? 'Tap' : 'Click'
  return miss === 'moved'
    ? `That turned the garment, so the text was not placed. ${verb} without moving to place it.`
    : `That was held, so the text was not placed. ${verb} and let go to place it.`
}

/**
 * Shown on the stage and under the text buttons while Tap to place is on:
 * it used to explain itself only in a hover tooltip, which a phone never
 * shows (client clip 3, 11 Dec).
 */
export function placeTextPrompt({ touch, hasWord, miss = null }: { touch: boolean; hasWord: boolean; /** The last press placed nothing, and why. */ miss?: PlacementMiss | null }) {
  const verb = touch ? 'tap' : 'click'

  if (hasWord && miss) {
    return placementMissNote({ miss, touch })
  }

  return hasWord
    ? `${touch ? 'Tap' : 'Click'} the garment where the text goes.`
    : `Type your text, then ${verb} the garment where it goes.`
}
