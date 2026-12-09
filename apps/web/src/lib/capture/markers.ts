import aruco from 'js-aruco2'

import { type Homography, type Pt, type Rgba, reprojectionError, solveHomography } from './rectify.ts'
import { MARKER_DICTIONARY, PAPERS, type PaperSize, markerCorners, markerPlace } from './sheet.ts'

/**
 * Finding the sketch sheet's markers in a photo (js-aruco2, a JavaScript
 * port of ArUco) and, from them, the homography from the paper to the
 * photo.
 */

export type FoundMarker = { id: number; corners: Pt[] }

/** Every sheet marker in the photo, with its corners in photo pixels. */
export function detectMarkers(image: Rgba): FoundMarker[] {
  const detector = new aruco.AR.Detector({ dictionaryName: MARKER_DICTIONARY })
  return detector
    .detect({ width: image.width, height: image.height, data: image.data })
    .filter((marker) => markerPlace(marker.id) !== null && marker.corners.length === 4)
    .map((marker) => ({ id: marker.id, corners: marker.corners.map((corner): Pt => [corner.x, corner.y]) }))
}

export type SheetFit = {
  paper: PaperSize
  paperToImage: Homography
  /** How many of the four markers were used. */
  markers: number
  /** Root-mean-square distance between where the markers' corners are and where the fit puts them, photo pixels. */
  error: number
}

/** At least this many of the four markers: two would leave the far side a guess. */
const MIN_MARKERS = 3

/**
 * The sheet's homography from its markers: every corner of every marker
 * found, by least squares. Null with fewer than three markers of one paper
 * size, or a fit too poor to trust (a marker misread).
 */
export function fitSheet(markers: readonly FoundMarker[]): SheetFit | null {
  const byPaper = new Map<PaperSize, FoundMarker[]>()

  for (const marker of markers) {
    const place = markerPlace(marker.id)!
    const list = byPaper.get(place.paper) ?? []

    // One marker per corner: a duplicate is a misread.
    if (!list.some((other) => other.id === marker.id)) {
      list.push(marker)
    }

    byPaper.set(place.paper, list)
  }

  const [paper, found] = [...byPaper.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? []

  if (!paper || !found || found.length < MIN_MARKERS) {
    return null
  }

  const from: Pt[] = []
  const to: Pt[] = []

  for (const marker of found) {
    const { corner } = markerPlace(marker.id)!
    from.push(...markerCorners({ paper: PAPERS[paper], corner }))
    to.push(...marker.corners)
  }

  const h = solveHomography({ from, to })

  if (!h) {
    return null
  }

  const error = reprojectionError({ h, from, to })
  // A marker's side in the photo, for scale: a good fit is well under a tenth of one.
  const side = Math.hypot(to[1]![0] - to[0]![0], to[1]![1] - to[0]![1])
  return error > Math.max(3, side * 0.08) ? null : { paper, paperToImage: h, markers: found.length, error }
}
