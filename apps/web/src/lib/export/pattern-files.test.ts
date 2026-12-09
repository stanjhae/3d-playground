import { describe, expect, test } from 'vitest'

import type { Point2 } from '../pattern/triangulate'

import { fixtureTeePattern } from '../pattern/pattern-fixtures'
import { DXF_LAYERS, dxfBlockName, patternDxf } from './pattern-dxf'
import { HEM_ALLOWANCE_MM, NECK_ALLOWANCE_MM, NOTCH_DEPTH_MM, SEAM_ALLOWANCE_MM, exportPieces } from './pattern-pieces'
import { SVG_GAP_MM, patternSvg, placePiecesInRow } from './pattern-svg'

const pieces = exportPieces({ pattern: fixtureTeePattern() })

/** How far `point` is from the closed `ring`'s nearest edge. */
function distanceToRing(point: Point2, ring: readonly Point2[]) {
  let best = Infinity

  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(a[0] + t * dx - point[0], a[1] + t * dy - point[1]))
  }

  return best
}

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
      expect((group.match(/<line (?:class="balance" )?x1/g) ?? []).length).toBe(piece.notches.length)
      expect((group.match(/<line class="balance"/g) ?? []).length).toBe(piece.notches.filter((notch) => notch.balance).length)
      // How many to cut, as the DXF's Quantity says.
      expect(group).toContain(`data-quantity="${piece.cut.quantity}">${piece.cut.note.replace(/&/g, '&#38;')}</text>`)

      for (const seam of piece.seams) {
        expect(group).toContain(`data-seam="${seam.seamId}"`)
      }
    }

    expect(svg).toContain(`the allowance is ${SEAM_ALLOWANCE_MM} mm on seams, ${HEM_ALLOWANCE_MM} mm at hems and sleeve hems, ${NECK_ALLOWANCE_MM} mm at the neckline`)
    expect(svg).toContain('>Cut 1, pairs with Left sleeve</text>')
    expect(svg).toContain('>Cut 1, mirror of Right sleeve</text>')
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

  test('cuts notches in from the cut line, 5 mm deep, short of the sew line; marks a grain line and the piece notes', () => {
    // Notches are short lines now, not points (graded export): a cutter reads a line as a notch to cut.
    const notches = codes.flatMap(([code, value], index) => (code === 0 && value === 'LINE' && codes[index + 1]![1] === DXF_LAYERS.notch ? [index] : []))
    expect(notches).toHaveLength(pieces.reduce((sum, piece) => sum + piece.notches.length, 0))
    expect(codes.some(([code, value], index) => code === 0 && value === 'POINT' && codes[index + 1]![1] === DXF_LAYERS.notch)).toBe(false)
    const [x1, y1, x2, y2] = [2, 3, 5, 6].map((offset) => Number(codes[notches[0]! + offset]![1]))
    expect(NOTCH_DEPTH_MM).toBe(5)
    expect(Math.hypot(x2! - x1!, y2! - y1!)).toBeCloseTo(NOTCH_DEPTH_MM, 2)
    const first = pieces[0]!.notches[0]!
    // From the cut line, in along the notch's own direction.
    expect([x1, y1]).toEqual([expect.closeTo(first.cut[0], 2), expect.closeTo(first.cut[1], 2)])
    expect([x2, y2]).toEqual([expect.closeTo(first.cut[0] - first.out[0] * NOTCH_DEPTH_MM, 2), expect.closeTo(first.cut[1] - first.out[1] * NOTCH_DEPTH_MM, 2)])
    expect(codes.filter(([code, value], index) => code === 0 && value === 'LINE' && codes[index + 1]![1] === DXF_LAYERS.grain)).toHaveLength(pieces.length)
    expect(dxf).toContain('Piece Name: Front')
    expect(dxf).toContain('Material: jersey')
    expect(dxf).toMatch(/Seam A: 440 mm to Back/)
  })

  test("each notch's outer end lies on the cut line, on the ray out from the seam's end, even at a corner", () => {
    let corners = 0

    for (const piece of pieces) {
      for (const notch of piece.notches) {
        expect(distanceToRing(notch.cut, piece.cutLine)).toBeLessThan(0.01)
        const along = (notch.cut[0] - notch.at[0]) * notch.out[0] + (notch.cut[1] - notch.at[1]) * notch.out[1]
        expect(Math.hypot(notch.cut[0] - notch.at[0], notch.cut[1] - notch.at[1])).toBeCloseTo(along, 6)
        expect(along).toBeGreaterThanOrEqual(NECK_ALLOWANCE_MM - 1e-6)
        // A corner's bisector reaches the cut line further out than the allowance; the old fixed allowance fell short of it.
        corners += along > SEAM_ALLOWANCE_MM + 0.5 ? 1 : 0
        // 5 mm in from the cut line is still outside the sew line.
        expect(along - NOTCH_DEPTH_MM).toBeGreaterThan(0)
      }
    }

    expect(corners).toBeGreaterThan(0)
  })

  test('block names are safe', () => {
    expect(dxfBlockName('front')).toBe('front')
    expect(dxfBlockName('a b/c')).toBe('a_b_c')
    expect(dxfBlockName('')).toBe('piece')
  })
})
