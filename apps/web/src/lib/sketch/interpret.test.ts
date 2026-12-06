import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { expandPieces } from '../pattern/mirror'
import { applyPatternOps } from '../pattern/pattern-ops'
import { runLength } from '../pattern/families'
import { validateGeometry } from '../pattern/validate-geometry'
import { SKETCH_EXAMPLES } from './examples'
import { type Interpretation, interpretSketch } from './interpret'
import type { Sketch } from './sketch'

function example(id: string): Sketch {
  return structuredClone(SKETCH_EXAMPLES.find((entry) => entry.id === id)!.sketch)
}

function ok(result: Interpretation) {
  if (!result.ok) {
    throw new Error(`refused: ${result.code}: ${result.message}`)
  }

  return result
}

/** The pattern as a whole document on its garment, through the document's own checks. */
function documentChecks(result: Extract<Interpretation, { ok: true }>) {
  const document = { ...createEmptyCanonicalDocument({ templateId: result.template.id }), pattern: result.pattern }
  return validateCanonicalDocument({ value: document })
}

describe('the starter sketches', () => {
  test.each(SKETCH_EXAMPLES.map((entry) => [entry.id]))('%s becomes a sewable pattern the document accepts', (id) => {
    const result = ok(interpretSketch({ sketch: example(id) }))
    expect(validateGeometry({ pattern: result.pattern })).toEqual([])
    expect(documentChecks(result).ok).toBe(true)
    // Drawn to fit: nothing had to be changed.
    expect(result.warnings).toEqual([])
  })

  test('each is read as the garment it is', () => {
    const read = Object.fromEntries(SKETCH_EXAMPLES.map((entry) => [entry.id, ok(interpretSketch({ sketch: entry.sketch }))]))
    expect(read['boxy-tee']).toMatchObject({ family: 'top-sleeved', garmentId: 'tee', template: { id: 'tee-crew-short', version: 7 } })
    expect(read['a-line-dress']).toMatchObject({ family: 'dress-sleeveless', garmentId: 'dress' })
    expect(read['sleeveless-top']).toMatchObject({ family: 'top-sleeveless', garmentId: 'vest' })
    expect(read['flared-skirt']).toMatchObject({ family: 'skirt', garmentId: 'dress' })
  })

  test('the same sketch always makes the same pattern', () => {
    for (const entry of SKETCH_EXAMPLES) {
      expect(interpretSketch({ sketch: example(entry.id) })).toEqual(interpretSketch({ sketch: example(entry.id) }))
    }
  })
})

describe('the tee: pieces and seams', () => {
  const tee = ok(interpretSketch({ sketch: example('boxy-tee') }))
  const pieces = expandPieces({ pattern: tee.pattern })
  const front = pieces.find((piece) => piece.id === 'front')!
  const back = pieces.find((piece) => piece.id === 'back')!

  test('front, back and a pair of set-in sleeves, sewn as the families sew them', () => {
    expect(pieces.map((piece) => piece.id)).toEqual(['front', 'back', 'sleeveR', 'sleeveL'])
    expect(tee.pattern.pieces.find((piece) => piece.id === 'sleeveL')!.mirrorOf).toBe('sleeveR')
    expect(tee.pattern.seams.map((seam) => seam.id).sort()).toEqual(
      ['capBackL', 'capBackR', 'capFrontL', 'capFrontR', 'shoulderL', 'shoulderR', 'sideL', 'sideR', 'underL', 'underR'].sort(),
    )
  })

  test('the back is the front with a raised neckline', () => {
    const y = (piece: typeof front, id: string) => piece.outline.find((point) => point.id === id)!.y
    expect(y(back, 'neckC')).toBeGreaterThan(y(front, 'neckC'))
    expect(y(back, 'neckR')).toBe(y(front, 'neckR'))
    expect(runLength(back.outline, 'hemR', 'armR')).toBeCloseTo(runLength(front.outline, 'hemR', 'armR'), 0)
  })

  test('as wide as drawn, wrapped round the side', () => {
    const hemR = front.outline.find((point) => point.id === 'hemR')!
    // Drawn 252 mm from the centre line.
    expect(hemR.x).toBe(Math.round(252 * 1.1))
  })

  test('hangs from the shoulders: the shoulder point lands on the figure’s', () => {
    const shoulder = front.outline.find((point) => point.id === 'shR')!
    expect(shoulder.y + front.place.offset[1]).toBe(0)
  })

  test('the sleeve cap is eased into the armhole, its height from the armhole’s depth', () => {
    const sleeve = pieces.find((piece) => piece.id === 'sleeveR')!
    const cap = runLength(sleeve.outline, 'capR', 'capMid')
    const armhole = runLength(front.outline, 'armR', 'shR')
    expect(cap / armhole).toBeGreaterThan(1)
    expect(cap / armhole).toBeLessThan(1.06)
    const depth = front.outline.find((point) => point.id === 'shR')!.y - front.outline.find((point) => point.id === 'armR')!.y
    const capHeight = sleeve.outline.find((point) => point.id === 'capMid')!.y - sleeve.outline.find((point) => point.id === 'capR')!.y
    expect(capHeight).toBe(Math.round(depth * 0.35))
  })

  test('the shape ops act on it as on a template: a longer body, a lower neckline', () => {
    const longer = applyPatternOps({ pattern: tee.pattern, ops: [{ op: 'lengthen', mm: 60 }, { op: 'neckline', mm: 20 }, { op: 'widen', mm: 20 }] })
    expect(longer.ok).toBe(true)
  })
})

describe('making it wearable', () => {
  test('a body narrower than the figure is widened, and says by how much', () => {
    const sketch = example('sleeveless-top')
    // Pull the side in to 15 cm at the waist.
    sketch.points[6] = { x: 150, y: 1040, smooth: true }
    const result = ok(interpretSketch({ sketch }))
    expect(result.warnings.some((warning) => /widened the waist by \d+ mm/.test(warning))).toBe(true)
  })

  test('a tight armhole is lowered so the arm goes through', () => {
    const sketch = example('sleeveless-top')
    // The underarm 15 cm below the shoulder point.
    sketch.points[5] = { x: 192, y: 1290 }
    sketch.points[4] = { x: 158, y: 1370, smooth: true }
    const result = ok(interpretSketch({ sketch }))
    expect(result.warnings.find((warning) => warning.includes('armhole'))).toMatch(/lowered it by \d+ mm/)
  })

  test('a sleeve narrower than the arm gets a wider cuff', () => {
    const sketch = example('boxy-tee')
    // A cuff 6 cm across.
    sketch.points[5] = { x: 300, y: 1190 }
    sketch.points[6] = { x: 240, y: 1230 }
    const result = ok(interpretSketch({ sketch }))
    expect(result.warnings.join(' ')).toMatch(/widened the cuff/)
  })
})

describe('refusals', () => {
  test('an outline that crosses itself is refused, and says where', () => {
    const sketch = example('boxy-tee')
    // Up from the side, back across the sleeve.
    sketch.points.splice(8, 0, { x: 310, y: 1300 })
    const result = interpretSketch({ sketch })
    expect(result).toMatchObject({ ok: false, code: 'crosses-itself' })
    expect((result as { at?: unknown }).at).toBeDefined()
  })

  test('a shape with no width partway down is refused', () => {
    const sketch = example('a-line-dress')
    sketch.points[6] = { x: 2, y: 1040 }
    expect(interpretSketch({ sketch })).toMatchObject({ ok: false, code: 'touches-centre' })
  })

  test('a strapless outline is refused with a way forward', () => {
    const sketch: Sketch = {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1290 },
        { x: 190, y: 1290 },
        { x: 200, y: 900 },
        { x: 0, y: 900 },
      ],
    }
    const result = interpretSketch({ sketch })
    expect(result).toMatchObject({ ok: false, code: 'strapless' })
    expect((result as { message: string }).message).toMatch(/shoulders/)
  })

  test('a scribble is too small', () => {
    const sketch: Sketch = { v: 1, mirror: true, points: [{ x: 0, y: 1000 }, { x: 40, y: 1010 }, { x: 30, y: 960 }, { x: 0, y: 950 }] }
    expect(interpretSketch({ sketch })).toMatchObject({ ok: false, code: 'too-small' })
  })

  test('two points are not a garment', () => {
    expect(interpretSketch({ sketch: { v: 1, mirror: true, points: [{ x: 0, y: 1000 }, { x: 100, y: 900 }] } })).toMatchObject({
      ok: false,
      code: 'too-few-points',
    })
  })
})

describe('mirroring off', () => {
  test('an asymmetric hem and one long sleeve', () => {
    const right = example('boxy-tee').points
    const left = right.map((point) => ({ ...point }))
    // The left side's hem is 8 cm lower, its sleeve 12 cm longer.
    left[7] = { x: 252, y: 1000, smooth: true }
    left[8] = { x: 258, y: 710 }
    left[9] = { x: 0, y: 750 }
    left[4] = { x: 360, y: 1130 }
    left[5] = { x: 286, y: 1080 }
    const outline = [...right.slice(0, -1), ...left.slice(1).reverse().map((point) => ({ ...point, x: -point.x }))]
    const result = ok(interpretSketch({ sketch: { v: 1, mirror: false, points: outline } }))
    const pieces = expandPieces({ pattern: result.pattern })
    const sleeveR = pieces.find((piece) => piece.id === 'sleeveR')!
    const sleeveL = pieces.find((piece) => piece.id === 'sleeveL')!
    const length = (piece: typeof sleeveR) => Math.max(...piece.outline.map((point) => point.y))
    // The sketch's left half is the wearer's right arm.
    expect(length(sleeveR)).toBeGreaterThan(length(sleeveL) + 80)
    expect(result.pattern.pieces.find((piece) => piece.id === 'sleeveL')!.mirrorOf).toBeUndefined()
    expect(validateGeometry({ pattern: result.pattern })).toEqual([])
    expect(documentChecks(result).ok).toBe(true)
  })
})
