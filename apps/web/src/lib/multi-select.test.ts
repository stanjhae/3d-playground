import { describe, expect, it } from 'vitest'

import type { GraphicLayer } from './design-document'
import { layerBox } from './layer-hit'
import { alignMoves, distributeMoves, groupAction, layerBounds, marqueeHits, shiftMoves, unionBounds } from './multi-select'

function mark({ id, x, y, scale = 0.2, rotation = 0 }: { id: string; x: number; y: number; scale?: number; rotation?: number }) {
  return {
    id,
    kind: 'graphic',
    panel: 'front',
    graphicId: 'star',
    src: '/graphics/star.svg',
    aspect: 1,
    x,
    y,
    scale,
    rotation,
    opacity: 1,
    visible: true,
  } as unknown as GraphicLayer
}

describe('layerBounds', () => {
  it('is the item’s own box when upright', () => {
    const layer = mark({ id: 'a', x: 0.5, y: 0.5 })
    const box = layerBox({ layer })
    expect(layerBounds({ layer, aspect: 1 })).toEqual({
      left: 0.5 - box.width / 2,
      right: 0.5 + box.width / 2,
      bottom: 0.5 - box.height / 2,
      top: 0.5 + box.height / 2,
    })
  })

  it('grows when turned', () => {
    const upright = layerBounds({ layer: mark({ id: 'a', x: 0.5, y: 0.5 }), aspect: 1 })
    const turned = layerBounds({ layer: mark({ id: 'a', x: 0.5, y: 0.5, rotation: Math.PI / 4 }), aspect: 1 })
    expect(turned.right - turned.left).toBeGreaterThan(upright.right - upright.left)
  })
})

describe('alignMoves', () => {
  const a = mark({ id: 'a', x: 0.3, y: 0.4 })
  const b = mark({ id: 'b', x: 0.6, y: 0.7 })

  it('lines items up on the left edge of the box round them', () => {
    const moves = alignMoves({ layers: [a, b], edge: 'left', aspect: 1 })
    expect(moves).toEqual([{ layerId: 'b', x: 0.3, y: 0.7 }])
  })

  it('centres them on the box’s middle', () => {
    const all = unionBounds({ layers: [a, b], aspect: 1 })!
    const moves = alignMoves({ layers: [a, b], edge: 'centre', aspect: 1 })
    const centre = (all.left + all.right) / 2
    expect(moves.map((move) => move.x)).toEqual([centre, centre].map((value) => Math.round(value * 1e4) / 1e4))
  })

  it('does nothing for a single item', () => {
    expect(alignMoves({ layers: [a], edge: 'top', aspect: 1 })).toEqual([])
  })
})

describe('distributeMoves', () => {
  it('evens the gaps, leaving the two at the ends', () => {
    const layers = [mark({ id: 'a', x: 0.2, y: 0.5 }), mark({ id: 'b', x: 0.3, y: 0.5 }), mark({ id: 'c', x: 0.8, y: 0.5 })]
    expect(distributeMoves({ layers, axis: 'across', aspect: 1 })).toEqual([{ layerId: 'b', x: 0.5, y: 0.5 }])
  })

  it('needs three', () => {
    expect(distributeMoves({ layers: [mark({ id: 'a', x: 0.2, y: 0.5 }), mark({ id: 'b', x: 0.4, y: 0.5 })], axis: 'up', aspect: 1 })).toEqual([])
  })
})

describe('marqueeHits', () => {
  it('finds the items a box touches', () => {
    const layers = [mark({ id: 'a', x: 0.2, y: 0.2, scale: 0.05 }), mark({ id: 'b', x: 0.8, y: 0.8, scale: 0.05 })]
    expect(marqueeHits({ layers, rect: { left: 0, right: 0.5, bottom: 0, top: 0.5 }, aspect: 1 }).map((layer) => layer.id)).toEqual(['a'])
  })
})

describe('shiftMoves', () => {
  it('moves them all by the same amount, stopping together at an edge', () => {
    const moves = shiftMoves({
      starts: [
        { layerId: 'a', x: 0.1, y: 0.5 },
        { layerId: 'b', x: 0.3, y: 0.5 },
      ],
      dx: -0.5,
      dy: 0,
    })
    expect(moves).toEqual([
      { layerId: 'a', x: 0, y: 0.5 },
      { layerId: 'b', x: 0.2, y: 0.5 },
    ])
  })
})

describe('groupAction', () => {
  const grouped = (id: string) => ({ ...mark({ id, x: 0.5, y: 0.5 }), group: 'group-1' }) as GraphicLayer

  it('offers Group for two or more loose items', () => {
    expect(groupAction({ layers: [mark({ id: 'a', x: 0.2, y: 0.2 }), mark({ id: 'b', x: 0.4, y: 0.4 })], wholeGroupSize: 1 })).toBe('group')
  })

  it('offers Ungroup for one whole group', () => {
    expect(groupAction({ layers: [grouped('a'), grouped('b')], wholeGroupSize: 2 })).toBe('ungroup')
  })

  it('offers Group again for part of a group with something else', () => {
    expect(groupAction({ layers: [grouped('a'), mark({ id: 'c', x: 0.1, y: 0.1 })], wholeGroupSize: 2 })).toBe('group')
  })
})
