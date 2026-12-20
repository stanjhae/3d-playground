import { describe, expect, test } from 'vitest'

import { layerBox, layerCornerPoints, panelTrueAspect, scaleCorner, stretchEdge, type PlaceableLayer } from './layer-hit'
import { LAYER_SCALE_RANGE } from './layer-scale'
import { axisRatios, scaleLayerFree, stretchLayerByRatio } from './resize-3d'
import { type GarmentButton, type GarmentPocket, resizeTrimFromCorner } from './trims/garment-trims'

/**
 * A resize on the 3D garment that doesn't keep proportions (rough edges,
 * 15 Dec): before, a 3D corner only scaled an item evenly, and a free
 * resize was the flat side's alone. Dragged the same way on the cloth, an
 * edge or a Shift corner ends the item the size its flat side gives.
 */

const graphic = (extra: Partial<PlaceableLayer> = {}) =>
  ({ id: 'g', kind: 'graphic', panel: 'front', src: 'data:image/png;base64,abc', x: 0.5, y: 0.5, scale: 0.2, rotation: 0, opacity: 1, visible: true, ...extra }) as PlaceableLayer
const word = (extra: Partial<PlaceableLayer> = {}) =>
  ({ id: 'w', kind: 'text', panel: 'front', content: 'HELLO', face: 'sans', color: '#000', x: 0.5, y: 0.5, scale: 0.1, rotation: 0, opacity: 1, visible: true, ...extra }) as PlaceableLayer
const print = (extra: Partial<PlaceableLayer> = {}) =>
  ({ id: 'p', kind: 'pattern', panel: 'front', patternId: 'dots', color: '#000', x: 0.5, y: 0.5, scale: 0.2, rotation: 0, opacity: 1, visible: true, ...extra }) as unknown as PlaceableLayer

/** A camera seeing the panel in perspective-free skew: turned, squashed across and sheared (cloth seen at 3/4). */
function screenOf({ turn, squash, shear }: { turn: number; squash: number; shear: number }) {
  return (point: { x: number; y: number }) => {
    const x = point.x * 400 * squash + point.y * 400 * shear
    const y = -point.y * 400
    return { x: 300 + x * Math.cos(turn) - y * Math.sin(turn), y: 200 + x * Math.sin(turn) + y * Math.cos(turn) }
  }
}

describe('the drag read along the item’s own axes on screen', () => {
  test('a pointer moved along one axis changes only that axis, however the cloth is seen', () => {
    for (const view of [screenOf({ turn: 0, squash: 1, shear: 0 }), screenOf({ turn: 0.5, squash: 0.45, shear: 0.3 })]) {
      const layer = graphic({ rotation: 0.3 })
      const [tl, tr, br, bl] = layerCornerPoints({ layer }).map(view)
      const across = { x: tr!.x - tl!.x, y: tr!.y - tl!.y }
      const up = { x: tl!.x - bl!.x, y: tl!.y - bl!.y }
      const pivot = view({ x: layer.x, y: layer.y })
      const from = br!
      // Half as far again across, the same height.
      const to = { x: from.x + across.x * 0.25, y: from.y + across.y * 0.25 }
      const ratios = axisRatios({ pivot, from, to, across, up })!
      expect(ratios.x).toBeCloseTo(1.5, 6)
      expect(ratios.y).toBeCloseTo(1, 6)
    }
  })

  test('side-on (the axes one line on screen), it can’t say, and the drag stays proportional', () => {
    expect(axisRatios({ pivot: { x: 0, y: 0 }, from: { x: 10, y: 10 }, to: { x: 20, y: 20 }, across: { x: 50, y: 0 }, up: { x: 50, y: 2 } })).toBeNull()
    expect(axisRatios({ pivot: { x: 0, y: 0 }, from: { x: 10, y: 10 }, to: { x: 20, y: 20 }, across: { x: 2, y: 0 }, up: { x: 0, y: 50 } })).toBeNull()
  })
})

describe('an edge dragged on the 3D garment (a word’s or an image’s side handle)', () => {
  test.each(['left', 'right', 'top', 'bottom'] as const)('the %s edge: as the flat side’s edge drag, the opposite edge staying put', (edge) => {
    for (const layer of [graphic(), graphic({ rotation: 0.6, scaleY: 0.3, surface: { panelAspect: 0.8, stretchY: 1 } } as Partial<PlaceableLayer>), graphic({ rotation: -0.4, scaleY: 0.12 })]) {
      const ratio = 1.4
      const box = layerBox({ layer })
      const aspect = panelTrueAspect({ layer })
      const horizontal = edge === 'left' || edge === 'right'
      const sign = edge === 'right' || edge === 'top' ? 1 : -1
      const length = horizontal ? box.width * aspect : box.height
      const along = sign * (ratio - 1) * length
      // Panel axes have y up; a rotation is clockwise.
      const turn = -layer.rotation
      const [dx, dy] = horizontal ? [along * Math.cos(turn), along * Math.sin(turn)] : [-along * Math.sin(turn), along * Math.cos(turn)]
      const flat = stretchEdge({ layer, edge, from: { x: 0.3, y: 0.3 }, to: { x: 0.3 + dx / aspect, y: 0.3 + dy } })
      const garment = stretchLayerByRatio({ layer, edge, ratio })
      expect(garment.scale).toBeCloseTo(flat.scale, 9)
      expect(garment.scaleY!).toBeCloseTo(flat.scaleY!, 9)
      expect(garment.x).toBeCloseTo(flat.x, 9)
      expect(garment.y).toBeCloseTo(flat.y, 9)

      // Only that side grew: the other dimension is untouched, and the side across keeps its place.
      const before = layerCornerPoints({ layer })
      const after = layerCornerPoints({ layer: { ...layer, ...garment } as PlaceableLayer })
      const kept = { top: [2, 3], bottom: [0, 1], left: [1, 2], right: [3, 0] }[edge]
      for (const corner of kept) {
        expect(after[corner]!.x).toBeCloseTo(before[corner]!.x, 6)
        expect(after[corner]!.y).toBeCloseTo(before[corner]!.y, 6)
      }
      if (horizontal) expect(garment.scaleY!).toBeCloseTo((layer as { scaleY?: number }).scaleY ?? layer.scale, 9)
      else expect(garment.scale).toBeCloseTo(layer.scale, 9)
    }
  })
})

describe('a corner dragged with Shift on the 3D garment', () => {
  test('an image or word: width and height apart, as the flat side’s free corner, about the centre', () => {
    for (const layer of [graphic(), word({ scaleY: 0.12 })]) {
      const free = scaleLayerFree({ layer, ratioX: 1.5, ratioY: 0.8 })
      // The flat free corner, dragged from the corner to 1.5 across and 0.8 up from the centre.
      const corner = layerCornerPoints({ layer })[2]
      const to = { x: layer.x + (corner.x - layer.x) * 1.5, y: layer.y + (corner.y - layer.y) * 0.8 }
      const flat = scaleCorner({ layer, from: corner, to, free: true })
      expect(free.scale).toBeCloseTo(flat.scale, 9)
      expect(free.scaleY!).toBeCloseTo(flat.scaleY!, 9)
      expect({ x: free.x, y: free.y }).toEqual({ x: layer.x, y: layer.y })
    }
  })

  test('each side kept in range, and a word no shorter than legible', () => {
    const huge = scaleLayerFree({ layer: graphic(), ratioX: 100, ratioY: 0.0001 })
    expect(huge.scale).toBe(LAYER_SCALE_RANGE.max)
    expect(huge.scaleY).toBeGreaterThan(0)
    const legible = scaleLayerFree({ layer: word(), ratioX: 1, ratioY: 0.01, least: 0.07 })
    expect(legible.scaleY).toBe(0.07)
  })

  test('a print pattern stays square: the larger ratio, proportions held', () => {
    const square = scaleLayerFree({ layer: print(), ratioX: 1.5, ratioY: 0.8 })
    expect(square.scale).toBeCloseTo(0.3, 9)
    expect(square.scaleY).toBeUndefined()
  })

  test('a pocket takes it, about its opposite corner; a button stays round', () => {
    const scale = { mmX: 500, mmY: 700 }
    const pocket: GarmentPocket = { id: 'p', panel: 'front', x: 0.5, y: 0.5, w: 120, h: 140, r: 10, sewn: ['left', 'bottom', 'right'] }
    const free = resizeTrimFromCorner({ entry: pocket, corner: 2, ratio: 1.5, ratioY: 0.8, scale })
    expect(free.type === 'pocket' && free.patch).toMatchObject({ w: 180, h: 112 })
    const button: GarmentButton = { id: 'b', panel: 'front', x: 0.5, y: 0.5, size: 20, color: '#000' }
    const round = resizeTrimFromCorner({ entry: button, corner: 2, ratio: 1.5, scale })
    expect(round.type === 'button' && round.patch.size).toBe(30)
  })
})
