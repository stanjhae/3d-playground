import { describe, expect, it } from 'vitest'

import { TEXT_FACES } from './design-document'
import { GRAPHIC_ROWS } from './graphics-catalogue.gen'
import { LAYER_SCALE_RANGE } from './layer-scale'
import { STARTER_DESIGNS, startersFor } from './starter-designs'

describe('starter designs', () => {
  const graphicIds = new Set(GRAPHIC_ROWS.map((row) => row[0]))

  it('use only graphics in the library and faces the studio has', () => {
    for (const starter of STARTER_DESIGNS) {
      for (const item of starter.items) {
        if (item.kind === 'graphic') {
          expect(graphicIds.has(item.graphic), `${starter.id}: ${item.graphic}`).toBe(true)
        } else {
          expect(TEXT_FACES).toContain(item.face)
        }
      }
    }
  })

  it('keep everything on the panel', () => {
    for (const item of STARTER_DESIGNS.flatMap((starter) => starter.items)) {
      expect(item.x).toBeGreaterThan(0)
      expect(item.x).toBeLessThan(1)
      expect(item.y).toBeGreaterThan(0)
      expect(item.y).toBeLessThan(1)
      // Never smaller than the Size slider can reach.
      expect(item.scale).toBeGreaterThanOrEqual(LAYER_SCALE_RANGE.min)
    }
  })

  it('are offered only on a garment that has every side they use', () => {
    expect(startersFor({ panels: ['front', 'back', 'left', 'right'] })).toHaveLength(STARTER_DESIGNS.length)
    expect(startersFor({ panels: ['front'] }).every((starter) => starter.items.every((item) => item.panel === 'front'))).toBe(true)
  })
})
