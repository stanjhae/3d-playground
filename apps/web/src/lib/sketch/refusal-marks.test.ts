import { describe, expect, test } from 'vitest'

import { SKETCH_EXAMPLES } from './examples'
import { minHalfWidthAt } from './figure'
import { sketchHistory, startHistory } from './history'
import { type InterpretRefusal, WRAP, interpretSketch } from './interpret'
import { readingTone, settleSketch } from './settle'
import { type Sketch, removeLoop, toggleMirror } from './sketch'

/**
 * Refusals that say where and how (client feedback, 11 Dec, clips 9 and
 * 10): each carries a place on the drawing, marks the stretch of outline
 * at fault with the part's name, and its message names the part and the
 * fix. The client's complaint, "the message didn't match the change I'd
 * just made", came from two causes reproduced here: a problem on the left
 * half was marked on the right, and a sleeve was named from the wearer's
 * side, so the one drawn on the right was "Left sleeve".
 */

function example(id: string): Sketch {
  return structuredClone(SKETCH_EXAMPLES.find((entry) => entry.id === id)!.sketch)
}

function refused(sketch: Sketch): InterpretRefusal {
  const result = interpretSketch({ sketch })

  if (result.ok) {
    throw new Error('expected a refusal')
  }

  return result
}

/** The boxy tee with its hem's outer corner (point 8) at `x`. */
function teeWithHemAt(x: number): Sketch {
  const sketch = example('boxy-tee')
  sketch.points[8] = { ...sketch.points[8]!, x }
  return sketch
}

describe('every refusal says where', () => {
  test('any single point of a starter dragged anywhere: a refusal always has a place on the drawing', () => {
    let refusals = 0

    for (const { sketch: base } of SKETCH_EXAMPLES) {
      for (const sketch of [base, toggleMirror({ sketch: base })]) {
        sketch.points.forEach((_, index) => {
          for (const dx of [-300, -120, 120, 300]) {
            for (const dy of [-300, 0, 300]) {
              const moved = { ...sketch, points: sketch.points.map((point, at) => (at === index ? { ...point, x: sketch.mirror ? Math.max(0, point.x + dx) : point.x + dx, y: point.y + dy } : point)) }
              const result = interpretSketch({ sketch: moved })

              if (!result.ok) {
                refusals += 1
                expect(result.at, `${result.code}: ${result.message}`).toBeDefined()
                expect(result.message).toMatch(/\(marked/)
              }
            }
          }
        })
      }
    }

    expect(refusals).toBeGreaterThan(50)
  })
})

describe('a narrow hem', () => {
  test('marks the hem, not the side seam’s end, and draws the least width as a dashed line', () => {
    const result = refused(teeWithHemAt(40))
    expect(result.code).toBe('too-narrow')
    expect(result.mark?.label).toBe('Hem')
    // The marker is on the hem, between the centre and the corner, at the hem's height.
    expect(result.at![1]).toBe(790)
    expect(result.at![0]).toBeGreaterThan(0)
    expect(result.at![0]).toBeLessThan(40)
    expect(result.mark!.span).toEqual([
      [40, 790],
      [0, 790],
    ])
    // The ghost line: at the hem's height, out to a quarter of the body round there (as a front piece's half).
    expect(result.mark!.ghost).toEqual([
      [0, 790],
      [Math.ceil(minHalfWidthAt(790, 12) / WRAP), 790],
    ])
    expect(result.message).toMatch(/hem/i)
    expect(result.message).toMatch(/dashed line/)
  })

  test('drawn unmirrored, the left hem’s problem is marked on the left, the right’s on the right', () => {
    const whole = toggleMirror({ sketch: example('boxy-tee') })
    const leftNarrow = { ...whole, points: whole.points.map((point) => (point.x < -200 && point.y < 800 ? { ...point, x: -40 } : point)) }
    const rightNarrow = { ...whole, points: whole.points.map((point) => (point.x > 200 && point.y < 800 ? { ...point, x: 40 } : point)) }

    const left = refused(leftNarrow)
    expect(left.at![0]).toBeLessThan(0)
    expect(left.mark!.span!.every(([x]) => x <= 0)).toBe(true)
    expect(left.mark!.ghost![1][0]).toBeLessThan(0)

    const right = refused(rightNarrow)
    expect(right.at![0]).toBeGreaterThan(0)
  })
})

describe('the reading follows every edit', () => {
  test('dragging the hem corner out: each step is read afresh, the marker follows, and the refusal goes once it is wide enough', () => {
    let history = startHistory(teeWithHemAt(40))
    history = sketchHistory(history, { type: 'begin' })

    for (const x of [44, 48, 52]) {
      history = sketchHistory(history, { type: 'live', sketch: teeWithHemAt(x) })
      const result = refused(history.present)
      expect(result.mark!.span![0]).toEqual([x, 790])
    }

    history = sketchHistory(history, { type: 'live', sketch: teeWithHemAt(180) })
    history = sketchHistory(history, { type: 'settle' })
    expect(interpretSketch({ sketch: history.present }).ok).toBe(true)

    // Undo brings back the drawing before the drag, and its refusal.
    history = sketchHistory(history, { type: 'undo' })
    expect(refused(history.present).mark!.span![0]).toEqual([40, 790])
  })
})

describe('crossings', () => {
  /** A curl on the side seam, below its point at (246, 1000): down, out, and back across. */
  const SIDE_CURL = [
    { x: 260, y: 880 },
    { x: 300, y: 920 },
    { x: 230, y: 950 },
  ]

  /** The boxy tee with a curl on its side seam and another on its hem. */
  function twoLoops(): Sketch {
    const sketch = example('boxy-tee')
    sketch.points[7] = { x: 246, y: 1000 }
    sketch.points.splice(8, 0, ...SIDE_CURL)
    // The hem: in, back out under itself and across.
    sketch.points.splice(sketch.points.length - 1, 0, { x: 130, y: 775 }, { x: 170, y: 740 }, { x: 200, y: 810 })
    return sketch
  }

  test('every crossing is reported, each to remove', () => {
    const result = refused(twoLoops())
    expect(result.code).toBe('crosses-itself')
    expect(result.mark!.crossings!.length).toBe(2)
    expect(result.mark!.label).toBe('Loop')
    expect(result.message).toMatch(/2 places/)
  })

  test('“Remove the loop” takes out the points between the two passes, one loop at a time', () => {
    const sketch = twoLoops()
    const [first, second] = refused(sketch).mark!.crossings!
    const once = removeLoop({ sketch, at: first! })!
    expect(once.points.length).toBeLessThan(sketch.points.length)
    expect(refused(once).mark!.crossings!.length).toBe(1)

    const twice = removeLoop({ sketch: once, at: second! })!
    const result = interpretSketch({ sketch: twice })
    expect(result.ok || result.code !== 'crosses-itself').toBe(true)
  })

  test('drawn unmirrored, the loop removed is the small one, not the rest of the outline', () => {
    const whole = toggleMirror({ sketch: example('boxy-tee') })
    // A small loop on the right side seam.
    const index = whole.points.findIndex((point) => point.x === 246)
    whole.points[index] = { x: 246, y: 1000 }
    whole.points.splice(index + 1, 0, ...SIDE_CURL)
    const crossing = refused(whole).mark!.crossings![0]!
    const fixed = removeLoop({ sketch: whole, at: crossing })!
    expect(fixed.points.length).toBeGreaterThan(whole.points.length - 4)
    expect(interpretSketch({ sketch: fixed }).ok).toBe(true)
  })

  test('nothing to remove where there is no loop', () => {
    expect(removeLoop({ sketch: example('boxy-tee'), at: [100, 1000] })).toBeNull()
  })
})

describe('the part, named as drawn', () => {
  test('a sharp cuff on the sleeve drawn on the right is the sleeve on the right, marked there', () => {
    const whole = toggleMirror({ sketch: example('boxy-tee') })
    const right = { ...whole, points: whole.points.map((point, index) => (index === 5 ? { ...point, x: point.x + 300 } : point)) }
    const result = refused(right)
    expect(result.code).toBe('unsewable')
    expect(result.message).toMatch(/^The sleeve on the right of the drawing has a corner too sharp to sew/)
    expect(result.message).toMatch(/tap its point twice/)
    expect(result.at![0]).toBeGreaterThan(0)
    expect(result.mark!.label).toBe('Sleeve')

    const left = { ...whole, points: whole.points.map((point, index) => (index === whole.points.length - 5 ? { ...point, x: point.x - 300 } : point)) }
    const other = refused(left)
    expect(other.message).toMatch(/^The sleeve on the left of the drawing/)
    expect(other.at![0]).toBeLessThan(0)
  })

  test('a skirt started below the hips marks its waistband and draws the waist to reach', () => {
    const sketch: Sketch = { v: 1, mirror: true, points: [{ x: 0, y: 800 }, { x: 200, y: 800 }, { x: 260, y: 400 }, { x: 0, y: 400 }] }
    const result = refused(sketch)
    expect(result.code).toBe('too-low')
    expect(result.mark!.label).toBe('Waistband')
    expect(result.mark!.ghost![0][1]).toBe(1000)
  })

  test('a strapless top marks its top edge and draws the shoulder line', () => {
    const sketch: Sketch = { v: 1, mirror: true, points: [{ x: 0, y: 1290 }, { x: 190, y: 1290 }, { x: 200, y: 900 }, { x: 0, y: 900 }] }
    const result = refused(sketch)
    expect(result.code).toBe('strapless')
    expect(result.mark!.label).toBe('Top edge')
    expect(result.mark!.ghost![0][1]).toBe(1440)
  })

  test('a point on the wrong side with Mirror on says which way to drag it', () => {
    const sketch = example('boxy-tee')
    sketch.points[7] = { x: -30, y: 1000 }
    const result = refused(sketch)
    expect(result.code).toBe('crosses-centre')
    expect(result.at).toEqual([-30, 1000])
    expect(result.message).toMatch(/Drag it to the right/)
  })
})

describe('calmer feedback: corrected on release where it is safe (client, 18 Dec)', () => {
  /** The boxy tee with a small curl on its side seam, below its point at (246, 1000). */
  function curled(): Sketch {
    const sketch = example('boxy-tee')
    sketch.points[7] = { x: 246, y: 1000 }
    sketch.points.splice(8, 0, { x: 260, y: 880 }, { x: 300, y: 920 }, { x: 230, y: 950 })
    return sketch
  }

  test('a small loop is taken out by itself, said once, and the outline reads as the tee', () => {
    expect(refused(curled()).code).toBe('crosses-itself')
    const settled = settleSketch({ sketch: curled() })
    expect(settled.fixed).toEqual(['We took out a small loop where the line crossed itself.'])
    expect(interpretSketch({ sketch: settled.sketch }).ok).toBe(true)
  })

  test('two small loops go together', () => {
    const sketch = curled()
    sketch.points.splice(sketch.points.length - 1, 0, { x: 130, y: 775 }, { x: 170, y: 740 }, { x: 200, y: 810 })
    expect(refused(sketch).mark!.crossings!.length).toBe(2)
    const settled = settleSketch({ sketch })
    expect(settled.fixed).toEqual(['We took out 2 small loops where the line crossed itself.'])
    const result = interpretSketch({ sketch: settled.sketch })
    expect(result.ok || result.code !== 'crosses-itself').toBe(true)
  })

  test('a big loop (a sleeve pulled across the body) is left for the person: taking it out could lose the sleeve', () => {
    const sketch = example('boxy-tee')
    // The cuff's inner corner pulled up over the shoulder: the sleeve's line crosses itself near the cuff.
    sketch.points[5] = { x: 380, y: 1400 }
    const before = refused(sketch)
    expect(before.code).toBe('crosses-itself')
    const settled = settleSketch({ sketch })
    expect(settled.sketch).toBe(sketch)
    expect(settled.fixed).toEqual([])
    expect(readingTone(before.code)).toBe('refuse')
  })

  test('an end just short of the centre line goes onto it', () => {
    const sketch = example('boxy-tee')
    sketch.points[0] = { ...sketch.points[0]!, x: 30 }
    sketch.points[9] = { ...sketch.points[9]!, x: 12 }
    const settled = settleSketch({ sketch })
    expect(settled.sketch.points[0]!.x).toBe(0)
    expect(settled.sketch.points[9]!.x).toBe(0)
    expect(settled.fixed).toEqual(['We put the end of the line on the centre line.'])
  })

  test('a drawing that needs nothing is left exactly as it is', () => {
    for (const { sketch } of SKETCH_EXAMPLES) {
      const settled = settleSketch({ sketch })
      expect(settled.sketch).toBe(sketch)
      expect(settled.fixed).toEqual([])
    }
  })

  test('guidance is neutral; red is kept for outlines that can’t be sewn', () => {
    expect(readingTone('too-few-points')).toBe('guide')
    expect(readingTone('strapless')).toBe('guide')
    expect(readingTone('too-low')).toBe('guide')
    expect(readingTone('one-sided')).toBe('guide')
    expect(readingTone('touches-centre')).toBe('guide')
    expect(readingTone('crosses-itself')).toBe('refuse')
    expect(readingTone('too-narrow')).toBe('refuse')
    expect(readingTone('unsewable')).toBe('refuse')
  })

  test('half-drawn is guidance, not a refusal', () => {
    const sketch: Sketch = { v: 1, mirror: true, points: [{ x: 0, y: 1392 }, { x: 86, y: 1480 }] }
    const result = refused(sketch)
    expect(readingTone(result.code)).toBe('guide')
  })
})
