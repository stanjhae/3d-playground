import { type Sketch, readSketch } from './sketch.ts'

/**
 * Where a design's sketch is kept: this browser's storage, by design, so
 * "Edit the sketch" opens it again. The pattern made from it is the
 * design's own (saved to the account like any pattern); the sketch is a
 * drawing aid, and a design opened elsewhere starts from its pattern's
 * outline instead (`sketchFromPattern`). The draft key holds an unfinished
 * sketch before it has a design.
 */
const PREFIX = 'flv.sketch.v1.'
export const DRAFT_SKETCH = 'draft'
/** My Studio's unfinished sketch, before it is any design: apart from the open design's draft. */
export const STUDIO_SKETCH = 'my-studio'

function storage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function loadSketch({ designId }: { designId: string }): Sketch | null {
  try {
    const raw = storage()?.getItem(`${PREFIX}${designId}`)
    return raw ? readSketch(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveSketch({ designId, sketch }: { designId: string; sketch: Sketch }) {
  try {
    storage()?.setItem(`${PREFIX}${designId}`, JSON.stringify(sketch))
  } catch {
    // Full or blocked storage: the pattern is saved; only the drawing is lost.
  }
}

export function removeSketch({ designId }: { designId: string }) {
  try {
    storage()?.removeItem(`${PREFIX}${designId}`)
  } catch {
    // Blocked storage held nothing.
  }
}
