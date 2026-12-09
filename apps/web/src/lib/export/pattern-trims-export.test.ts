import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument } from '../canonical-document'
import type { CanonicalPattern } from '../pattern/pattern-document'
import { fixtureTeePattern } from '../pattern/pattern-fixtures'
import { DXF_LAYERS, patternDxf } from './pattern-dxf'
import { SEAM_ALLOWANCE_MM, exportPieces } from './pattern-pieces'
import { patternSvg } from './pattern-svg'
import { techPackSpec } from './tech-pack-spec'

/** Trims in the downloads: a pocket is a cut piece of its own; its placement and the buttons are marked on the host. */

const trimmed: CanonicalPattern = {
  ...fixtureTeePattern(),
  trims: {
    pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
    buttons: [
      { id: 'button1', piece: 'front', x: 0, y: 300, size: 15 },
      { id: 'button2', piece: 'front', x: 0, y: 250, size: 15 },
    ],
    collar: { style: 'rib', height: 20 },
  },
}

describe('trims in the pattern download', () => {
  const plain = exportPieces({ pattern: fixtureTeePattern() })
  const pieces = exportPieces({ pattern: trimmed })
  const pocket = pieces.find((piece) => piece.id === 'pocket-pocket1')!
  const front = pieces.find((piece) => piece.id === 'front')!

  test('the pocket is one more cut piece, from its host’s cloth, with an allowance all round', () => {
    expect(pieces.map((piece) => piece.id)).toEqual([...plain.map((piece) => piece.id), 'pocket-pocket1'])
    expect(pocket).toMatchObject({ label: 'Pocket 1', panel: 'front', sewnOnto: { piece: 'front', label: 'Front', edges: ['right', 'bottom', 'left'] }, seams: [] })
    expect(pocket.widthMm).toBeCloseTo(120 + 2 * SEAM_ALLOWANCE_MM, 6)
    expect(pocket.heightMm).toBeCloseTo(135 + 2 * SEAM_ALLOWANCE_MM, 6)
  })

  test('the host is marked where the pocket goes and where each button is; a pattern without trims has no marks', () => {
    expect(front.marks.pockets).toHaveLength(1)
    expect(front.marks.buttons).toEqual([
      { at: [0, 300], sizeMm: 15 },
      { at: [0, 250], sizeMm: 15 },
    ])
    expect(plain.every((piece) => piece.marks.pockets.length === 0 && piece.marks.buttons.length === 0 && !piece.sewnOnto)).toBe(true)
    // Everything else about the pieces is as it was.
    expect(pieces.slice(0, plain.length).map(({ marks: _marks, ...rest }) => rest)).toEqual(plain.map(({ marks: _marks, ...rest }) => rest))
  })

  test('the SVG draws the pocket piece, the dotted placement and the buttons', () => {
    const svg = patternSvg({ pieces, title: 'Pocket tee' })
    expect(svg).toContain('<g id="piece-pocket-pocket1"')
    expect(svg).toContain('Sew onto Front: right side, bottom and left side')
    expect(svg.match(/class="mark"/g)).toHaveLength(1)
    expect(svg.match(/<g class="button">/g)).toHaveLength(2)
    expect(patternSvg({ pieces: plain, title: 'Plain' })).not.toContain('class="trims"')
  })

  test('the DXF has the pocket as a block, its placement on the internal layer and the buttons as drill holes', () => {
    const dxf = patternDxf({ pieces, title: 'Pocket tee' })
    const lines = dxf.split('\r\n')
    expect(lines).toContain('pocket-pocket1')
    const onLayer = (layer: string, kind: string) => lines.filter((line, index) => line === kind && lines[index + 1] === '8' && lines[index + 2] === layer).length
    expect(onLayer(DXF_LAYERS.internal, 'POLYLINE')).toBe(1)
    expect(onLayer(DXF_LAYERS.drill, 'POINT')).toBe(2)
    expect(dxf).toContain('Sew onto Front: right side, bottom and left side')
  })

  test('the spec sheet lists the pocket, the buttons and the collar', () => {
    const sections = techPackSpec({ document: { ...createEmptyCanonicalDocument(), pattern: trimmed }, garmentLabel: 'T-shirt', pieces, collar: trimmed.trims!.collar })
    const rows = sections.flatMap((section) => section.rows.map((row) => `${section.title} · ${row.label}: ${row.value}`))
    expect(rows.find((row) => row.startsWith('Pattern pieces · Pocket 1'))).toContain('sewn onto Front along the right side, bottom and left side')
    expect(rows.find((row) => row.startsWith('Pattern pieces · Front'))).toContain('2 buttons (15 mm)')
    // Trims are materials: in the bill.
    expect(rows).toContain('Bill of materials · Collar: Rib knit, 20 mm high, sewn to the neckline')
  })
})

describe('a pocket flap in the pattern download', () => {
  const flapped: CanonicalPattern = {
    ...fixtureTeePattern(),
    trims: { pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'], flap: { h: 50, button: true } }] },
  }
  const pieces = exportPieces({ pattern: flapped })
  const flap = pieces.find((piece) => piece.id === 'flap-pocket1')!
  const pocket = pieces.find((piece) => piece.id === 'pocket-pocket1')!
  const front = pieces.find((piece) => piece.id === 'front')!

  test('the flap is a cut piece after its pocket, sewn on along its top, buttonholed where the pocket has its button', () => {
    expect(pieces.slice(-2).map((piece) => piece.id)).toEqual(['pocket-pocket1', 'flap-pocket1'])
    expect(flap).toMatchObject({ label: 'Pocket 1 flap', sewnOnto: { piece: 'front', label: 'Front', edges: ['top'] } })
    expect(flap.widthMm).toBeCloseTo(128 + 2 * SEAM_ALLOWANCE_MM, 6)
    expect(flap.heightMm).toBeCloseTo(50 + 2 * SEAM_ALLOWANCE_MM, 6)
    expect(flap.marks.buttons).toHaveLength(1)
    expect(pocket.marks.buttons).toEqual(flap.marks.buttons)
    // The front is marked where both go.
    expect(front.marks.pockets).toHaveLength(2)
  })

  test('the SVG, DXF and spec sheet carry it', () => {
    const svg = patternSvg({ pieces, title: 'Flap tee' })
    expect(svg).toContain('<g id="piece-flap-pocket1"')
    expect(svg).toContain('Sew onto Front: top')
    expect(patternDxf({ pieces, title: 'Flap tee' }).split('\r\n')).toContain('flap-pocket1')
    const sections = techPackSpec({ document: { ...createEmptyCanonicalDocument(), pattern: flapped }, garmentLabel: 'T-shirt', pieces })
    const rows = sections.flatMap((section) => section.rows.map((row) => `${section.title} · ${row.label}: ${row.value}`))
    expect(rows.find((row) => row.startsWith('Pattern pieces · Pocket 1 flap'))).toContain('sewn onto Front along the top')
    expect(rows.find((row) => row.startsWith('Pattern pieces · Pocket 1 flap'))).toContain('1 button (15 mm)')
  })
})
