import { describe, expect, test } from 'vitest'

import { patternDxf } from '../export/pattern-dxf'
import { exportPieces } from '../export/pattern-pieces'
import { patternSvg } from '../export/pattern-svg'
import { checkPattern } from '../pattern/pattern-document'
import type { CanonicalPattern, PatternSeam, PatternSeamSide } from '../pattern/pattern-document'
import { PATTERN_TEMPLATE_KEYS, patternTemplateFor } from '../pattern/templates'
import { validateGeometry } from '../pattern/validate-geometry'
import { assemblePattern, sidedLabel } from './assemble'
import { suggestSeams, withSeams } from './auto-sew'
import { readPatternFile } from './read-pattern'
import { suggestRoles } from './roles'

function newest() {
  const newest = new Map<string, number>()

  for (const key of PATTERN_TEMPLATE_KEYS) {
    const [id, version] = key.split('@') as [string, string]
    newest.set(id, Math.max(newest.get(id) ?? 0, Number(version)))
  }

  return [...newest].map(([templateId, templateVersion]) => ({ name: `${templateId}@${templateVersion}`, pattern: patternTemplateFor({ templateId, templateVersion })!.pattern }))
}

/** A seam as its two sides, each "piece label:from index-to index" on the piece's drawn source, either way round. */
function seamKey({ pattern, seam }: { pattern: CanonicalPattern; seam: PatternSeam }) {
  const side = (s: PatternSeamSide) => {
    const piece = pattern.pieces.find((entry) => entry.id === s.piece)!
    const source = piece.mirrorOf ? pattern.pieces.find((entry) => entry.id === piece.mirrorOf)! : piece
    const index = (id: string) => source.outline!.findIndex((point) => point.id === id)
    return `${piece.label}:${index(s.from)}-${index(s.to)}`
  }

  return [side(seam.a), side(seam.b)].sort().join(' + ')
}

function importBack({ pattern, kind }: { pattern: CanonicalPattern; kind: 'dxf' | 'svg' }) {
  const pieces = exportPieces({ pattern })
  const text = kind === 'dxf' ? patternDxf({ pieces, title: 'x' }) : patternSvg({ pieces, title: 'x' })
  const read = readPatternFile({ name: `x.${kind}`, text })

  if (!read.ok) throw new Error(read.message)

  const roles = suggestRoles(read.pattern)
  const assembled = assemblePattern({ imported: read.pattern, roles, base: pattern })

  if (!assembled.ok) throw new Error(assembled.message)

  const seams = suggestSeams({ assembled: assembled.assembled })
  return { roles, assembled: assembled.assembled, seams, sewn: withSeams({ assembled: assembled.assembled, seams: seams.map((entry) => entry.seam) }) }
}

describe('roles', () => {
  test('the tee: front, back and a pair of sleeves, by name', () => {
    const { pattern } = newest()[0]!
    const { roles } = importBack({ pattern, kind: 'dxf' })
    expect(roles).toEqual({ front: 'front', back: 'back', rightSleeve: 'sleeve', leftSleeve: 'sleeve' })
  })

  test('without names, from shape: the deeper neckline is the front, the mirrored pair sleeves', () => {
    const { pattern } = newest()[0]!
    const renamed = { ...pattern, pieces: pattern.pieces.map((piece, index) => ({ ...piece, label: `Piece ${String.fromCharCode(65 + index)}` })) }
    const read = readPatternFile({ name: 'x.svg', text: patternSvg({ pieces: exportPieces({ pattern: renamed }), title: 'x' }) })

    if (!read.ok) throw new Error(read.message)

    // Unnamed, the sleeves are only a mirror pair by shape if the file says one is flipped.
    const roles = suggestRoles(read.pattern)
    expect(read.pattern.pieces.map((piece) => roles[piece.key])).toEqual(['front', 'back', 'sleeve', 'sleeve'])
  })
})

describe('auto-sew our own exports', () => {
  for (const { name, pattern } of newest()) {
    for (const kind of ['dxf', 'svg'] as const) {
      test(`${name} (${kind}): the template's seams, and a pattern that can be sewn`, () => {
        const { sewn, assembled } = importBack({ pattern, kind })
        const report: string[] = []
        checkPattern({ value: sewn, path: 'pattern', panels: [...new Set(pattern.pieces.map((piece) => piece.panel))], templateId: pattern.basis.templateId, report: (path, message) => report.push(`${path}: ${message}`) })
        expect(report).toEqual([])
        expect(validateGeometry({ pattern: sewn })).toEqual([])
        expect(sewn.seams.map((seam) => seamKey({ pattern: sewn, seam })).sort()).toEqual(pattern.seams.filter((seam) => !seam.chain).map((seam) => seamKey({ pattern, seam })).sort())
        expect(Object.keys(assembled.roles)).toHaveLength(pattern.pieces.length)
        // A skirt's or trousers' waist is named as the template names it, so the drape holds it up.
        const indexOf = (piece: { outline?: readonly { id: string }[] }, id: string) => piece.outline!.findIndex((point) => point.id === id)
        pattern.pieces.forEach((piece, index) => {
          const waist = piece.roles?.waist
          const lower = piece.place.anchor.startsWith('hip-') || piece.place.anchor.startsWith('leg-')

          if (lower && waist?.length === 2 && piece.outline) {
            const imported = sewn.pieces[index]!
            expect(imported.roles?.waist?.map((id) => indexOf(imported, id))).toEqual(waist.map((id) => indexOf(piece, id)))
          }
        })
      })
    }
  }
})

describe('names', () => {
  test('a sided label keeps a name in capitals, and reads on in lower case after a capitalised one', () => {
    expect(sidedLabel('SLEEVE', 'right')).toBe('Right SLEEVE')
    expect(sidedLabel('Sleeve', 'left')).toBe('Left sleeve')
    expect(sidedLabel('sleeve', 'right')).toBe('Right sleeve')
    expect(sidedLabel('Left cuff', 'right')).toBe('Left cuff')
  })

  test('once roles are known, seams name the edges a pattern maker would: shoulder, side seam, armhole, cap, underarm', () => {
    const { pattern } = newest()[0]!
    const { seams } = importBack({ pattern, kind: 'dxf' })
    const labels = seams.map((entry) => entry.label)
    expect(labels).toContain('Front (left shoulder) to Back (right shoulder)')
    expect(labels).toContain('Front (left side seam) to Back (right side seam)')
    expect(labels.some((label) => /^Front \((left|right) armhole\) to (Left|Right) sleeve \(cap, (left|right) half\)$/.test(label))).toBe(true)
    expect(labels).toContain('Right sleeve, closed')
    expect(labels.join(' ')).not.toMatch(/\b(top|bottom|edge)\)/)
  })
})
