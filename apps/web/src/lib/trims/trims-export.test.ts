import { describe, expect, test } from 'vitest'

import { exportPieces } from '../export/pattern-pieces'
import { patternSvg } from '../export/pattern-svg'
import { garmentTrimRows } from '../export/tech-pack-spec'
import { patternTemplateFor } from '../pattern/templates'
import type { GarmentTrims } from './garment-trims'
import { patternWithGarmentTrims } from './trims-pattern'

const trims: GarmentTrims = {
  pockets: [{ id: 'pocket-1', panel: 'front', x: 0.7, y: 0.68, w: 120, h: 140, r: 15, sewn: ['right', 'bottom', 'left'] }],
  buttons: [
    { id: 'button-1', panel: 'front', x: 0.5, y: 0.6, size: 15, color: '#2b2622' },
    { id: 'button-2', panel: 'left', x: 0.5, y: 0.5, size: 12, color: '#b03a2e' },
  ],
  collar: { style: 'rib', height: 22 },
}

describe('trims on the garment’s own pattern', () => {
  const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!

  test('each pocket and button lands on the piece that prints there, in its millimetres', () => {
    const pattern = patternWithGarmentTrims({ template, pattern: template.pattern, trims })
    const front = pattern.pieces.find((piece) => piece.panel === 'front')!
    const pocket = pattern.trims!.pockets![0]!
    expect(pocket.piece).toBe(front.id)
    // 0.7 of the front's print, 470 mm wide from 97.2 mm in its frame.
    const print = template.printFrames!.front!
    expect(pocket.x).toBeCloseTo(print.x + 0.7 * print.width - front.panelOrigin[0], 0)
    expect(pocket.y).toBeCloseTo(print.y + 0.68 * print.height - front.panelOrigin[1], 0)
    expect(pocket.w).toBe(120)
    expect(pattern.trims!.buttons!.map((button) => pattern.pieces.find((piece) => piece.id === button.piece)?.panel)).toEqual(['front', 'left'])
    // The collar is the spec sheet's: swept, not cut.
    expect(pattern.trims!.collar).toBeUndefined()
  })

  test('the download draws the pocket as a cut piece and marks the buttons', () => {
    const pieces = exportPieces({ pattern: patternWithGarmentTrims({ template, pattern: template.pattern, trims }) })
    const plain = exportPieces({ pattern: template.pattern })
    expect(pieces).toHaveLength(plain.length + 1)
    expect(pieces.find((piece) => piece.sewnOnto)?.sewnOnto?.edges).toEqual(['right', 'bottom', 'left'])
    expect(pieces.flatMap((piece) => piece.marks.buttons)).toHaveLength(2)
    expect(patternSvg({ pieces, title: 'Trims' })).toContain('class="mark"')
  })

  test('no trims leaves the pattern as it was', () => {
    expect(patternWithGarmentTrims({ template, pattern: template.pattern, trims: { collar: { style: 'rib', height: 22 } } })).toBe(template.pattern)
  })
})

describe('the spec sheet', () => {
  test('lists each trim with its size and where it sits', () => {
    const rows = garmentTrimRows({ trims, panelLabel: (panel) => ({ front: 'Front', left: 'Left sleeve' })[panel] ?? panel, scaleOf: () => ({ mmX: 500, mmY: 700 }) })
    expect(rows.map((row) => row.label)).toEqual(['Pocket 1', 'Button 1', 'Button 2', 'Collar'])
    expect(rows[0]!.value).toBe('Patch pocket on Front, 120 mm × 140 mm, 15 mm corners, centre 100 mm right of the middle, 126 mm above the middle, sewn on the right side, bottom and left side')
    expect(rows[1]!.value).toBe('15 mm four-hole on Front, centre on the middle line, 70 mm above the middle')
    expect(rows[1]!.swatches).toEqual(['#2b2622'])
    expect(rows[3]!.value).toBe('Rib collar, 22 mm high, sewn to the neckline, in the garment’s colour')
  })
})
