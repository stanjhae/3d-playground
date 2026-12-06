import { describe, expect, test } from 'vitest'

import { sketchHistory, startHistory } from './history'
import type { Sketch } from './sketch'

const at = (x: number): Sketch => ({ v: 1, mirror: true, points: [{ x, y: 1000 }] })

describe('the drawing’s undo history', () => {
  test('a drag is one step, however far it goes', () => {
    let state = startHistory(at(0))
    state = sketchHistory(state, { type: 'begin' })
    state = sketchHistory(state, { type: 'live', sketch: at(10) })
    state = sketchHistory(state, { type: 'live', sketch: at(20) })
    state = sketchHistory(state, { type: 'settle' })
    expect(state.past).toEqual([at(0)])
    state = sketchHistory(state, { type: 'undo' })
    expect(state.present).toEqual(at(0))
    state = sketchHistory(state, { type: 'redo' })
    expect(state.present).toEqual(at(20))
  })

  test('a tap that moves nothing leaves no step', () => {
    let state = sketchHistory(startHistory(at(0)), { type: 'begin' })
    state = sketchHistory(state, { type: 'settle' })
    expect(state.past).toEqual([])
  })

  test('a change clears what could be redone; the same sketch again is no change', () => {
    let state = sketchHistory(startHistory(at(0)), { type: 'replace', sketch: at(1) })
    state = sketchHistory(state, { type: 'undo' })
    expect(state.future).toEqual([at(1)])
    state = sketchHistory(state, { type: 'replace', sketch: at(2) })
    expect(state.future).toEqual([])
    expect(sketchHistory(state, { type: 'replace', sketch: at(2) })).toBe(state)
  })
})
