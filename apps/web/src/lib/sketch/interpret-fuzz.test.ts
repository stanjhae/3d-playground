import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { validateGeometry } from '../pattern/validate-geometry'
import { fuzzSketch, garbageSketch, mulberry32 } from './fuzz-sketches'
import { type Interpretation, interpretSketch } from './interpret'

/**
 * The interpreter on hundreds of random sketches: plausible garments
 * (`fuzz-sketches.ts`) and random points. It never throws; whatever it
 * makes passes every check a stored pattern must; whatever it refuses, it
 * says why in words.
 */

const PLAUSIBLE = 600
const GARBAGE = 400

function checkResult(result: Interpretation) {
  if (!result.ok) {
    expect(result.message.length).toBeGreaterThan(20)
    expect(result.message).not.toMatch(/undefined|NaN|\$\./)
    return
  }

  expect(validateGeometry({ pattern: result.pattern })).toEqual([])
  const document = { ...createEmptyCanonicalDocument({ templateId: result.template.id }), pattern: result.pattern }
  const checked = validateCanonicalDocument({ value: document })
  expect(checked.ok ? [] : checked.issues).toEqual([])

  for (const warning of result.warnings) {
    expect(warning).not.toMatch(/undefined|NaN/)
  }
}

describe('fuzzing the interpreter', () => {
  test(`${PLAUSIBLE} plausible sketches: sewable patterns or plain refusals, most of them patterns`, () => {
    const random = mulberry32(1)
    const codes = new Map<string, number>()
    let made = 0

    for (let i = 0; i < PLAUSIBLE; i += 1) {
      const sketch = fuzzSketch(random)
      const result = interpretSketch({ sketch })
      checkResult(result)

      if (result.ok) {
        made += 1
        // Deterministic: the same sketch again, the same pattern.
        if (i % 25 === 0) {
          expect(interpretSketch({ sketch: structuredClone(sketch) })).toEqual(result)
        }
      } else {
        codes.set(result.code, (codes.get(result.code) ?? 0) + 1)
      }
    }

    // Plausible sketches mostly work; the rest are refused for a reason, not a bug.
    expect(made / PLAUSIBLE, JSON.stringify(Object.fromEntries(codes))).toBeGreaterThan(0.85)
    expect(codes.get('unsewable') ?? 0).toBeLessThan(PLAUSIBLE * 0.03)
  })

  test('every garment family turns up', () => {
    const random = mulberry32(2)
    const families = new Set<string>()

    for (let i = 0; i < 300; i += 1) {
      const result = interpretSketch({ sketch: fuzzSketch(random) })

      if (result.ok) {
        families.add(result.family)
      }
    }

    expect([...families].sort()).toEqual(['dress-sleeved', 'dress-sleeveless', 'skirt', 'top-sleeved', 'top-sleeveless'])
  })

  test(`${GARBAGE} sketches of random points never throw`, () => {
    const random = mulberry32(3)

    for (let i = 0; i < GARBAGE; i += 1) {
      checkResult(interpretSketch({ sketch: garbageSketch(random) }))
    }
  })
})
