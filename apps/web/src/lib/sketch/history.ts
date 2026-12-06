import type { Sketch } from './sketch.ts'

/**
 * The drawing's undo history. A drag is one step: `begin` keeps the
 * sketch as it was, `live` follows the pointer without adding steps.
 */
export type SketchHistory = { past: Sketch[]; present: Sketch; future: Sketch[] }

export type HistoryAction =
  | { type: 'begin' }
  | { type: 'live'; sketch: Sketch }
  /** A drag ended: a drag that moved nothing leaves no step. */
  | { type: 'settle' }
  | { type: 'replace'; sketch: Sketch }
  | { type: 'undo' }
  | { type: 'redo' }

/** Steps kept; older ones drop off. */
const DEPTH = 100

export function startHistory(sketch: Sketch): SketchHistory {
  return { past: [], present: sketch, future: [] }
}

export function sketchHistory(state: SketchHistory, action: HistoryAction): SketchHistory {
  switch (action.type) {
    case 'begin':
      return { past: [...state.past, state.present].slice(-DEPTH), present: state.present, future: [] }
    case 'live':
      return { ...state, present: action.sketch }
    case 'settle': {
      const last = state.past[state.past.length - 1]
      return last && JSON.stringify(last) === JSON.stringify(state.present) ? { ...state, past: state.past.slice(0, -1) } : state
    }
    case 'replace':
      return JSON.stringify(action.sketch) === JSON.stringify(state.present)
        ? state
        : { past: [...state.past, state.present].slice(-DEPTH), present: action.sketch, future: [] }
    case 'undo': {
      const previous = state.past[state.past.length - 1]
      return previous ? { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] } : state
    }
    case 'redo': {
      const [next, ...rest] = state.future
      return next ? { past: [...state.past, state.present], present: next, future: rest } : state
    }
  }
}
