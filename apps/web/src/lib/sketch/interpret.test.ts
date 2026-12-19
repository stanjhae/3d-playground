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
    expect(read['straight-trousers']).toMatchObject({ family: 'trousers', garmentId: 'trousers', template: { id: 'trousers' } })
    expect(read['shorts']).toMatchObject({ family: 'shorts', garmentId: 'trousers', template: { id: 'trousers' } })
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

describe('trousers and shorts', () => {
  const legs = ok(interpretSketch({ sketch: example('straight-trousers') }))
  const front = legs.pattern.pieces.find((piece) => piece.id === 'trouserFront')!

  test('a front and a back across both legs, sewn up the outside and inside legs as the family sews them', () => {
    expect(legs.pattern.pieces.map((piece) => piece.id)).toEqual(['trouserFront', 'trouserBack'])
    expect(legs.pattern.seams.map((seam) => seam.id).sort()).toEqual(['inseamL', 'inseamR', 'outseamL', 'outseamR'])
    expect(front.roles?.hem?.[0]).toBe('cuffLo')
    expect(front.roles?.hem?.at(-1)).toBe('cuffRo')

    for (const seam of legs.pattern.seams) {
      const a = legs.pattern.pieces.find((piece) => piece.id === seam.a.piece)!.outline!
      const b = legs.pattern.pieces.find((piece) => piece.id === seam.b.piece)!.outline!
      expect(Math.abs(runLength(a, seam.a.from, seam.a.to) - runLength(b, seam.b.from, seam.b.to))).toBeLessThan(1)
    }
  })

  test('a leg drawn as wide as it looks goes half round the leg on each piece', () => {
    const at = (id: string) => front.outline!.find((point) => point.id === id)!
    const drawn = 182 - 46
    expect(at('cuffRo').x - at('cuffRi').x).toBeCloseTo((drawn * Math.PI) / 2, -1)
  })

  test('a leg too narrow for the body is widened, and a crotch drawn too high comes down, saying so', () => {
    const sketch = example('straight-trousers')
    sketch.points[4] = { x: 100, y: 100 }
    sketch.points[5] = { x: 50, y: 100 }
    sketch.points[7] = { x: 0, y: 820 }
    const result = ok(interpretSketch({ sketch }))
    expect(result.warnings.join(' ')).toMatch(/widened each by \d+ mm at the hem/)
    expect(result.warnings.join(' ')).toMatch(/lowered the crotch by 60 mm/)
    expect(validateGeometry({ pattern: result.pattern })).toEqual([])
  })

  test('drawn unmirrored, each leg keeps its own length', () => {
    const right = example('straight-trousers').points
    const left = right.map((point) => ({ ...point }))
    // The left leg cut off above the knee.
    left[3] = { x: 206, y: 740, smooth: true }
    left[4] = { x: 200, y: 600 }
    left[5] = { x: 60, y: 600 }
    left[6] = { x: 40, y: 680, smooth: true }
    const outline = [...right.slice(0, -1), ...left.slice(1).reverse().map((point) => ({ ...point, x: -point.x }))]
    const result = ok(interpretSketch({ sketch: { v: 1, mirror: false, points: outline } }))
    const piece = result.pattern.pieces.find((entry) => entry.id === 'trouserFront')!
    const y = (id: string) => piece.outline!.find((point) => point.id === id)!.y
    expect(y('cuffLo') - y('cuffRo')).toBeGreaterThan(400)
    expect(documentChecks(result).ok).toBe(true)
  })

  test('one leg and one skirt side is refused', () => {
    const right = example('straight-trousers').points
    const left = example('flared-skirt').points
    const outline = [...right.slice(0, -1), ...left.slice(1).reverse().map((point) => ({ ...point, x: -point.x }))]
    expect(interpretSketch({ sketch: { v: 1, mirror: false, points: outline } })).toMatchObject({ ok: false, code: 'side-unclear' })
  })
})

describe('a top stays a top (client, 18 Dec: a long T-shirt opened as a new dress)', () => {
  /** The boxy tee with its hem dropped to `hemY`, mm up from the floor. */
  function longTee(hemY: number): Sketch {
    const sketch = example('boxy-tee')
    sketch.points[8] = { ...sketch.points[8]!, x: 300, y: hemY }
    sketch.points[9] = { ...sketch.points[9]!, y: hemY }
    return sketch
  }

  const tee = { id: 'tee-crew-short', version: 7 }

  test('with no garment yet, the hem decides: past mid-thigh is a dress', () => {
    const result = ok(interpretSketch({ sketch: longTee(520) }))
    expect(result.family).toBe('dress-sleeved')
    expect(result.template.id).toBe('dress')
  })

  test.each([800, 650, 520, 400])('redrawn on a T-shirt with the hem at %i mm, it stays a T-shirt, in place, and sews', (hemY) => {
    const result = ok(interpretSketch({ sketch: longTee(hemY), current: tee }))
    expect(result.family).toBe('top-sleeved')
    expect(result.template).toEqual(tee)
    expect(validateGeometry({ pattern: result.pattern })).toEqual([])
    expect(documentChecks(result).ok).toBe(true)
  })

  test('a long tee is as long as drawn: its front is taller the lower the hem', () => {
    const height = (hemY: number) => {
      const front = ok(interpretSketch({ sketch: longTee(hemY), current: tee })).pattern.pieces.find((piece) => piece.id === 'front')!
      const ys = front.outline!.map((point) => point.y)
      return Math.max(...ys) - Math.min(...ys)
    }
    expect(height(520)).toBeGreaterThan(height(790) + 200)
  })

  test('a crop top or a vest drawn long stays a top too', () => {
    const crop = ok(interpretSketch({ sketch: longTee(560), current: { id: 'crop', version: 1 } }))
    expect(crop.family).toBe('top-sleeved')
    expect(crop.template.id).toBe('crop')

    const sleeveless = example('sleeveless-top')
    sleeveless.points[7] = { ...sleeveless.points[7]!, x: 280, y: 520 }
    sleeveless.points[8] = { ...sleeveless.points[8]!, y: 520 }
    const vest = ok(interpretSketch({ sketch: sleeveless, current: { id: 'vest', version: 1 } }))
    expect(vest.family).toBe('top-sleeveless')
    expect(vest.template.id).toBe('vest')
  })

  test.each([1, 2])('a zip jacket (coat@%i) drawn long is a top, never a dress', (version) => {
    expect(ok(interpretSketch({ sketch: longTee(560), current: { id: 'coat', version } })).family).toBe('top-sleeved')
  })

  test('a dress drawn short stays a dress', () => {
    const result = ok(interpretSketch({ sketch: example('boxy-tee'), current: { id: 'dress', version: 1 } }))
    expect(result.family).toBe('dress-sleeved')
    expect(result.template.id).toBe('dress')
  })

  test('a garment the outline can’t be (a skirt drawn over a T-shirt) still reads as what it is', () => {
    const result = ok(interpretSketch({ sketch: example('flared-skirt'), current: tee }))
    expect(result.family).toBe('skirt')
    expect(result.template.id).not.toBe('tee-crew-short')
  })
})
