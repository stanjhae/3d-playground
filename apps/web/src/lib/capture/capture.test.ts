import { describe, expect, it } from 'vitest'

import { SKETCH_EXAMPLES } from '../sketch/examples.ts'
import { interpretSketch } from '../sketch/interpret.ts'
import { defaultHandles, looksLikeLegs, outlineAnchors, placeOutline, placement } from '../sketch/underlay.ts'
import { drawSheet, photograph, sketchOnPaper, tiltedView } from './capture-fixtures.ts'
import { captureCorners, captureSheet } from './capture.ts'
import type { Pt } from './rectify.ts'
import { PAPERS } from './sheet.ts'

/**
 * Photo to garment: each starter sketch drawn on the sheet, photographed
 * at an angle, traced, placed on the figure by the default handles and
 * read, comes out as the same kind of garment.
 */

const VIEW: [Pt, Pt, Pt, Pt] = [
  [150, 80],
  [1030, 150],
  [1090, 1440],
  [70, 1340],
]

const families: Record<string, string> = {
  'boxy-tee': 'top-sleeved',
  'a-line-dress': 'dress-sleeveless',
  'sleeveless-top': 'top-sleeveless',
  'flared-skirt': 'skirt',
  'straight-trousers': 'trousers',
  shorts: 'shorts',
}

describe('a photo of a paper sketch becomes the garment drawn', () => {
  for (const example of SKETCH_EXAMPLES) {
    it(`the ${example.label}`, () => {
      const sheet = drawSheet({ outline: sketchOnPaper({ sketch: example.sketch }), penMm: 0.8, pxPerMm: 8 })
      const photo = photograph({ sheet, paperToPhoto: tiltedView({ corners: VIEW }), width: 1150, height: 1500 })
      const capture = captureSheet(photo)

      if (!capture.ok) {
        throw new Error(capture.message)
      }

      expect(capture.markers).toBe(4)
      expect(capture.outline.length).toBeLessThanOrEqual(60)

      const legs = looksLikeLegs(capture.outline)
      expect(legs).toBe(example.id === 'straight-trousers' || example.id === 'shorts')
      // A skirt's top is its waist: the person says so with "Starts at the waist".
      const start = legs || example.id === 'flared-skirt' ? 'waist' : 'neck'
      const handles = defaultHandles({ points: capture.outline, start })
      const sketch = placeOutline({ points: capture.outline, transform: placement({ anchors: outlineAnchors(capture.outline), handles }) })
      expect(sketch.mirror).toBe(false)
      expect(sketch.points.length).toBeLessThanOrEqual(60)

      const result = interpretSketch({ sketch })

      if (!result.ok) {
        throw new Error(`${result.code}: ${result.message}`)
      }

      expect(result.family).toBe(families[example.id])
    })
  }

  it('falls back to the corners the person drags when the sheet has no markers', () => {
    const tee = SKETCH_EXAMPLES[0]!.sketch
    const sheet = drawSheet({ outline: sketchOnPaper({ sketch: tee }), penMm: 0.8, pxPerMm: 8, markers: false })
    const photo = photograph({ sheet, paperToPhoto: tiltedView({ corners: VIEW }), width: 1150, height: 1500 })
    const found = captureSheet(photo)
    expect(found.ok ? 'ok' : found.code).toBe('no-markers')

    // The person's corners, a few pixels off where the page's really are.
    const corners: Pt[] = VIEW.map(([x, y], index) => [x + (index % 2 ? 3 : -2), y + (index < 2 ? 2 : -3)])
    const capture = captureCorners({ image: photo, corners, paper: 'a4' })

    if (!capture.ok) {
      throw new Error(capture.message)
    }

    expect(capture.width).toBeCloseTo(PAPERS.a4.width - 16)
    const sketch = placeOutline({
      points: capture.outline,
      transform: placement({ anchors: outlineAnchors(capture.outline), handles: defaultHandles({ points: capture.outline, start: 'neck' }) }),
    })
    expect(interpretSketch({ sketch })).toMatchObject({ ok: true, family: 'top-sleeved' })
  })

  it('refuses corners that aren’t a page', () => {
    const photo = { width: 10, height: 10, data: new Uint8ClampedArray(400) }
    const line: Pt[] = [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ]
    expect(captureCorners({ image: photo, corners: line, paper: 'a4' })).toMatchObject({ ok: false, code: 'bad-corners' })
  })
})
