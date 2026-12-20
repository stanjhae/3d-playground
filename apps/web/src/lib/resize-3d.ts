import { type LayerEdge, type LayerEdit, type PlaceableLayer, layerBox, layerStretches, panelTrueAspect, panelTurn, scaleLayerByRatio, stretchEdge } from './layer-hit'
import { clampLayerScale } from './layer-scale'

/**
 * A resize on the 3D garment that doesn't keep proportions (client
 * feedback, 11 Dec, rough edges of 15 Dec): the flat side's own two ways,
 * measured on screen instead of on the panel.
 *
 * - **An edge** (a word's or an image's mid-side handle): only that side
 *   moves, the opposite edge stays put (`stretchEdge`, the flat side's W).
 * - **A corner with Shift**: width and height follow the pointer apart
 *   (`scaleCorner`'s `free`, Shift on a flat side), for words, images and
 *   pockets; never for a button or a print pattern, which stay square.
 *
 * The garment's surface curves and the camera sees it in perspective, so a
 * drag is read in the item's own axes as they fall on screen: the pointer's
 * offset from the fixed point is split along the item's projected width
 * and height (`axisRatios`), and each part compared with the same split at
 * the press.
 */

type Point = { x: number; y: number }

/** Below this many pixels an axis is seen edge-on and isn't trusted. */
const MIN_AXIS_PX = 4

/**
 * How far a drag has gone along each of the item's axes on screen: the
 * pointer's offset from `pivot` now and at the press, each split into
 * `across` (the item's width) and `up` (its height) parts; the ratios of
 * those parts (always positive). Null when the axes are seen edge-on or
 * run together (the item side-on), and then a drag stays proportional.
 */
export function axisRatios({ pivot, from, to, across, up }: { pivot: Point; from: Point; to: Point; across: Point; up: Point }) {
  const det = across.x * up.y - across.y * up.x
  const acrossLength = Math.hypot(across.x, across.y)
  const upLength = Math.hypot(up.x, up.y)

  // Edge-on, or the two axes nearly one line on screen (under about 6°).
  if (acrossLength < MIN_AXIS_PX || upLength < MIN_AXIS_PX || Math.abs(det) < acrossLength * upLength * 0.1) {
    return null
  }

  // Coordinates of a screen offset in the (across, up) basis.
  const split = (point: Point) => {
    const dx = point.x - pivot.x
    const dy = point.y - pivot.y
    return { a: (dx * up.y - dy * up.x) / det, b: (across.x * dy - across.y * dx) / det }
  }
  const start = split(from)
  const now = split(to)
  const ratio = (value: number, at: number) => Math.abs(value) / Math.max(1e-6, Math.abs(at))
  // A press almost on the pivot's line along one axis can't say how far along that axis it went: it keeps that side.
  return {
    x: Math.abs(start.a) < 1e-3 ? 1 : ratio(now.a, start.a),
    y: Math.abs(start.b) < 1e-3 ? 1 : ratio(now.b, start.b),
  }
}

/**
 * A corner dragged with Shift on the 3D garment: width and height scaled
 * apart about the centre, each kept in the layer's range, as the flat
 * side's free corner (`scaleCorner`). A word's height stops at its
 * smallest legible size (`least`), as a proportional drag does. A layer
 * that doesn't stretch (a print pattern) scales by the larger ratio,
 * proportions held.
 */
export function scaleLayerFree({ layer, ratioX, ratioY, least }: { layer: PlaceableLayer; ratioX: number; ratioY: number; least?: number }): Omit<LayerEdit, 'layerId'> {
  if (!layerStretches({ layer }) || layer.kind === 'pattern') {
    return scaleLayerByRatio({ layer, ratio: Math.max(ratioX, ratioY), least })
  }

  const tall = layer.scaleY ?? layer.scale
  const k = (ratio: number) => (Number.isFinite(ratio) ? Math.max(0, ratio) : 1)
  const floor = least === undefined ? 0 : Math.min(tall, least)
  return {
    x: layer.x,
    y: layer.y,
    rotation: layer.rotation,
    scale: clampLayerScale(layer.scale * k(ratioX), { kind: layer.kind }),
    scaleY: Math.max(floor, clampLayerScale(tall * k(ratioY), { kind: layer.kind })),
  }
}

/**
 * One edge of a word or an image dragged on the 3D garment: the side's
 * length becomes `ratio` times what it was (its distance on screen from
 * the opposite edge now over at the press), the opposite edge stays put.
 * The flat side's own edge drag (`stretchEdge`) does it, fed the panel
 * travel that gives that length, so the two clamp and place alike.
 */
export function stretchLayerByRatio({ layer, edge, ratio }: { layer: PlaceableLayer; edge: LayerEdge; ratio: number }): Omit<LayerEdit, 'layerId'> {
  const aspect = panelTrueAspect({ layer })
  const box = layerBox({ layer })
  const horizontal = edge === 'left' || edge === 'right'
  const sign = edge === 'right' || edge === 'top' ? 1 : -1
  const length = horizontal ? box.width * aspect : box.height
  const k = Number.isFinite(ratio) ? Math.max(0, ratio) : 1
  // The travel along the layer's own axis (true units) that makes the side `k` times as long.
  const along = sign * (k - 1) * length
  const turn = panelTurn({ layer })
  const cos = Math.cos(turn)
  const sin = Math.sin(turn)
  const [dx, dy] = horizontal ? [along * cos, along * sin] : [-along * sin, along * cos]
  return stretchEdge({ layer, edge, from: { x: layer.x, y: layer.y }, to: { x: layer.x + dx / aspect, y: layer.y + dy } })
}
