import { describe, expect, test } from 'vitest'

import { fixtureTeePattern } from '../pattern/pattern-fixtures'
import { DXF_LAYERS, dxfBlockName, patternDxf } from './pattern-dxf'
import { SEAM_ALLOWANCE_MM, exportPieces } from './pattern-pieces'
import { SVG_GAP_MM, patternSvg, placePiecesInRow } from './pattern-svg'

const pieces = exportPieces({ pattern: fixtureTeePattern() })

describe('pattern SVG', () => {
  const svg = patternSvg({ pieces, title: 'Summer <Tee> & co' })

  test('is true size: millimetre width and height, one user unit per millimetre', () => {
    const root = /<svg [^>]*width="([\d.]+)mm" height="([\d.]+)mm" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!
    expect(root).not.toBeNull()
    expect(root[1]).toBe(root[3])
    expect(root[2]).toBe(root[4])
    const { width, height } = placePiecesInRow({ pieces })
    expect(Number(root[1])).toBeCloseTo(width, 1)
    expect(Number(root[2])).toBeCloseTo(height, 1)
    // Four pieces, their gaps and the margins.
    expect(width).toBeCloseTo(pieces.reduce((sum, piece) => sum + piece.widthMm, 0) + 3 * SVG_GAP_MM + 40, 6)
  })

  test('draws each piece with a cut line, a sew line, notches, a grain line and its seams', () => {
    for (const piece of pieces) {
      const group = new RegExp(`<g id="piece-${piece.id}"[^]*?</g></g>`).exec(svg)?.[0] ?? ''
      expect(group).toContain('class="cut"')
      expect(group).toContain('class="sew"')
      expect(group).toContain('class="grain"')
      expect((group.match(/<line x1/g) ?? []).length).toBe(piece.notches.length)

      for (const seam of piece.seams) {
        expect(group).toContain(`data-seam="${seam.seamId}"`)
      }
    }

    expect(svg).toContain(`${SEAM_ALLOWANCE_MM} mm inside`)
  })

  test('a piece keeps its size on the page, flipped so y runs down', () => {
    const front = pieces[0]!
    const { placed } = placePiecesInRow({ pieces })
    const path = /<g id="piece-front"[^]*?<path class="cut" d="([^"]+)"/.exec(svg)![1]!
    const points = [...path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])])
    const xs = points.map(([x]) => x!)
    const ys = points.map(([, y]) => y!)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(front.widthMm, 1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(front.heightMm, 1)
    // The hem (lowest y in the piece) is lowest on the page.
    expect(Math.max(...ys)).toBeCloseTo(placed[0]!.y - front.bounds.minY, 1)
  })

  test('escapes the title', () => {
    expect(svg).toContain('Summer &#60;Tee&#62; &#38; co')
    expect(svg).not.toContain('<Tee>')
  })
})

/** A DXF as its group-code pairs. */
function pairs(dxf: string) {
  const lines = dxf.split('\r\n')
  expect(lines.pop()).toBe('')
  expect(lines.length % 2).toBe(0)
  const out: [number, string][] = []

  for (let i = 0; i < lines.length; i += 2) {
    out.push([Number(lines[i]), lines[i + 1]!])
  }

  return out
}

describe('pattern DXF', () => {
  const dxf = patternDxf({ pieces, title: 'Café tee' })
  const codes = pairs(dxf)

  test('is R12 in millimetres, sections closed, ending in EOF', () => {
    expect(codes[0]).toEqual([0, 'SECTION'])
    expect(codes.at(-1)).toEqual([0, 'EOF'])
    const at = codes.findIndex(([code, value]) => code === 9 && value === '$INSUNITS')
    expect(codes[at + 1]).toEqual([70, '4'])
    expect(codes.filter(([code, value]) => code === 0 && value === 'SECTION')).toHaveLength(4)
    expect(codes.filter(([code, value]) => code === 0 && value === 'ENDSEC')).toHaveLength(4)
    expect(dxf).toContain('Units: METRIC')
    // DXF text is ASCII: the accent goes.
    expect(dxf).toContain('Style Name: Cafe tee')
  })

  test('has a block per piece, inserted once, with its cut and sew lines on AAMA layers 1 and 14', () => {
    const blocks = codes.flatMap(([code, value], index) => (code === 0 && value === 'BLOCK' ? [codes[index + 2]![1]] : []))
    expect(blocks).toEqual(pieces.map((piece) => dxfBlockName(piece.id)))
    const inserts = codes.filter(([code, value]) => code === 0 && value === 'INSERT')
    expect(inserts).toHaveLength(pieces.length)

    // The first block's first polyline is the front's cut line, vertex for vertex.
    const start = codes.findIndex(([code, value]) => code === 0 && value === 'POLYLINE')
    expect(codes[start + 1]).toEqual([8, DXF_LAYERS.cut])
    const vertices: number[][] = []

    for (let i = start; codes[i]![1] !== 'SEQEND'; i += 1) {
      if (codes[i]![0] === 0 && codes[i]![1] === 'VERTEX') {
        vertices.push([Number(codes[i + 2]![1]), Number(codes[i + 3]![1])])
      }
    }

    expect(vertices).toHaveLength(pieces[0]!.cutLine.length)
    vertices.forEach(([x, y], index) => {
      expect(x).toBeCloseTo(pieces[0]!.cutLine[index]![0], 2)
      expect(y).toBeCloseTo(pieces[0]!.cutLine[index]![1], 2)
    })
    const sewAt = codes.findIndex(([code, value], index) => index > start && code === 0 && value === 'POLYLINE')
    expect(codes[sewAt + 1]).toEqual([8, DXF_LAYERS.sew])
  })

  test('cuts notches in from the cut line, the allowance deep; marks a grain line and the piece notes', () => {
    // Notches are short lines now, not points (graded export): a cutter reads a line as a notch to cut.
    const notches = codes.flatMap(([code, value], index) => (code === 0 && value === 'LINE' && codes[index + 1]![1] === DXF_LAYERS.notch ? [index] : []))
    expect(notches).toHaveLength(pieces.reduce((sum, piece) => sum + piece.notches.length, 0))
    expect(codes.some(([code, value], index) => code === 0 && value === 'POINT' && codes[index + 1]![1] === DXF_LAYERS.notch)).toBe(false)
    const [x1, y1, x2, y2] = [2, 3, 5, 6].map((offset) => Number(codes[notches[0]! + offset]![1]))
    expect(Math.hypot(x2! - x1!, y2! - y1!)).toBeCloseTo(SEAM_ALLOWANCE_MM, 2)
    const first = pieces[0]!.notches[0]!
    expect([x2, y2]).toEqual([expect.closeTo(first.at[0], 2), expect.closeTo(first.at[1], 2)])
    expect(codes.filter(([code, value], index) => code === 0 && value === 'LINE' && codes[index + 1]![1] === DXF_LAYERS.grain)).toHaveLength(pieces.length)
    expect(dxf).toContain('Piece Name: Front')
    expect(dxf).toContain('Material: jersey')
    expect(dxf).toMatch(/Seam A: 440 mm to Back/)
  })

  test('block names are safe', () => {
    expect(dxfBlockName('front')).toBe('front')
    expect(dxfBlockName('a b/c')).toBe('a_b_c')
    expect(dxfBlockName('')).toBe('piece')
  })
})
