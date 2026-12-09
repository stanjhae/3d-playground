import { describe, expect, it } from 'vitest'

import { SKETCH_EXAMPLES } from '../sketch/examples.ts'
import { flattenPath } from '../sketch/path.ts'
import { drawSheet, outlineDistance, photograph, sketchOnPaper, tiltedView } from './capture-fixtures.ts'
import { outlineToSketchPoints } from './fit-curve.ts'
import { detectMarkers, fitSheet } from './markers.ts'
import { type Grey, type Pt, rectify, toGrey } from './rectify.ts'
import { PAPERS, traceArea } from './sheet.ts'
import { isoLines, polygonArea, simplifyClosed, traceOutline } from './trace.ts'

const PX_PER_MM = 4
const area = traceArea({ paper: PAPERS.a4 })

/** The trace area straight from a drawn sheet: what a perfect rectification gives. */
function flatArea(sheet: ReturnType<typeof drawSheet>): Grey {
  return toGrey(
    rectify({
      image: sheet,
      paperToImage: [sheet.pxPerMm, 0, 0, 0, sheet.pxPerMm, 0, 0, 0, 1],
      area,
      pxPerMm: PX_PER_MM,
    }),
  )
}

/** Trace-area millimetres back to page millimetres. */
const onPage = (outline: readonly Pt[]): Pt[] => outline.map(([x, y]) => [x + area.x, y + area.y])

describe('marching squares', () => {
  it('traces a filled square’s edge halfway between in and out', () => {
    const width = 10
    const height = 10
    const field = new Float32Array(width * height)

    for (let y = 3; y <= 6; y += 1) {
      for (let x = 2; x <= 7; x += 1) {
        field[y * width + x] = 1
      }
    }

    const loops = isoLines({ field, width, height, level: 0.5 })
    expect(loops).toHaveLength(1)
    // 6 × 4 pixels: the edge runs half a pixel outside their centres, cut at the corners.
    expect(Math.abs(polygonArea(loops[0]!))).toBeCloseTo(6 * 4 - 4 * 0.125, 5)
  })

  it('keeps the corners Douglas–Peucker needs and drops the rest', () => {
    const square: Pt[] = []

    for (let i = 0; i < 40; i += 1) square.push([i, 0])
    for (let i = 0; i < 40; i += 1) square.push([40, i])
    for (let i = 40; i > 0; i -= 1) square.push([i, 40])
    for (let i = 40; i > 0; i -= 1) square.push([0, i])

    expect(simplifyClosed(square, 0.1)).toHaveLength(4)
  })
})

describe('tracing a drawn outline', () => {
  for (const example of SKETCH_EXAMPLES) {
    it(`traces the ${example.label} to within 2 mm, down the middle of the line`, () => {
      const truth = sketchOnPaper({ sketch: example.sketch })

      // A fine liner and a felt-tip. A sharp notch (the tee's underarm) fills with ink to about a pen's width from its point.
      for (const penMm of [0.5, 1]) {
        const traced = traceOutline({ image: flatArea(drawSheet({ outline: truth, penMm })), pxPerMm: PX_PER_MM })

        if (!traced.ok) {
          throw new Error(traced.message)
        }

        expect(outlineDistance(onPage(traced.outline), truth)).toBeLessThan(2)
        expect(traced.penMm).toBeGreaterThan(penMm * 0.6)
        expect(traced.penMm).toBeLessThan(penMm * 1.6)
      }
    })
  }

  it('traces a photo of the sheet, through the markers, to within 2 mm', () => {
    const truth = sketchOnPaper({ sketch: SKETCH_EXAMPLES[0]!.sketch })
    const sheet = drawSheet({ outline: truth, penMm: 0.8, pxPerMm: 8 })
    const view = tiltedView({
      corners: [
        [160, 70],
        [1040, 150],
        [1090, 1440],
        [60, 1330],
      ],
    })
    const photo = photograph({ sheet, paperToPhoto: view, width: 1150, height: 1500 })
    const fit = fitSheet(detectMarkers(photo))!
    const flat = toGrey(rectify({ image: photo, paperToImage: fit.paperToImage, area, pxPerMm: PX_PER_MM }))
    const traced = traceOutline({ image: flat, pxPerMm: PX_PER_MM })

    if (!traced.ok) {
      throw new Error(traced.message)
    }

    expect(outlineDistance(onPage(traced.outline), truth)).toBeLessThan(2)
  })

  it('closes a small break in the line', () => {
    const truth = sketchOnPaper({ sketch: SKETCH_EXAMPLES[2]!.sketch })
    // A short segment left out: about a millimetre.
    const at = truth.findIndex((p, i) => {
      const q = truth[(i + 1) % truth.length]!
      return Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.5
    })
    const traced = traceOutline({ image: flatArea(drawSheet({ outline: truth, penMm: 0.7, gap: at })), pxPerMm: PX_PER_MM })
    expect(traced.ok).toBe(true)
  })

  it('says so when the line is left open, or nothing is drawn', () => {
    const open: Pt[] = [
      [50, 80],
      [160, 80],
      [160, 200],
      [50, 200],
    ]
    const gapped = traceOutline({ image: flatArea(drawSheet({ outline: open, penMm: 0.8, gap: 3 })), pxPerMm: PX_PER_MM })
    expect(gapped.ok ? 'ok' : gapped.code).toBe('open-outline')

    const blank = traceOutline({ image: flatArea(drawSheet({})), pxPerMm: PX_PER_MM })
    expect(blank.ok ? 'ok' : blank.code).toBe('no-outline')
  })

  it('takes a filled-in shape’s edge as the outline', () => {
    // A 60 mm-wide stadium, drawn as one very thick line that fills it.
    const traced = traceOutline({ image: flatArea(drawSheet({ outline: [[105, 95], [105, 185]], penMm: 60 })), pxPerMm: PX_PER_MM })
    expect(traced.ok && traced.penMm).toBe(0)
    expect(traced.ok && traced.area).toBeCloseTo(60 * 90 + Math.PI * 30 * 30, -2)
  })
})

describe('fitting sketch points', () => {
  for (const example of SKETCH_EXAMPLES) {
    it(`fits the traced ${example.label} with at most 60 points whose curve stays within 2 mm of the trace`, () => {
      const truth = sketchOnPaper({ sketch: example.sketch })
      const traced = traceOutline({ image: flatArea(drawSheet({ outline: truth, penMm: 0.8 })), pxPerMm: PX_PER_MM })

      if (!traced.ok) {
        throw new Error(traced.message)
      }

      const fitted = outlineToSketchPoints(traced.outline)
      expect(fitted.points.length).toBeLessThanOrEqual(60)
      expect(fitted.points.length).toBeGreaterThanOrEqual(6)
      const curve = flattenPath({ points: fitted.points, closed: true, steps: 12 }).points
      expect(outlineDistance(onPage(curve), truth)).toBeLessThan(2)
      // The drawn corners (the hem's and the shoulder's) come back as corners.
      expect(fitted.points.filter((point) => !point.smooth).length).toBeGreaterThanOrEqual(3)
    })
  }

  it('is the same every time', () => {
    const truth = sketchOnPaper({ sketch: SKETCH_EXAMPLES[1]!.sketch })
    const image = flatArea(drawSheet({ outline: truth, penMm: 0.8 }))
    const once = traceOutline({ image, pxPerMm: PX_PER_MM })
    const twice = traceOutline({ image, pxPerMm: PX_PER_MM })
    expect(once).toEqual(twice)
    expect(outlineToSketchPoints((once as { outline: Pt[] }).outline)).toEqual(outlineToSketchPoints((twice as { outline: Pt[] }).outline))
  })
})
