import { type PlaceableLayer, layerBox } from './layer-hit'
import { roundPlacement } from './transform-fields'

/**
 * Several items at once (multi-select, 1 Dec): their boxes, the box round
 * them all, and where Align and Distribute put each one. Pure, in a panel's
 * own space: x 0…1 left to right, y 0…1 bottom to top, and `aspect` the
 * panel's height over its width (rotation happens on screen, so it needs
 * the panel's true shape).
 */

export type Bounds = { left: number; right: number; bottom: number; top: number }

export type AlignEdge = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom'

export type LayerMove = { layerId: string; x: number; y: number }

/** An item's upright box as drawn, rotation included, in panel shares. */
export function layerBounds({ layer, aspect }: { layer: PlaceableLayer; aspect: number }): Bounds {
  const box = layerBox({ layer })
  // On screen the box is width × (height · aspect) units; rotate there.
  const halfW = box.width / 2
  const halfH = (box.height * aspect) / 2
  const cos = Math.abs(Math.cos(layer.rotation))
  const sin = Math.abs(Math.sin(layer.rotation))
  const extentX = halfW * cos + halfH * sin
  const extentY = (halfW * sin + halfH * cos) / aspect

  return { left: layer.x - extentX, right: layer.x + extentX, bottom: layer.y - extentY, top: layer.y + extentY }
}

/** The box round all of them; null for none. */
export function unionBounds({ layers, aspect }: { layers: readonly PlaceableLayer[]; aspect: number }): Bounds | null {
  if (layers.length === 0) {
    return null
  }

  return layers
    .map((layer) => layerBounds({ layer, aspect }))
    .reduce((all, box) => ({
      left: Math.min(all.left, box.left),
      right: Math.max(all.right, box.right),
      bottom: Math.min(all.bottom, box.bottom),
      top: Math.max(all.top, box.top),
    }))
}

const clamp = (value: number) => roundPlacement({ value: Math.min(1, Math.max(0, value)) })

/**
 * Lines them up on one edge (or centre line) of the box round them all, as
 * any design app does. Items already there are left out.
 */
export function alignMoves({
  layers,
  edge,
  aspect,
}: {
  layers: readonly PlaceableLayer[]
  edge: AlignEdge
  aspect: number
}): LayerMove[] {
  const all = unionBounds({ layers, aspect })

  if (!all || layers.length < 2) {
    return []
  }

  return layers.flatMap((layer) => {
    const box = layerBounds({ layer, aspect })
    let { x, y } = layer

    if (edge === 'left') x += all.left - box.left
    if (edge === 'right') x += all.right - box.right
    if (edge === 'centre') x += (all.left + all.right) / 2 - (box.left + box.right) / 2
    if (edge === 'bottom') y += all.bottom - box.bottom
    if (edge === 'top') y += all.top - box.top
    if (edge === 'middle') y += (all.bottom + all.top) / 2 - (box.bottom + box.top) / 2

    const move = { layerId: layer.id, x: clamp(x), y: clamp(y) }
    return move.x === layer.x && move.y === layer.y ? [] : [move]
  })
}

/**
 * Equal gaps between them across (or up) the box round them all: the two
 * at the ends stay, those between move. Needs three or more.
 */
export function distributeMoves({
  layers,
  axis,
  aspect,
}: {
  layers: readonly PlaceableLayer[]
  axis: 'across' | 'up'
  aspect: number
}): LayerMove[] {
  if (layers.length < 3) {
    return []
  }

  const across = axis === 'across'
  const sorted = layers
    .map((layer) => ({ layer, box: layerBounds({ layer, aspect }) }))
    .sort((a, b) => (across ? a.box.left - b.box.left : a.box.bottom - b.box.bottom))
  const size = (box: Bounds) => (across ? box.right - box.left : box.top - box.bottom)
  const first = sorted[0]!.box
  const last = sorted.at(-1)!.box
  const span = across ? last.right - first.left : last.top - first.bottom
  const gap = (span - sorted.reduce((sum, entry) => sum + size(entry.box), 0)) / (sorted.length - 1)
  let at = across ? first.left : first.bottom

  return sorted.flatMap(({ layer, box }, index) => {
    const start = at
    at += size(box) + gap

    if (index === 0 || index === sorted.length - 1) {
      return []
    }

    const shift = start - (across ? box.left : box.bottom)
    const move = {
      layerId: layer.id,
      x: across ? clamp(layer.x + shift) : layer.x,
      y: across ? layer.y : clamp(layer.y + shift),
    }
    return move.x === layer.x && move.y === layer.y ? [] : [move]
  })
}

/** The items a drag-box touches, in the order given. */
export function marqueeHits({
  layers,
  rect,
  aspect,
}: {
  layers: readonly PlaceableLayer[]
  rect: Bounds
  aspect: number
}) {
  return layers.filter((layer) => {
    const box = layerBounds({ layer, aspect })
    return box.left <= rect.right && box.right >= rect.left && box.bottom <= rect.top && box.top >= rect.bottom
  })
}

/** Each item shifted by the same amount, kept on the panel, from where they started. */
export function shiftMoves({
  starts,
  dx,
  dy,
}: {
  starts: readonly { layerId: string; x: number; y: number }[]
  dx: number
  dy: number
}): LayerMove[] {
  // The whole selection stops at an edge together, so it keeps its shape.
  const minX = Math.min(...starts.map((start) => start.x))
  const maxX = Math.max(...starts.map((start) => start.x))
  const minY = Math.min(...starts.map((start) => start.y))
  const maxY = Math.max(...starts.map((start) => start.y))
  const sx = Math.min(1 - maxX, Math.max(-minX, dx))
  const sy = Math.min(1 - maxY, Math.max(-minY, dy))

  return starts.map((start) => ({ layerId: start.layerId, x: clamp(start.x + sx), y: clamp(start.y + sy) }))
}

/**
 * What the Group button does for these: 'ungroup' when they are one whole
 * group already, else 'group' when two or more can be grouped (images and
 * words), else nothing.
 */
export function groupAction({
  layers,
  wholeGroupSize,
}: {
  layers: readonly PlaceableLayer[]
  /** How many items the first one's group holds on its side (1 when it has none). */
  wholeGroupSize: number
}): 'group' | 'ungroup' | null {
  const groupable = layers.flatMap((layer) => (layer.kind === 'pattern' ? [] : [layer]))
  const group = groupable[0]?.group
  const oneGroup =
    group !== undefined &&
    groupable.length === layers.length &&
    groupable.every((layer) => layer.group === group) &&
    wholeGroupSize === layers.length

  if (oneGroup) {
    return 'ungroup'
  }

  return groupable.length >= 2 ? 'group' : null
}
