import { describe, expect, test } from 'vitest'

import { patternDxf } from '../export/pattern-dxf'
import { exportGradedPieces, exportPieces } from '../export/pattern-pieces'
import { patternSvg } from '../export/pattern-svg'
import { flattenOutline } from '../pattern/bezier'
import { expandPieces } from '../pattern/mirror'
import type { CanonicalPattern, PatternPoint } from '../pattern/pattern-document'
import { PATTERN_TEMPLATE_KEYS, patternTemplateFor } from '../pattern/templates'
import { readPatternFile } from './read-pattern'

/**
 * Our own downloads come back as the pieces they were made from. A DXF
 * keeps each piece's frame, so its points are equal; an SVG lays pieces
 * out on a page, so they're equal once moved back. Point ids aren't in
 * either file; points are compared in order, with "smooth" meaning what
 * the exporters mean by it (a point drawn smooth, or with handles in line).
 */

type Shape = { x: number; y: number; hi?: [number, number]; ho?: [number, number]; smooth: boolean }

function smoothAt(point: PatternPoint) {
  if (point.k === 's') {
    return true
  }

  if (!point.hi || !point.ho) {
    return false
  }

  const cross = point.hi[0] * point.ho[1] - point.hi[1] * point.ho[0]
  return point.hi[0] * point.ho[0] + point.hi[1] * point.ho[1] < 0 && Math.abs(cross) <= 0.02 * Math.hypot(...point.hi) * Math.hypot(...point.ho)
}

/** The outline as shapes, moved so its first point is at (0, 0) when `relative`. Smooth only where it has handles: a file can't say. */
function shapes(outline: readonly PatternPoint[], { relative, keepSmooth }: { relative: boolean; keepSmooth: boolean }): Shape[] {
  const [ox, oy] = relative ? [outline[0]!.x, outline[0]!.y] : [0, 0]
  return outline.map((point) => ({
    x: point.x - ox + 0,
    y: point.y - oy + 0,
    ...(point.hi ? { hi: [point.hi[0] + 0, point.hi[1] + 0] } : {}),
    ...(point.ho ? { ho: [point.ho[0] + 0, point.ho[1] + 0] } : {}),
    smooth: keepSmooth ? smoothAt(point) : Boolean(point.hi && point.ho && smoothAt(point)),
  }))
}

function newestTemplates() {
  const newest = new Map<string, number>()

  for (const key of PATTERN_TEMPLATE_KEYS) {
    const [id, version] = key.split('@') as [string, string]
    newest.set(id, Math.max(newest.get(id) ?? 0, Number(version)))
  }

  return [...newest].map(([templateId, templateVersion]) => ({ name: `${templateId}@${templateVersion}`, pattern: patternTemplateFor({ templateId, templateVersion })!.pattern }))
}

function drawnPieces(pattern: CanonicalPattern) {
  return expandPieces({ pattern })
}

describe('round trip of our own exports', () => {
  for (const { name, pattern } of newestTemplates()) {
    test(`${name}: DXF gives the same pieces, in the same frames`, () => {
      const dxf = patternDxf({ pieces: exportPieces({ pattern }), title: name })
      const read = readPatternFile({ name: `${name}.dxf`, text: dxf })
      expect(read.ok).toBe(true)

      if (!read.ok) return

      const original = drawnPieces(pattern)
      expect(read.pattern.pieces.map((piece) => piece.name)).toEqual(original.map((piece) => piece.label))
      read.pattern.pieces.forEach((piece, index) => {
        const source = original[index]!
        expect(piece.exact).toBe(true)
        // DXF marks turn and curve points, so a point drawn smooth comes back smooth.
        expect(shapes(piece.outline, { relative: false, keepSmooth: true })).toEqual(shapes(source.outline, { relative: false, keepSmooth: true }))
        expect(piece.holes.length).toBe(source.holes?.length ?? 0)
      })
      // Mirrors come back as mirrors.
      const mirrored = original.filter((piece) => piece.mirrored).map((piece) => piece.label)
      expect(Object.keys(read.pattern.mirrors).map((key) => read.pattern.pieces.find((piece) => piece.key === key)!.name)).toEqual(mirrored)
    })

    test(`${name}: SVG gives the same pieces`, () => {
      const svg = patternSvg({ pieces: exportPieces({ pattern }), title: name })
      const read = readPatternFile({ name: `${name}.svg`, text: svg })
      expect(read.ok).toBe(true)

      if (!read.ok) return

      const original = drawnPieces(pattern)
      expect(read.pattern.pieces.map((piece) => piece.name)).toEqual(original.map((piece) => piece.label))
      read.pattern.pieces.forEach((piece, index) => {
        const source = original[index]!
        expect(shapes(piece.outline, { relative: true, keepSmooth: false })).toEqual(shapes(source.outline, { relative: true, keepSmooth: false }))
      })
    })
  }

  test('a graded DXF gives the sample size', () => {
    const { pattern } = newestTemplates()[0]!
    const dxf = patternDxf({ sizes: exportGradedPieces({ pattern }), sampleSize: 'M', title: 'Graded' })
    const read = readPatternFile({ name: 'graded.dxf', text: dxf })
    expect(read.ok && read.pattern.pieces.length).toBe(drawnPieces(pattern).length)
    expect(read.ok && read.pattern.notes.join(' ')).toContain('took the M size')
  })

  test("seam-end notches land on their points; balance notches add none", () => {
    const { pattern } = newestTemplates()[0]!
    const exported = exportPieces({ pattern })
    const read = readPatternFile({ name: 'tee.dxf', text: patternDxf({ pieces: exported, title: 'Tee' }) })

    if (!read.ok) throw new Error(read.message)

    for (const index of [0, 1, 2]) {
      const piece = read.pattern.pieces[index]!
      const source = drawnPieces(pattern)[index]!
      // Balance notches round the armhole and cap: one each side of the front, two each side of the back, three on a sleeve (one front, two back).
      expect(exported[index]!.notches.filter((notch) => notch.balance)).toHaveLength([2, 4, 3][index]!)
      const ends = exported[index]!.notches.filter((notch) => !notch.balance).map((notch) => notch.at)
      const expected = source.outline.flatMap((point, at) => (ends.some(([x, y]) => Math.hypot(x - point.x, y - point.y) < 1e-6) ? [`p${at + 1}`] : []))
      expect(expected).toHaveLength(ends.length)
      expect([...piece.notchIds].sort()).toEqual(expected.sort())
      expect(piece.outline).toHaveLength(source.outline.length)
    }
  })

  test('flattened outlines agree to a hundredth of a millimetre', () => {
    const { pattern } = newestTemplates()[0]!
    const read = readPatternFile({ name: 'tee.dxf', text: patternDxf({ pieces: exportPieces({ pattern }), title: 'Tee' }) })

    if (!read.ok) throw new Error(read.message)

    const a = flattenOutline({ outline: read.pattern.pieces[0]!.outline }).points
    const b = flattenOutline({ outline: drawnPieces(pattern)[0]!.outline }).points
    expect(a.length).toBe(b.length)
    a.forEach((point, index) => {
      expect(point[0]).toBeCloseTo(b[index]![0], 2)
      expect(point[1]).toBeCloseTo(b[index]![1], 2)
    })
  })
})
