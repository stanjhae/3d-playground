import { describe, expect, test } from 'vitest'

import { colourwayHasPicture, leadPicture, publishedPicturePlan } from './published-pictures'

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
        { id: 'red', kind: 'colourway_2' },
        { id: 'blue', kind: 'colourway_3' },
        { id: 'green', kind: 'colourway_4' },
      ],
    })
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
