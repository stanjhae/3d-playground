import { describe, expect, test } from 'vitest'

import { layerBox, layerCornerPoints, layerHandleLocal, scaleCorner, scaleLayerByRatio, type PlaceableLayer } from './layer-hit'
import { TEXT_SCALE_MIN } from './layer-scale'
import { type GarmentButton, type GarmentPocket, TRIM_LIMITS, cornerRatio, editTrims, resizeTrimFromCorner, trimCornerPoints } from './trims/garment-trims'
import { createSurfaceMap, reachOnSurface } from './trims/surface-map'

/**
 * Corner handles on the 3D garment (client clips 8 and 13, 11 Dec) use the
 * flat side's resize maths: dragged the same way, an item or trim ends the
 * same size in 2D and in 3D.
 */

const graphic = (extra: Partial<PlaceableLayer> = {}) =>
  ({ id: 'g', kind: 'graphic', panel: 'front', src: 'data:image/png;base64,abc', x: 0.5, y: 0.5, scale: 0.2, rotation: 0, opacity: 1, visible: true, ...extra }) as PlaceableLayer
const word = (extra: Partial<PlaceableLayer> = {}) =>
  ({ id: 'w', kind: 'text', panel: 'front', content: 'HELLO', face: 'sans', color: '#000', x: 0.5, y: 0.5, scale: 0.1, rotation: 0, opacity: 1, visible: true, ...extra }) as PlaceableLayer

/** A camera seeing the panel square on: turned, scaled and moved, but not skewed. */
function screenOf({ turn, zoom, at }: { turn: number; zoom: number; at: { x: number; y: number } }) {
  return (point: { x: number; y: number }) => ({
    x: at.x + zoom * (point.x * Math.cos(turn) - point.y * Math.sin(turn)),
    y: at.y - zoom * (point.x * Math.sin(turn) + point.y * Math.cos(turn)),
  })
}

describe('an image or word dragged by a corner on the 3D garment', () => {
  test('the corners are the flat frame’s corners, turned with the item', () => {
    const layer = graphic({ rotation: 0.4 })
    const corners = layerCornerPoints({ layer })
    const centre = corners.reduce((sum, point) => ({ x: sum.x + point.x / 4, y: sum.y + point.y / 4 }), { x: 0, y: 0 })
    expect(centre.x).toBeCloseTo(layer.x, 9)
    expect(centre.y).toBeCloseTo(layer.y, 9)

    // Unturned, the bottom-right corner is where the flat side's scale handle is.
    const flat = graphic()
    const handle = layerHandleLocal({ layer: flat }).scale
    expect(layerCornerPoints({ layer: flat })[2].x).toBeCloseTo(flat.x + handle.x, 9)
    expect(layerCornerPoints({ layer: flat })[2].y).toBeCloseTo(flat.y + handle.y, 9)
    const box = layerBox({ layer: flat })
    expect(layerCornerPoints({ layer: flat })[0]).toEqual({ x: flat.x - box.width / 2, y: flat.y + box.height / 2 })
  })

  test.each([
    ['grown', 1.6],
    ['shrunk', 0.55],
  ])('%s along the diagonal, it ends the size the flat corner drag gives', (_, factor) => {
    for (const layer of [graphic(), graphic({ rotation: 0.7, scaleY: 0.3 }), word({ rotation: -0.3 })]) {
      const corner = layerCornerPoints({ layer })[2]
      const to = { x: layer.x + (corner.x - layer.x) * factor, y: layer.y + (corner.y - layer.y) * factor }
      const flat = scaleCorner({ layer, from: corner, to })

      const screen = screenOf({ turn: 0.3, zoom: 820, at: { x: 200, y: 400 } })
      const ratio = cornerRatio({ anchor: screen(layer), from: screen(corner), to: screen(to) })
      const onGarment = scaleLayerByRatio({ layer, ratio })

      expect(onGarment.scale).toBeCloseTo(flat.scale, 9)
      expect(onGarment.scaleY ?? onGarment.scale).toBeCloseTo(flat.scaleY ?? flat.scale, 9)
      expect(onGarment.x).toBe(layer.x)
      expect(onGarment.y).toBe(layer.y)
      expect(onGarment.rotation).toBe(layer.rotation)
    }
  })

  test('the proportions hold: a stretched image stays stretched by as much', () => {
    const layer = graphic({ scale: 0.2, scaleY: 0.1 })
    const edit = scaleLayerByRatio({ layer, ratio: 1.5 })
    expect(edit.scale).toBeCloseTo(0.3, 9)
    expect(edit.scaleY).toBeCloseTo(0.15, 9)
  })

  test('it keeps to the flat range: an image stops at 5%, a word at its own floor', () => {
    expect(scaleLayerByRatio({ layer: graphic({ scale: 0.1 }), ratio: 0.01 }).scale).toBeCloseTo(0.05, 9)
    expect(scaleLayerByRatio({ layer: graphic({ scale: 0.5 }), ratio: 5 }).scale).toBeCloseTo(0.8, 9)
    expect(scaleLayerByRatio({ layer: word({ scale: 0.1 }), ratio: 0.01 }).scale).toBeCloseTo(TEXT_SCALE_MIN, 9)
  })

  test('a word stops at its smallest legible size, unless it was already smaller', () => {
    expect(scaleLayerByRatio({ layer: word({ scale: 0.1 }), ratio: 0.1, least: 0.04 }).scale).toBeCloseTo(0.04, 9)
    expect(scaleLayerByRatio({ layer: word({ scale: 0.1 }), ratio: 0.8, least: 0.04 }).scale).toBeCloseTo(0.08, 9)
    // Already below it (made so on a flat side): it may grow, never shrink further.
    expect(scaleLayerByRatio({ layer: word({ scale: 0.03 }), ratio: 0.5, least: 0.04 }).scale).toBeCloseTo(0.03, 9)
    expect(scaleLayerByRatio({ layer: word({ scale: 0.03 }), ratio: 2, least: 0.04 }).scale).toBeCloseTo(0.06, 9)
  })
})

const SCALE = { mmX: 520, mmY: 640 }
const pocket: GarmentPocket = { id: 'pocket-1', panel: 'front', x: 0.4, y: 0.6, w: 120, h: 140, r: 15, sewn: ['right', 'bottom', 'left'] }
const button: GarmentButton = { id: 'button-1', panel: 'front', x: 0.5, y: 0.5, size: 15, color: '#2b2622' }

function apply(entry: GarmentPocket | GarmentButton, edit: ReturnType<typeof resizeTrimFromCorner>) {
  const result = editTrims({ trims: 'w' in entry ? { pockets: [entry] } : { buttons: [entry] }, edit })
  if (!result.ok) throw new Error(result.reason)
  return [...(result.trims?.pockets ?? []), ...(result.trims?.buttons ?? [])][0]!
}

describe('a pocket or button dragged by a corner', () => {
  test('the opposite corner stays put and the proportions hold', () => {
    for (let corner = 0; corner < 4; corner += 1) {
      const before = trimCornerPoints({ entry: pocket, scale: SCALE })
      const after = apply(pocket, resizeTrimFromCorner({ entry: pocket, corner, ratio: 1.5, scale: SCALE }))
      expect(after).toMatchObject({ w: 180, h: 210 })
      const now = trimCornerPoints({ entry: after as GarmentPocket, scale: SCALE })
      expect(now[(corner + 2) % 4].x).toBeCloseTo(before[(corner + 2) % 4].x, 3)
      expect(now[(corner + 2) % 4].y).toBeCloseTo(before[(corner + 2) % 4].y, 3)
    }
  })

  test('flat (millimetres) and 3D (screen pixels) measure the same drag the same', () => {
    for (const entry of [pocket, button]) {
      const corners = trimCornerPoints({ entry, scale: SCALE })
      const anchor = corners[0]
      const from = corners[2]
      const to = { x: anchor.x + (from.x - anchor.x) * 1.3, y: anchor.y + (from.y - anchor.y) * 1.3 }
      const mm = (at: { x: number; y: number }) => ({ x: at.x * SCALE.mmX, y: at.y * SCALE.mmY })
      const flat = resizeTrimFromCorner({ entry, corner: 2, ratio: cornerRatio({ anchor: mm(anchor), from: mm(from), to: mm(to) }), scale: SCALE })
      const screen = (at: { x: number; y: number }) => screenOf({ turn: -0.5, zoom: 2.1, at: { x: 30, y: 600 } })(mm(at))
      const onGarment = resizeTrimFromCorner({ entry, corner: 2, ratio: cornerRatio({ anchor: screen(anchor), from: screen(from), to: screen(to) }), scale: SCALE })
      expect(onGarment).toEqual(flat)
    }
  })

  test('one edit, so a drag is one undo step', () => {
    const edit = resizeTrimFromCorner({ entry: pocket, corner: 1, ratio: 1.2, scale: SCALE })
    expect(edit.type).toBe('pocket')
    expect(edit).toMatchObject({ patch: { w: 144, h: 168 } })
    expect(Object.keys((edit as { patch: object }).patch).sort()).toEqual(['h', 'w', 'x', 'y'])
  })

  test('the size keeps to its range with its proportions; Shift frees width and height', () => {
    const big = apply(pocket, resizeTrimFromCorner({ entry: pocket, corner: 2, ratio: 10, scale: SCALE })) as GarmentPocket
    expect(big.h).toBe(TRIM_LIMITS.pocketMm.max)
    expect(big.w).toBe(Math.round((120 * TRIM_LIMITS.pocketMm.max) / 140))
    const small = apply(pocket, resizeTrimFromCorner({ entry: pocket, corner: 2, ratio: 0, scale: SCALE })) as GarmentPocket
    expect(small.w).toBe(TRIM_LIMITS.pocketMm.min)
    expect(small.h).toBe(Math.round((140 * TRIM_LIMITS.pocketMm.min) / 120))
    const free = apply(pocket, resizeTrimFromCorner({ entry: pocket, corner: 2, ratio: 1.5, ratioY: 0.5, scale: SCALE })) as GarmentPocket
    expect(free).toMatchObject({ w: 180, h: 70 })
    expect((apply(button, resizeTrimFromCorner({ entry: button, corner: 0, ratio: 100, scale: SCALE })) as GarmentButton).size).toBe(TRIM_LIMITS.buttonMm.max)
    expect((apply(button, resizeTrimFromCorner({ entry: button, corner: 0, ratio: 2, scale: SCALE })) as GarmentButton).size).toBe(30)
  })
})

describe('a handle’s place on the garment', () => {
  // A flat square of cloth printing only the left half of the front panel.
  const rect = { u0: 0, v0: 0, u1: 0.5, v1: 1 }
  const quad = {
    positions: new Float32Array([0, 0, 0, 0.25, 0, 0, 0.25, 1, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    printUv: new Float32Array([0, 0, 0.25, 0, 0.25, 1, 0, 1]),
    index: new Uint16Array([0, 1, 2, 0, 2, 3]),
  }
  const map = createSurfaceMap({ parts: [quad], rects: { front: rect, back: rect, left: rect, right: rect } })

  test('a corner on the cloth is found where it is', () => {
    const reach = reachOnSurface({ map, panel: 'front', from: { x: 0.2, y: 0.5 }, to: { x: 0.4, y: 0.8 } })!
    expect(reach.past).toBe(1)
    // Panel x 0.4 is u 0.2 on this cloth, laid out at its UVs.
    expect(reach.point[0]).toBeCloseTo(0.2, 6)
    expect(reach.point[1]).toBeCloseTo(0.8, 6)
    expect(reach.normal[2]).toBeGreaterThan(0.99)
  })

  test('a corner past the cloth is the edge on the way to it, and how much further it is', () => {
    // The cloth ends at panel x 0.5 (u 0.25), give or take the seam snap (`surface-map.ts`).
    const reach = reachOnSurface({ map, panel: 'front', from: { x: 0.25, y: 0.5 }, to: { x: 0.75, y: 0.5 } })!
    expect(Math.abs(reach.point[0] - 0.25)).toBeLessThan(0.03)
    expect(reach.past).toBeGreaterThan(1.6)
    expect(reach.past).toBeLessThanOrEqual(2)
  })

  test('a corner off the panel is not clamped onto its edge', () => {
    const reach = reachOnSurface({ map, panel: 'front', from: { x: 0.2, y: 0.5 }, to: { x: 0.2, y: 1.5 } })!
    expect(reach.past).toBeCloseTo(2, 1)
  })

  test('nothing when the item’s centre is off the cloth', () => {
    expect(reachOnSurface({ map, panel: 'front', from: { x: 0.9, y: 0.5 }, to: { x: 0.95, y: 0.6 } })).toBeNull()
  })
})
