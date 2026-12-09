import { describe, expect, test } from 'vitest'

import { SHOT_SIZE } from './shoot-presets'
import { SHEET_STYLE, contactSheetLayout } from './contact-sheet'

const shots = (count: number) => Array.from({ length: count }, () => ({ ...SHOT_SIZE }))

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

describe('contact sheet layout', () => {
  test('five shots: three to a row, then two, each at the shot shape', () => {
    const layout = contactSheetLayout({ shots: shots(5), flats: null })
    const { margin, gap, cellWidth, header } = SHEET_STYLE
    expect(layout.width).toBe(margin * 2 + cellWidth * 3 + gap * 2)
    expect(layout.cells).toHaveLength(5)
    expect(layout.cells.map((cell) => cell.x)).toEqual([margin, margin + cellWidth + gap, margin + 2 * (cellWidth + gap), margin, margin + cellWidth + gap])
    expect(layout.cells[0]!.y).toBe(margin + header)
    expect(layout.cells[3]!.y).toBeGreaterThan(layout.cells[0]!.labelY)

    for (const cell of layout.cells) {
      expect(cell.width / cell.height).toBeCloseTo(SHOT_SIZE.width / SHOT_SIZE.height, 2)
      expect(Number.isInteger(cell.x) && Number.isInteger(cell.y) && Number.isInteger(cell.height)).toBe(true)
    }
  })

  test('nothing overlaps, and the caption bar runs along the bottom, full width', () => {
    const layout = contactSheetLayout({ shots: shots(6), flats: { width: 2000, height: 1100 } })
    const boxes = [...layout.cells, layout.flats!, layout.caption]

    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        expect(overlaps(a, b)).toBe(false)
      }
    }

    expect(layout.caption).toEqual({ x: 0, y: layout.height - SHEET_STYLE.caption, width: layout.width, height: SHEET_STYLE.caption })

    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width)
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height)
    }
  })

  test('the flat artwork goes under the shots, as wide as the grid at most, at its own shape', () => {
    const layout = contactSheetLayout({ shots: shots(3), flats: { width: 3000, height: 1200 } })
    const grid = layout.width - SHEET_STYLE.margin * 2
    expect(layout.flats!.width).toBe(grid)
    expect(layout.flats!.height).toBe(Math.round((grid * 1200) / 3000))
    expect(layout.flats!.headingY).toBeGreaterThan(layout.cells[2]!.labelY)

    const small = contactSheetLayout({ shots: shots(3), flats: { width: 600, height: 400 } })
    expect(small.flats!.width).toBe(600)
    // Centred under the grid.
    expect(small.flats!.x).toBe(SHEET_STYLE.margin + Math.round((grid - 600) / 2))
  })

  test('one shot keeps the sheet wide enough for the caption, the shot centred; no flats leaves none', () => {
    const layout = contactSheetLayout({ shots: shots(1), flats: null })
    expect(layout.width).toBe(SHEET_STYLE.minWidth)
    expect(layout.caption.width).toBe(SHEET_STYLE.minWidth)
    expect(layout.cells[0]!.x).toBe(Math.round((SHEET_STYLE.minWidth - SHEET_STYLE.cellWidth) / 2))
    expect(layout.flats).toBeNull()
    expect(layout.height).toBeGreaterThan(layout.cells[0]!.labelY)
  })

  test('one tall PNG: every shot of a full shoot at 480 wide stays a reasonable size', () => {
    const layout = contactSheetLayout({ shots: shots(6), flats: { width: 2200, height: 1200 } })
    expect(layout.width).toBeLessThan(1700)
    expect(layout.height).toBeLessThan(2600)
  })
})
