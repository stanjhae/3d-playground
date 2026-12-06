import { describe, expect, test } from 'vitest'

import { type CanonicalPattern, checkPattern } from '../pattern/pattern-document'
import { DEFAULT_COLLAR, addButtonSomewhere, addPocket, setCollar, trimIssues } from '../pattern/trims'
import { validateGeometry } from '../pattern/validate-geometry'
import { currentTemplateFor } from '../template-manifest'
import { carryTrims, droppedTrimsText } from './carry-trims'
import { SKETCH_EXAMPLES } from './examples'
import { interpretSketch } from './interpret'
import type { Sketch } from './sketch'

/** Shape problems checkPattern reports for the pattern on its own template. */
function shapeIssues(pattern: CanonicalPattern) {
  const issues: string[] = []
  const panels = Object.keys(currentTemplateFor({ templateId: pattern.basis.templateId }).regions)
  checkPattern({ value: pattern, path: '$.pattern', panels, templateId: pattern.basis.templateId, report: (path, message) => issues.push(`${path}: ${message}`) })
  return issues
}

function made(sketch: Sketch) {
  const result = interpretSketch({ sketch })

  if (!result.ok) {
    throw new Error(result.message)
  }

  return result.pattern
}

const tee = SKETCH_EXAMPLES.find((example) => example.id === 'boxy-tee')!.sketch

function trimmed() {
  const pocket = addPocket({ pattern: made(tee), pieceId: 'front' })
  if (!pocket.ok) throw new Error(pocket.message)
  const button = addButtonSomewhere({ pattern: pocket.pattern, pieceId: 'front' })
  if (!button.ok) throw new Error(button.message)
  return setCollar({ pattern: button.pattern, collar: DEFAULT_COLLAR })
}

describe('redrawing keeps the trims that still fit', () => {
  test('a pattern without trims is left as it is', () => {
    const to = made(tee)
    expect(carryTrims({ from: made(tee), to })).toEqual({ pattern: to, dropped: [] })
    expect(carryTrims({ from: null, to }).pattern).toBe(to)
  })

  test('the same outline keeps every trim, and the pattern still validates', () => {
    const from = trimmed()
    const { pattern, dropped } = carryTrims({ from, to: made(tee) })
    expect(dropped).toEqual([])
    expect(pattern.trims).toEqual(from.trims)
    expect(shapeIssues(pattern)).toEqual([])
    expect(validateGeometry({ pattern })).toEqual([])
  })

  test('a much shorter top drops what no longer fits, and says so', () => {
    const from = trimmed()
    const cropped: Sketch = { ...tee, points: tee.points.map((point) => (point.y <= 1000 ? { ...point, y: point.y + 150 } : point)) }
    const { pattern, dropped } = carryTrims({ from, to: made(cropped) })
    expect(trimIssues({ pattern })).toEqual([])
    expect(shapeIssues(pattern)).toEqual([])
    expect(pattern.trims?.collar).toEqual(DEFAULT_COLLAR)

    for (const pocket of from.trims?.pockets ?? []) {
      const kept = pattern.trims?.pockets?.some((entry) => entry.id === pocket.id)
      expect(kept || dropped.includes('a pocket')).toBe(true)
    }
  })

  test('trims on a piece the new pattern hasn’t got are dropped', () => {
    const from = trimmed()
    const skirt = made(SKETCH_EXAMPLES.find((example) => example.id === 'flared-skirt')!.sketch)
    const { pattern, dropped } = carryTrims({ from, to: skirt })
    expect(pattern.trims?.pockets ?? []).toEqual([])
    expect(dropped).toContain('a pocket')
    expect(trimIssues({ pattern })).toEqual([])
  })

  test('in a sentence', () => {
    expect(droppedTrimsText([])).toBeNull()
    expect(droppedTrimsText(['a pocket'])).toBe('A pocket didn’t fit the new outline, so it was taken off.')
    expect(droppedTrimsText(['a pocket', 'a button', 'a button', 'the collar'])).toBe(
      'A pocket, 2 buttons and the collar didn’t fit the new outline, so they were taken off.',
    )
  })
})
