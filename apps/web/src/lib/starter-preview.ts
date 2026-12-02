import { frontOutlineOf } from './design-thumbnail'
import { getGarment } from './garments'
import { templateForGarment } from './template-manifest'

/**
 * What a starter layout's preview is drawn on (2 Dec audit: a gown's were
 * drawn on a tee). The tee keeps its own outline; any other garment its
 * front panel's traced outline (`frontOutlineOf`, as the My Studio cards
 * use), or a plain panel when it has none, each at the panel's true shape.
 */
export type StarterPreviewShape =
  | { kind: 'tee' }
  | { kind: 'outline'; polygons: readonly (readonly number[])[]; box: PreviewBox }
  | { kind: 'panel'; box: PreviewBox }

export type PreviewBox = { left: number; top: number; width: number; height: number }

/** The preview's square, in SVG units, and the room left round the panel. */
export const PREVIEW_SIZE = 48
const PREVIEW_MARGIN = 3
/** A panel's width over height when its template doesn't say (the tee's). */
const DEFAULT_ASPECT = 6 / 7

/** The largest box of `aspect` (width / height) that fits the preview, centred. */
export function previewBox({ aspect }: { aspect: number }): PreviewBox {
  const room = PREVIEW_SIZE - PREVIEW_MARGIN * 2
  const height = Math.min(room, room / aspect)
  const width = height * aspect
  return { left: (PREVIEW_SIZE - width) / 2, top: (PREVIEW_SIZE - height) / 2, width, height }
}

export function starterPreviewShape({ garmentId }: { garmentId?: string | null }): StarterPreviewShape {
  const garment = getGarment({ garmentId })

  if (garment.id === 'tee') {
    return { kind: 'tee' }
  }

  const template = templateForGarment({ garmentId: garment.id })
  const front = template ? Object.values(template.regions).find((region) => region.renderPanel === 'front') : undefined
  const box = previewBox({ aspect: front?.surface?.panelAspect ?? DEFAULT_ASPECT })
  const polygons = template ? frontOutlineOf({ template: { id: template.id, version: template.version } }) : null

  return polygons ? { kind: 'outline', polygons, box } : { kind: 'panel', box }
}

/** Panel-space polygons (x across, y up, 0…1) as one SVG path in `box`. */
export function outlinePath({ polygons, box }: { polygons: readonly (readonly number[])[]; box: PreviewBox }) {
  const point = (x: number, y: number) =>
    `${round(box.left + x * box.width)} ${round(box.top + (1 - y) * box.height)}`

  return polygons
    .map((polygon) => {
      const points: string[] = []

      for (let at = 0; at + 1 < polygon.length; at += 2) {
        points.push(point(polygon[at]!, polygon[at + 1]!))
      }

      return `M${points.join(' L')} Z`
    })
    .join(' ')
}

function round(value: number) {
  return Math.round(value * 100) / 100
}
