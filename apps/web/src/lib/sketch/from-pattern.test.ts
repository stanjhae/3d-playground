import { describe, expect, test } from 'vitest'

import { expandPieces } from '../pattern/mirror'
import { patternTemplateFor } from '../pattern/templates'
import { SKETCH_EXAMPLES } from './examples'
import { sketchFromPattern } from './from-pattern'
import { interpretSketch } from './interpret'

function front(pattern: Parameters<typeof expandPieces>[0]['pattern']) {
  return expandPieces({ pattern }).find((piece) => piece.place.anchor === 'front' || piece.place.anchor === 'hip-front')!
}

describe('a pattern back to a sketch', () => {
  test.each(SKETCH_EXAMPLES.map((entry) => [entry.id, entry]))('%s: sketch → pattern → sketch → much the same pattern', (_, entry) => {
    const first = interpretSketch({ sketch: entry.sketch })

    if (!first.ok) {
      throw new Error(first.message)
    }

    const again = sketchFromPattern({ pattern: first.pattern })
    expect(again?.mirror).toBe(true)
    const second = interpretSketch({ sketch: again! })

    if (!second.ok) {
      throw new Error(second.message)
    }

    expect(second.family).toBe(first.family)
    expect(second.template).toEqual(first.template)
    const [a, b] = [front(first.pattern), front(second.pattern)]

    for (const id of ['hemR', 'shR', 'armR', 'neckR', 'waistR']) {
      const [p, q] = [a.outline.find((point) => point.id === id), b.outline.find((point) => point.id === id)]
      expect(Boolean(p)).toBe(Boolean(q))

      if (p && q) {
        expect(Math.abs(p.x - q.x) + Math.abs(p.y - q.y)).toBeLessThan(8)
      }
    }

    const sleeve = (pattern: typeof first.pattern) => expandPieces({ pattern }).find((piece) => piece.id === 'sleeveR')
    const [s1, s2] = [sleeve(first.pattern), sleeve(second.pattern)]

    if (s1 && s2) {
      const length = (outline: { y: number }[]) => Math.max(...outline.map((point) => point.y))
      expect(Math.abs(length(s1.outline) - length(s2.outline))).toBeLessThan(10)
    }
  })

  test('the template tee can be redrawn as a sketch, and stays a tee', () => {
    const tee = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
    const sketch = sketchFromPattern({ pattern: tee.pattern })!
    const result = interpretSketch({ sketch, current: { id: 'tee-crew-short', version: 7 } })
    expect(result).toMatchObject({ ok: true, family: 'top-sleeved', template: { id: 'tee-crew-short', version: 7 } })
  })

  test('a dress sewn at the waist has no single front to draw', () => {
    const dress = patternTemplateFor({ templateId: 'dress', templateVersion: 1 })!
    expect(sketchFromPattern({ pattern: dress.pattern })).toBeNull()
  })
})

describe('redrawing a design in place', () => {
  const sleeveless = SKETCH_EXAMPLES.find((entry) => entry.id === 'sleeveless-top')!.sketch
  const tee = SKETCH_EXAMPLES.find((entry) => entry.id === 'boxy-tee')!.sketch

  test('a sleeveless top redrawn on a T-shirt stays on the T-shirt, at its version', () => {
    expect(interpretSketch({ sketch: sleeveless, current: { id: 'tee-crew-short', version: 5 } })).toMatchObject({
      ok: true,
      template: { id: 'tee-crew-short', version: 5 },
    })
  })

  test('sleeves don’t fit on the vest, so a sleeved top opens on the T-shirt', () => {
    expect(interpretSketch({ sketch: tee, current: { id: 'vest', version: 1 } })).toMatchObject({ ok: true, template: { id: 'tee-crew-short' } })
  })

  // Client, 18 Dec: once there is a garment, its kind holds whatever the length (`interpret.test.ts`, "a top stays a top").
  test('a top-length outline drawn over a dress is a short dress, in place', () => {
    expect(interpretSketch({ sketch: tee, current: { id: 'dress', version: 1 } })).toMatchObject({ ok: true, family: 'dress-sleeved', template: { id: 'dress' } })
  })
})
