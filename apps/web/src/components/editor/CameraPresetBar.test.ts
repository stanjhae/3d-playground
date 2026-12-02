import { describe, expect, test } from 'vitest'

import { GARMENTS, garmentPanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { cameraBarPresets } from './CameraPresetBar'

describe('the camera bar', () => {
  test('the tee keeps all six views, in the same order and names', () => {
    expect(cameraBarPresets({ garmentId: 'tee' })).toEqual([
      { id: 'front', label: HOUSE_COPY.angleFront },
      { id: 'threeQuarter', label: HOUSE_COPY.angleThreeQuarter },
      { id: 'back', label: HOUSE_COPY.angleBack },
      { id: 'left', label: HOUSE_COPY.wearerRight },
      { id: 'right', label: HOUSE_COPY.wearerLeft },
      { id: 'orbit', label: HOUSE_COPY.angleOrbit },
    ])
  })

  test('a garment without sleeves offers no sleeve views (2 Dec audit: a gown)', () => {
    for (const garmentId of ['gown', 'slip', 'dress', 'overall', 'vest', 'trousers']) {
      expect(cameraBarPresets({ garmentId }).map(({ id }) => id), garmentId).toEqual(['front', 'threeQuarter', 'back', 'orbit'])
    }
  })

  test('each sleeve view has the same wearer-side name as its panel, on every garment', () => {
    for (const garment of GARMENTS) {
      const presets = cameraBarPresets({ garmentId: garment.id })
      const sleeves = garmentPanels({ garmentId: garment.id }).filter(({ id }) => id === 'left' || id === 'right')

      expect(presets.filter(({ id }) => id === 'left' || id === 'right'), garment.id).toEqual(sleeves)
    }
  })
})
