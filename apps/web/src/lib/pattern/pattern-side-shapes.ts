import { ShapeUtils, Vector2 } from 'three'

import type { PanelId, PatternRender } from '../design-document.ts'
import { flattenOutline } from './bezier.ts'
import { expandPieces } from './mirror.ts'
import { type PatternTemplate, patternTemplateFor } from './templates.ts'

type Corner = readonly [number, number]

/** Keeps the part of a convex polygon on one side of a line across the panel (Sutherland and Hodgman). */
function clipSide({ polygon, axis, limit, keepBelow }: { polygon: readonly Corner[]; axis: 0 | 1; limit: number; keepBelow: boolean }): Corner[] {
  const inside = (corner: Corner) => (keepBelow ? corner[axis] <= limit : corner[axis] >= limit)
  const out: Corner[] = []

  polygon.forEach((corner, index) => {
    const next = polygon[(index + 1) % polygon.length]!

    if (inside(corner)) {
      out.push(corner)
    }

    if (inside(corner) !== inside(next)) {
      const share = (limit - corner[axis]) / (next[axis] - corner[axis])
      const across = corner[1 - axis]! + share * (next[1 - axis]! - corner[1 - axis]!)
      out.push(axis === 0 ? [limit, across] : [across, limit])
    }
  })

  return out
}

/** A triangle cut to the panel (0–1 both ways), as triangles that all wind the same way. */
function clipToPanel(triangle: readonly Corner[]): number[] {
  let polygon = [...triangle]

  for (const axis of [0, 1] as const) {
    polygon = clipSide({ polygon, axis, limit: 0, keepBelow: false })
    polygon = clipSide({ polygon, axis, limit: 1, keepBelow: true })
  }

  const out: number[] = []

  for (let i = 1; i + 1 < polygon.length; i += 1) {
    const [a, b, c] = [polygon[0]!, polygon[i]!, polygon[i + 1]!]
    const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    if (Math.abs(twice) < 1e-10) {
      continue
    }

    // Counter-clockwise throughout: two pieces that overlap on a side (a
    // collar over a bodice) would otherwise cancel out where they meet.
    out.push(...a, ...(twice > 0 ? [...b, ...c] : [...c, ...b]))
  }

  return out
}

/**
 * Each side's shape in Pattern mode, straight from the pieces that print on
 * it, in panel space as `panelTriangles` gives a model's: a piece's curves
 * and cut-outs, laid where `patternPrintUv` prints them. It needs no drape,
 * so the flat side follows the pattern at once and where no 3D view is
 * mounted (a phone). Cloth past the print's frame is left out, as no artwork
 * reaches it. A side no piece prints on has no entry.
 */
export function patternSideShapes({
  render,
  template: given,
}: {
  render: PatternRender
  /** The pattern's template; looked up from its basis when not given. */
  template?: PatternTemplate | null
}): Partial<Record<PanelId, number[]>> {
  const { pattern, renderPanels } = render
  const template = given !== undefined ? given : patternTemplateFor({ templateId: pattern.basis.templateId, templateVersion: pattern.basis.templateVersion })
  const shapes: Partial<Record<PanelId, number[]>> = {}

  for (const piece of expandPieces({ pattern })) {
    const frame = template?.frames[piece.panel]

    if (!frame || piece.outline.length < 3) {
      continue
    }

    const print = template?.printFrames?.[piece.panel] ?? { x: 0, y: 0, width: frame.width, height: frame.height }
    const ring = (outline: typeof piece.outline) => flattenOutline({ outline }).points.map(([x, y]) => new Vector2(x, y))
    const contour = ring(piece.outline)
    const holes = (piece.holes ?? []).map(ring)
    const points = [contour, ...holes].flat()
    const panel = renderPanels[piece.panel] ?? (piece.panel as PanelId)
    const triangles = ShapeUtils.triangulateShape(contour, holes).flatMap((face) =>
      clipToPanel(
        face.map((index) => {
          const point = points[index]!
          return [(piece.panelOrigin[0] + point.x - print.x) / print.width, (piece.panelOrigin[1] + point.y - print.y) / print.height] as const
        }),
      ),
    )

    if (triangles.length > 0) {
      shapes[panel] = [...(shapes[panel] ?? []), ...triangles]
    }
  }

  return shapes
}
