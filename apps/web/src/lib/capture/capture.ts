import type { SketchPoint } from '../sketch/path.ts'
import { outlineToSketchPoints } from './fit-curve.ts'
import { detectMarkers, fitSheet } from './markers.ts'
import { type Homography, type Pt, type Rgba, rectify, solveHomography, toGrey } from './rectify.ts'
import { PAPERS, type PaperSize, type Rect, traceArea } from './sheet.ts'
import { traceOutline } from './trace.ts'

/**
 * A photo of a paper sketch to a traced outline, start to finish, as the
 * trace worker runs it: find the sheet (its markers, or the four corners
 * the person placed), flatten the drawing, trace it and fit sketch points.
 * Pure.
 */

/** Flat pictures are made at this many pixels per millimetre: a quarter-millimetre pixel. */
export const CAPTURE_PX_PER_MM = 4
/** Plain paper, placed by its corners: the trace starts this far in from its edge (shadow, the table). */
const PLAIN_INSET_MM = 8

export type Capture =
  | {
      ok: true
      paper: PaperSize
      /** Markers found, or null when the person placed the corners. */
      markers: number | null
      /** The flattened drawing, `CAPTURE_PX_PER_MM` pixels to the millimetre. */
      picture: Rgba
      /** Its size, mm. */
      width: number
      height: number
      /** The traced outline in drawing millimetres: from the picture's top-left, x right, y up (so y ≤ 0). */
      outline: SketchPoint[]
      penMm: number
    }
  | { ok: false; code: 'no-markers' | 'no-outline' | 'open-outline' | 'bad-corners'; message: string }

function traceFlat({ image, paperToImage, area, paper, markers }: { image: Rgba; paperToImage: Homography; area: Rect; paper: PaperSize; markers: number | null }): Capture {
  const picture = rectify({ image, paperToImage, area, pxPerMm: CAPTURE_PX_PER_MM })
  const traced = traceOutline({ image: toGrey(picture), pxPerMm: CAPTURE_PX_PER_MM })

  if (!traced.ok) {
    return traced
  }

  const fitted = outlineToSketchPoints(traced.outline)
  const outline = fitted.points.map((point) => ({ ...point, x: Math.round(point.x * 10) / 10, y: -Math.round(point.y * 10) / 10 }))
  return { ok: true, paper, markers, picture, width: area.width, height: area.height, outline, penMm: traced.penMm }
}

/** A photo of the sketch sheet: found by its markers. */
export function captureSheet(image: Rgba): Capture {
  const fit = fitSheet(detectMarkers(image))

  if (!fit) {
    return {
      ok: false,
      code: 'no-markers',
      message: 'We couldn’t find the sheet’s corner squares. Drag the four corners onto the paper’s corners instead, or take the photo again with all four squares in view.',
    }
  }

  return traceFlat({ image, paperToImage: fit.paperToImage, area: traceArea({ paper: PAPERS[fit.paper] }), paper: fit.paper, markers: fit.markers })
}

/** A photo of any sheet of `paper`: its corners placed by the person, top-left, top-right, bottom-right, bottom-left. */
export function captureCorners({ image, corners, paper }: { image: Rgba; corners: readonly Pt[]; paper: PaperSize }): Capture {
  const { width, height } = PAPERS[paper]
  const paperToImage =
    corners.length === 4
      ? solveHomography({
          from: [
            [0, 0],
            [width, 0],
            [width, height],
            [0, height],
          ],
          to: corners,
        })
      : null

  if (!paperToImage) {
    return { ok: false, code: 'bad-corners', message: 'Those corners don’t make a sheet of paper. Put each on a corner of the page, in order round it.' }
  }

  const area = { x: PLAIN_INSET_MM, y: PLAIN_INSET_MM, width: width - 2 * PLAIN_INSET_MM, height: height - 2 * PLAIN_INSET_MM }
  return traceFlat({ image, paperToImage, area, paper, markers: null })
}

/** What the trace worker is asked: a photo of the sheet, or of any paper with its corners placed. */
export type CaptureRequest = { kind: 'sheet'; image: Rgba } | { kind: 'corners'; image: Rgba; corners: Pt[]; paper: PaperSize }

export function runCapture(request: CaptureRequest): Capture {
  return request.kind === 'sheet' ? captureSheet(request.image) : captureCorners(request)
}
