import { describe, expect, test } from 'vitest'

import { colourwayHasPicture, leadPicture, publishedPicturePlan, tilePicture } from './published-pictures'

const FRONT = '/front'
const LOOK = '/look'
const BASE = { view_front: FRONT, view_three_quarter: '/tq', view_back: '/back' }
const COLOURWAYS = [{ id: 'first' }, { id: 'red' }, { id: 'blue' }]

describe('publishedPicturePlan', () => {
  test('a design alone adds nothing to the five views', () => {
    expect(publishedPicturePlan({ wearsFigure: false, colourwayIds: [] })).toEqual({ look: false, colourways: [] })
  })

  test('a figure adds the look; each colourway after the first adds its own picture', () => {
    expect(publishedPicturePlan({ wearsFigure: true, colourwayIds: ['first', 'red', 'blue', 'green'] })).toEqual({
      look: true,
      colourways: [
        { id: 'red', kind: 'colourway_2', backKind: 'colourway_2_back' },
        { id: 'blue', kind: 'colourway_3', backKind: 'colourway_3_back' },
        { id: 'green', kind: 'colourway_4', backKind: 'colourway_4_back' },
      ],
    })
  })
})

describe('tilePicture', () => {
  const tile = ({ renders, kind, shown }: { renders: Parameters<typeof tilePicture>[0]['renders']; kind: Parameters<typeof tilePicture>[0]['kind']; shown: string | null }) =>
    tilePicture({ renders, colourways: COLOURWAYS, shown, kind })

  test('the back tile follows the colourway picked, as the lead tile does', () => {
    const renders = { ...BASE, colourway_2: '/red', colourway_2_back: '/red-back' }

    expect(tile({ renders, kind: 'view_front', shown: 'red' })).toEqual({ src: '/red', follows: true })
    expect(tile({ renders, kind: 'view_back', shown: 'red' })).toEqual({ src: '/red-back', follows: true })
    // The three-quarter view has no colourway picture: it stays as drawn.
    expect(tile({ renders, kind: 'view_three_quarter', shown: 'red' })).toEqual({ src: '/tq', follows: false })
    // The first colourway is the design as drawn.
    expect(tile({ renders, kind: 'view_back', shown: 'first' })).toEqual({ src: '/back', follows: false })
    expect(tile({ renders, kind: 'view_back', shown: null })).toEqual({ src: '/back', follows: false })
  })

  test('on a figure, the figure tiles follow and the garment views stay as drawn', () => {
    const renders = { ...BASE, look_front: LOOK, look_back: '/look-back', colourway_2: '/red', colourway_2_back: '/red-back' }

    expect(tile({ renders, kind: 'look_front', shown: 'red' })).toEqual({ src: '/red', follows: true })
    expect(tile({ renders, kind: 'look_back', shown: 'red' })).toEqual({ src: '/red-back', follows: true })
    expect(tile({ renders, kind: 'view_front', shown: 'red' })).toEqual({ src: FRONT, follows: false })
    expect(tile({ renders, kind: 'view_back', shown: 'red' })).toEqual({ src: '/back', follows: false })
  })

  test('a colourway published without its back (before colourway backs) keeps the first back', () => {
    const renders = { ...BASE, colourway_2: '/red' }

    expect(tile({ renders, kind: 'view_front', shown: 'red' })).toEqual({ src: '/red', follows: true })
    expect(tile({ renders, kind: 'view_back', shown: 'red' })).toEqual({ src: '/back', follows: false })
    expect(tile({ renders, kind: 'view_back', shown: 'blue' })).toEqual({ src: '/back', follows: false })
  })
})

describe('leadPicture', () => {
  test('an older publication leads with its front view, whatever colourway is picked', () => {
    expect(leadPicture({ renders: BASE })).toBe(FRONT)
    expect(leadPicture({ renders: BASE, colourways: COLOURWAYS, shown: 'red' })).toBe(FRONT)
    expect(colourwayHasPicture({ renders: BASE, colourways: COLOURWAYS, shown: 'red' })).toBe(false)
  })

  test('a published look leads with the figure', () => {
    expect(leadPicture({ renders: { ...BASE, look_front: LOOK } })).toBe(LOOK)
  })

  test('the pictures follow the colourway picked when it has a picture', () => {
    const renders = { ...BASE, look_front: LOOK, colourway_2: '/red' }

    expect(leadPicture({ renders, colourways: COLOURWAYS, shown: 'red' })).toBe('/red')
    expect(colourwayHasPicture({ renders, colourways: COLOURWAYS, shown: 'red' })).toBe(true)
    // The first colourway is the design as drawn; one without a picture falls back to the lead.
    expect(leadPicture({ renders, colourways: COLOURWAYS, shown: 'first' })).toBe(LOOK)
    expect(colourwayHasPicture({ renders, colourways: COLOURWAYS, shown: 'first' })).toBe(true)
    expect(leadPicture({ renders, colourways: COLOURWAYS, shown: 'blue' })).toBe(LOOK)
    expect(colourwayHasPicture({ renders, colourways: COLOURWAYS, shown: 'blue' })).toBe(false)
  })
})
