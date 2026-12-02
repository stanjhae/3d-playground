import { describe, expect, test } from 'vitest'

import { garmentPanels, listRailGarments } from './garments'
import { startersFor } from './starter-designs'
import { PREVIEW_SIZE, outlinePath, previewBox, starterPreviewShape } from './starter-preview'

describe('starter previews', () => {
  test('the tee keeps its own outline', () => {
    expect(starterPreviewShape({ garmentId: 'tee' })).toEqual({ kind: 'tee' })
  })

  test('every other garment with starters draws them on its own front outline (2 Dec audit: a gown on a tee)', () => {
    const others = listRailGarments().filter(
      (garment) => garment.id !== 'tee' && startersFor({ panels: garmentPanels({ garmentId: garment.id }).map((panel) => panel.id) }).length > 0,
    )
    expect(others.map((garment) => garment.id)).toContain('gown')

    for (const garment of others) {
      const shape = starterPreviewShape({ garmentId: garment.id })
      expect(shape.kind, garment.id).toBe('outline')
    }
  })

  test('the gown is drawn tall and narrow, as its front panel is, inside the preview', () => {
    const shape = starterPreviewShape({ garmentId: 'gown' })

    if (shape.kind !== 'outline') {
      throw new Error('expected an outline')
    }

    expect(shape.box.height).toBeGreaterThan(shape.box.width * 2)
    expect(shape.box.left).toBeGreaterThanOrEqual(0)
    expect(shape.box.top).toBeGreaterThanOrEqual(0)
    expect(shape.box.left + shape.box.width).toBeLessThanOrEqual(PREVIEW_SIZE)
    expect(shape.box.top + shape.box.height).toBeLessThanOrEqual(PREVIEW_SIZE)
  })

  test('a wide panel fits by its width, centred', () => {
    const box = previewBox({ aspect: 2 })
    expect(box.width).toBeCloseTo(2 * box.height)
    expect(box.left + box.width / 2).toBeCloseTo(PREVIEW_SIZE / 2)
    expect(box.top + box.height / 2).toBeCloseTo(PREVIEW_SIZE / 2)
  })

  test('outlines become one closed SVG path per polygon, y up', () => {
    const box = { left: 10, top: 4, width: 20, height: 40 }
    expect(outlinePath({ polygons: [[0, 0, 1, 0, 0.5, 1]], box })).toBe('M10 44 L30 44 L20 4 Z')
    expect(outlinePath({ polygons: [[0, 0, 1, 0, 1, 1], [0, 1, 0, 0, 1, 1]], box }).match(/Z/g)).toHaveLength(2)
  })
})
