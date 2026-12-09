import aruco from 'js-aruco2'
import { describe, expect, it } from 'vitest'

import { drawSheet, photograph, tiltedView } from './capture-fixtures.ts'
import { detectMarkers, fitSheet } from './markers.ts'
import { type Homography, type Pt, applyHomography, rectify, solveHomography, toGrey } from './rectify.ts'
import { MARKER_BITS, PAPERS, drawingFrame, traceArea } from './sheet.ts'

describe('the sheet', () => {
  it('prints the dictionary’s own codes for ids 0–7', () => {
    const dictionary = new aruco.AR.Dictionary('ARUCO_MIP_36h12')
    expect(MARKER_BITS).toEqual(dictionary.codeList.slice(0, 8))
  })

  it('keeps the frame clear of the markers on both papers', () => {
    for (const paper of Object.values(PAPERS)) {
      const frame = drawingFrame({ paper })
      expect(frame.y).toBeGreaterThanOrEqual(12 + 20 + 5)
      expect(frame.y + frame.height).toBeLessThanOrEqual(paper.height - 12 - 20 - 5)
      expect(frame.width).toBeGreaterThan(180)
    }
  })
})

describe('solveHomography', () => {
  const truth: Homography = [2.1, 0.15, 40, -0.08, 1.9, 22, 0.0004, -0.0002, 1]
  const grid: Pt[] = [
    [0, 0],
    [210, 0],
    [210, 297],
    [0, 297],
    [105, 150],
    [40, 260],
  ]

  it('recovers a perspective exactly from four points', () => {
    const from = grid.slice(0, 4)
    const h = solveHomography({ from, to: from.map((p) => applyHomography(truth, p)) })!

    for (const p of grid) {
      const [x, y] = applyHomography(h, p)
      const [tx, ty] = applyHomography(truth, p)
      expect(Math.hypot(x - tx, y - ty)).toBeLessThan(1e-6)
    }
  })

  it('fits more points by least squares, and refuses points in a line', () => {
    const h = solveHomography({ from: grid, to: grid.map((p) => applyHomography(truth, p)) })!
    expect(Math.hypot(...(applyHomography(h, [60, 70]).map((v, i) => v - applyHomography(truth, [60, 70])[i]!) as Pt))).toBeLessThan(1e-6)

    const line: Pt[] = [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ]
    expect(solveHomography({ from: line, to: line })).toBeNull()
  })
})

describe('markers and rectification', () => {
  const views: { name: string; corners: [Pt, Pt, Pt, Pt]; paper: 'a4' | 'letter' }[] = [
    {
      name: 'an A4 sheet, tilted',
      paper: 'a4',
      corners: [
        [140, 90],
        [1010, 160],
        [1080, 1430],
        [70, 1340],
      ],
    },
    {
      name: 'a Letter sheet, turned',
      paper: 'letter',
      corners: [
        [1040, 120],
        [1080, 1300],
        [150, 1380],
        [90, 170],
      ],
    },
  ]

  for (const view of views) {
    it(`finds all four markers on ${view.name} and maps the page to within half a millimetre`, () => {
      const sheet = drawSheet({ paper: view.paper, pxPerMm: 8 })
      const truth = tiltedView({ paper: view.paper, corners: view.corners })
      const photo = photograph({ sheet, paperToPhoto: truth, width: 1150, height: 1500 })
      const markers = detectMarkers(photo)
      expect(markers.map((marker) => marker.id).sort()).toEqual(view.paper === 'a4' ? [0, 1, 2, 3] : [4, 5, 6, 7])

      const fit = fitSheet(markers)!
      expect(fit.paper).toBe(view.paper)
      expect(fit.markers).toBe(4)
      expect(fit.error).toBeLessThan(1.5)

      // Across the drawing frame, the fit and the true view put the page within 0.5 mm of each other.
      const frame = drawingFrame({ paper: PAPERS[view.paper] })
      let worst = 0

      for (let u = 0; u <= 1; u += 0.25) {
        for (let v = 0; v <= 1; v += 0.25) {
          const p: Pt = [frame.x + frame.width * u, frame.y + frame.height * v]
          const [x, y] = applyHomography(fit.paperToImage, p)
          const [tx, ty] = applyHomography(truth, p)
          // Photo pixels to millimetres, by the local scale of the true view.
          const [nx, ny] = applyHomography(truth, [p[0] + 1, p[1]])
          worst = Math.max(worst, Math.hypot(x - tx, y - ty) / Math.hypot(nx - tx, ny - ty))
        }
      }

      expect(worst).toBeLessThan(0.5)
    })
  }

  it('turns a tilted photo back into a flat page at a known scale', () => {
    const outline: Pt[] = [
      [60, 80],
      [150, 80],
      [150, 230],
      [60, 230],
    ]
    const sheet = drawSheet({ outline, penMm: 1, pxPerMm: 8 })
    const truth = tiltedView({ corners: views[0]!.corners })
    const photo = photograph({ sheet, paperToPhoto: truth, width: 1150, height: 1500 })
    const area = traceArea({ paper: PAPERS.a4 })
    const flat = toGrey(rectify({ image: photo, paperToImage: fitSheet(detectMarkers(photo))!.paperToImage, area, pxPerMm: 4 }))
    expect(flat.width).toBe(Math.round(area.width * 4))

    // The rectangle's left edge, 60 mm across the page, is dark at its place in the flat picture and light 3 mm either side.
    const row = Math.round((150 - area.y) * 4)
    const at = (mm: number) => flat.data[row * flat.width + Math.floor((mm - area.x) * 4)]!
    expect(at(60)).toBeLessThan(120)
    expect(at(57)).toBeGreaterThan(150)
    expect(at(63)).toBeGreaterThan(150)
  })

  it('says nothing is there when fewer than three markers show', () => {
    const sheet = drawSheet({ pxPerMm: 6 })
    // Only the top half of the page in view: two markers.
    const truth = tiltedView({
      corners: [
        [100, 100],
        [1000, 100],
        [1000, 2400],
        [100, 2400],
      ],
    })
    const photo = photograph({ sheet, paperToPhoto: truth, width: 1100, height: 900 })
    const markers = detectMarkers(photo)
    expect(markers.length).toBeLessThanOrEqual(2)
    expect(fitSheet(markers)).toBeNull()
  })
})
