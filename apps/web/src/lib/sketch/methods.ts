/**
 * The ways to make a garment's outline in "Edit sketch" (client feedback,
 * 11 Dec, photo 5; 18 Dec: "make the different methods clearer"): four
 * methods, chosen first, as a row of buttons in this order. Each says in
 * one plain sentence what to do, with a short looping picture of the
 * gesture (`gesture`). The paper and photo methods need paper capture
 * (`VITE_FLP_PAPER_CAPTURE`).
 *
 * The highlighted method is always what a touch on the canvas does
 * (`methodAfter`): a drawing that already has points opens on Points, and
 * a finished stroke turns into points, so the highlight moves there too.
 */
export type SketchMethod = 'digital' | 'paper' | 'points' | 'photo'

/** What tapping the empty canvas does: start a stroke, add a point, or nothing (a traced outline is only edited). */
export type MethodTool = 'draw' | 'points' | 'edit'

/** The gesture its looping picture shows: a stroke turning into points, a point dragged, a photo traced. */
export type MethodGesture = 'stroke' | 'drag' | 'trace'

export type MethodInfo = {
  id: SketchMethod
  /** The button's label: short, to fit four across a 392 px phone. */
  label: string
  /** One plain sentence: what to do. */
  sentence: string
  gesture: MethodGesture
  tool: MethodTool
  /** Needs paper capture. */
  capture: boolean
}

export const SKETCH_METHODS: readonly MethodInfo[] = [
  {
    id: 'digital',
    label: 'Draw',
    sentence: 'Draw the front of the garment over the figure in one stroke; when you lift your finger it becomes points you can drag.',
    gesture: 'stroke',
    tool: 'draw',
    capture: false,
  },
  {
    id: 'paper',
    label: 'Paper',
    sentence: 'Print the sketch sheet, draw the front in dark pen, then photograph it from above and upload it: we trace the outline for you.',
    gesture: 'trace',
    tool: 'edit',
    capture: true,
  },
  {
    id: 'points',
    label: 'Points',
    sentence: 'Tap to place points from the middle of the neckline round to the middle of the hem, and drag any point to move it.',
    gesture: 'drag',
    tool: 'points',
    capture: false,
  },
  {
    id: 'photo',
    label: 'Photo',
    sentence: 'Upload a photo of a garment laid flat, or of a drawing, taken from above: we trace its outline onto the figure.',
    gesture: 'trace',
    tool: 'edit',
    capture: true,
  },
]

/** The methods shown, in order: without paper capture, the two drawn on screen. */
export function availableMethods({ capture }: { capture: boolean }) {
  return SKETCH_METHODS.filter((method) => capture || !method.capture)
}

export function methodInfo(id: SketchMethod) {
  return SKETCH_METHODS.find((method) => method.id === id)!
}

/**
 * What happened to the drawing, for the method highlighted after it:
 * - `open`: the editor opened on a drawing (`points` how many it has);
 * - `example`: a starter was put on the figure;
 * - `stroke`: a freehand stroke was lifted and became points;
 * - `trace`: a photo was traced;
 * - `clear`: the drawing was cleared.
 */
export type MethodEvent = { type: 'open'; points: number } | { type: 'example' } | { type: 'stroke' } | { type: 'trace' } | { type: 'clear' }

/**
 * The method highlighted after `event`, so it always says what a touch
 * does. Null: nothing chosen yet, and the canvas waits for a choice.
 * - Opening a drawing that has points, or putting an example on, is
 *   editing points: Points.
 * - A finished stroke is points now: Points (said once, `strokeNote`).
 * - A traced photo stays on its method: its outline is edited, not added to.
 * - Clearing keeps the method: the next touch starts the same way.
 */
export function methodAfter({ method, event }: { method: SketchMethod | null; event: MethodEvent }): SketchMethod | null {
  switch (event.type) {
    case 'open':
      return event.points > 0 ? 'points' : null
    case 'example':
    case 'stroke':
      return 'points'
    case 'trace':
    case 'clear':
      return method
  }
}

/** Said once, the first time a stroke turns into points. */
export const STROKE_NOTE = 'Your line is now points: drag any point to change the shape. Choose Draw to start a new line.'
