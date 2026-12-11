/**
 * The ways to make a garment's outline in "Draw a garment" (client
 * feedback, 11 Dec, photo 5): four methods, one open at a time, in this
 * order. Each opens only its own tools and says, in two lines, what to do.
 * The paper and photo methods need paper capture (`VITE_FLP_PAPER_CAPTURE`).
 */
export type SketchMethod = 'digital' | 'paper' | 'points' | 'photo'

/** What tapping the empty canvas does: start a stroke, add a point, or nothing (a traced outline is only edited). */
export type MethodTool = 'draw' | 'points' | 'edit'

export type MethodInfo = {
  id: SketchMethod
  label: string
  /** Two lines: what to do, then how. */
  guidance: readonly [string, string]
  tool: MethodTool
  /** Needs paper capture. */
  capture: boolean
}

export const SKETCH_METHODS: readonly MethodInfo[] = [
  {
    id: 'digital',
    label: 'Draw digitally',
    guidance: ['Draw the front of the garment over the figure in one stroke, or start from an example.', 'Lift your finger and it becomes points you can drag.'],
    tool: 'draw',
    capture: false,
  },
  {
    id: 'paper',
    label: 'Draw on paper',
    guidance: ['Print the sketch sheet, draw the front in dark pen inside the frame.', 'Photograph it from above and upload it: we trace the outline onto the figure.'],
    tool: 'edit',
    capture: true,
  },
  {
    id: 'points',
    label: 'Garment modelling points',
    guidance: ['Tap to place points in order, from the middle of the neckline round to the middle of the hem.', 'Drag a point to move it; tap it twice to make it smooth or a corner.'],
    tool: 'points',
    capture: false,
  },
  {
    id: 'photo',
    label: 'Upload a photo',
    guidance: ['A photo of a garment laid flat, or a drawing on any paper, taken from above on a plain background.', 'You place the paper’s corners, then line it up on the figure.'],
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
