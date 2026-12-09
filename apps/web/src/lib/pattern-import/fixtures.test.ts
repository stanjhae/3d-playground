import { describe, expect, test } from 'vitest'

import { checkPattern } from '../pattern/pattern-document'
import type { CanonicalPattern } from '../pattern/pattern-document'
import { patternTemplateFor } from '../pattern/templates'
import { validateGeometry } from '../pattern/validate-geometry'
import { assemblePattern } from './assemble'
import { suggestSeams, withSeams } from './auto-sew'
import freesewingTank from './fixtures/freesewing-tank.svg?raw'
import seamlySkirt from './fixtures/seamly2d-skirt.dxf?raw'
import { readPatternFile } from './read-pattern'
import { suggestRoles } from './roles'

/**
 * Files from other pattern tools. The fixtures are drawn for these tests
 * (see `fixtures/README.md`) in the layouts Seamly2D's AAMA DXF export and
 * FreeSewing's SVG export write, so they carry no one else's pattern.
 */

function sewn({ text, name, base }: { text: string; name: string; base: CanonicalPattern }) {
  const read = readPatternFile({ name, text })

  if (!read.ok) throw new Error(read.message)

  const roles = suggestRoles(read.pattern)
  const assembled = assemblePattern({ imported: read.pattern, roles, base })

  if (!assembled.ok) throw new Error(assembled.message)

  const seams = suggestSeams({ assembled: assembled.assembled })
  const pattern = withSeams({ assembled: assembled.assembled, seams: seams.map((entry) => entry.seam) })
  const report: string[] = []
  checkPattern({ value: pattern, path: 'pattern', panels: [...new Set(base.pieces.map((piece) => piece.panel))], templateId: base.basis.templateId, report: (path, message) => report.push(`${path}: ${message}`) })
  return { read: read.pattern, roles, seams, pattern, report }
}

const label = (pattern: CanonicalPattern, id: string) => pattern.pieces.find((piece) => piece.id === id)!.label

describe('a Seamly2D-style AAMA DXF, in inches', () => {
  const base = patternTemplateFor({ templateId: 'dress', templateVersion: 1 })!.pattern
  const { read, roles, seams, pattern, report } = sewn({ text: seamlySkirt, name: 'skirt.dxf', base })

  test('reads both pieces, named, in millimetres', () => {
    expect(read.kind).toBe('dxf')
    expect(read.pieces.map((piece) => piece.name)).toEqual(['Skirt front', 'Skirt back'])
    // The sew line: 560 mm across the hem, 600 mm from hem to waist.
    for (const piece of read.pieces) {
      expect(piece.widthMm).toBeCloseTo(560, 0)
      expect(piece.heightMm).toBeCloseTo(600, 0)
      expect(piece.material).toBe('woven')
      expect(piece.quantity).toBe(1)
      expect(piece.outline.length).toBeLessThanOrEqual(64)
    }
    expect(read.pieces[0]!.notchIds).toHaveLength(2)
  })

  test('a skirt front and back, sewn at the sides', () => {
    expect(roles).toEqual({ skirtFront: 'lower-front', skirtBack: 'lower-back' })
    expect(seams).toHaveLength(2)
    expect(seams.every((entry) => entry.seam.kind === 'sew' && Math.abs(entry.lengthsMm[0] - entry.lengthsMm[1]) <= 1)).toBe(true)
    expect(seams.map((entry) => [label(pattern, entry.seam.a.piece), label(pattern, entry.seam.b.piece)])).toEqual([
      ['Skirt front', 'Skirt back'],
      ['Skirt front', 'Skirt back'],
    ])
    expect(report).toEqual([])
    expect(validateGeometry({ pattern })).toEqual([])
  })

  test('each waist is one edge, named, so the drape holds the skirt up', () => {
    for (const piece of pattern.pieces) {
      expect(piece.roles?.waist).toEqual(['p4', 'p5'])
      expect(piece.roles?.hem).toEqual(['p1', 'p2'])
    }
  })
})

describe('a FreeSewing-style SVG', () => {
  const base = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern
  const { read, roles, seams, pattern, report } = sewn({ text: freesewingTank, name: 'tank.svg', base })

  test('reads its curves exactly, inside the allowance', () => {
    expect(read.kind).toBe('svg')
    expect(read.pieces.map((piece) => piece.name)).toEqual(['Front', 'Back'])

    for (const piece of read.pieces) {
      // The Bézier sew line comes back as drawn: 9 points, 480 wide, 590 tall.
      expect(piece.exact).toBe(true)
      expect(piece.outline).toHaveLength(9)
      expect(piece.widthMm).toBeCloseTo(480, 0)
      expect(piece.heightMm).toBeCloseTo(590, 0)
      expect(piece.notchIds).toHaveLength(2)
    }
  })

  test('a front and back, sewn at the sides and shoulders', () => {
    expect(roles).toEqual({ front: 'front', back: 'back' })
    expect(seams).toHaveLength(4)
    expect(report).toEqual([])
    expect(validateGeometry({ pattern })).toEqual([])
  })
})

test('too big or not a pattern: a plain message', () => {
  const empty = readPatternFile({ name: 'x.svg', text: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' })
  expect(empty.ok).toBe(false)
  const wrong = readPatternFile({ name: 'x.pdf', text: '%PDF-1.4' })
  expect(wrong.ok).toBe(false)
})
