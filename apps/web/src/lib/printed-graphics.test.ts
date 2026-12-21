import { describe, expect, test } from 'vitest'

import { GRAPHIC_ASSETS } from './graphics-library'
import { PRINTED_GRAPHICS, PRINTED_GRAPHIC_IDS, isPrintedGraphic } from './printed-graphics'

describe('printed pockets, buttons and zips', () => {
  test('every one is still in the catalogue, so saved designs keep theirs', () => {
    expect(PRINTED_GRAPHICS.map((asset) => asset.id)).toEqual([...PRINTED_GRAPHIC_IDS])
  })

  test('no pocket, button or zip graphic is left out', () => {
    const named = GRAPHIC_ASSETS.filter((asset) => /^detail-(pocket|button|zip)/.test(asset.id))
    expect(named.filter((asset) => !isPrintedGraphic(asset))).toEqual([])
  })
})
