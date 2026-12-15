import { describe, expect, test } from 'vitest'

import { documentFromDesign } from './design-document'
import {
  garmentCanPaint,
  garmentPanels,
  garmentParts,
  garmentSrc,
  partLabel,
} from './garment-parts'
import { garmentCredit, listRailGarments } from './garments'

describe('garmentParts', () => {
  test('live column looks still offer the gown body', () => {
    expect(garmentParts({ garmentId: 'column' }).map((part) => part.id)).toEqual(
      ['body'],
    )
    expect(garmentParts({ garmentId: 'gown' }).map((part) => part.id)).toEqual([
      'body',
    ])
  })

  test('jacket keeps lining, collar, and hardware', () => {
    expect(garmentParts({ garmentId: 'jacket' }).map((part) => part.id)).toEqual([
      'body',
      'lining',
      'collar',
      'hardware',
    ])
  })

  test('shirt and skirt expose cloth and hardware', () => {
    expect(garmentParts({ garmentId: 'mixed' }).map((part) => part.id)).toEqual([
      'body',
      'skirt',
      'hardware',
    ])
  })

  test('coat and suit keep tailoring panels', () => {
    expect(garmentParts({ garmentId: 'coat' }).map((part) => part.id)).toEqual([
      'body',
      'hardware',
    ])
    expect(garmentParts({ garmentId: 'suit' }).map((part) => part.id)).toEqual([
      'body',
      'hardware',
    ])
    expect(garmentParts({ garmentId: 'slip' }).map((part) => part.id)).toEqual([
      'body',
    ])
  })
})

describe('partLabel', () => {
  test('reads the fashion panel from a prefixed mesh name', () => {
    expect(partLabel({ meshName: 'body-3' })).toBe('Body')
    expect(partLabel({ meshName: 'skirt-front' })).toBe('Skirt')
  })
})

describe('listRailGarments', () => {
  test('shows the house names and hides the jacket', () => {
    expect(listRailGarments().map((garment) => garment.id)).toEqual([
      'gown',
      'tee',
      'slip',
      'mixed',
      'coat',
      'suit',
      'hoodie',
      'overall',
      'tailored',
      'vest',
      'crop',
      'dress',
      'trousers',
      'bomber',
      'trucker',
      'field',
    ])
  })
})

describe('garmentCredit', () => {
  test('hides the house jacket and names the seated gown', () => {
    expect(garmentCredit({ garmentId: 'jacket' })).toBeUndefined()
    // Our own models, baked from their pattern recipes (roadmap D1).
    for (const garmentId of ['vest', 'crop', 'dress', 'trousers']) {
      expect(garmentCredit({ garmentId }), garmentId).toBeUndefined()
    }
    expect(garmentCredit({ garmentId: 'column' })?.label).toBe(
      'Gown by Style3D CG',
    )
    expect(garmentCredit({ garmentId: 'slip' })?.label).toBe(
      'Slip by Style3D CG',
    )
    expect(garmentCredit({ garmentId: 'coat' })?.label).toBe(
      'Jacket by Style3D CG',
    )
    expect(garmentCredit({ garmentId: 'suit' })?.label).toBe(
      'Suit by Style3D CG',
    )
    expect(garmentCredit({ garmentId: 'hoodie' })?.label).toBe(
      'Hoodie by Style3D CG',
    )
    expect(garmentCredit({ garmentId: 'overall' })?.label).toBe(
      'Overall dress by Style3D CG',
    )
    expect(garmentCredit({ garmentId: 'tailored' })?.label).toBe(
      'Tailored suit by Style3D CG (modified)',
    )
  })
})

describe('garment paint', () => {
  test('every garment with a template takes ink; the house jacket does not', () => {
    for (const garmentId of ['tee', 'gown', 'slip', 'mixed', 'coat', 'suit', 'hoodie', 'overall', 'tailored', 'vest', 'crop', 'dress', 'trousers']) {
      expect(garmentCanPaint({ garmentId }), garmentId).toBe(true)
    }
    expect(garmentCanPaint({ garmentId: 'jacket' })).toBe(false)
  })

  test('the tee sheet has four sides; sleeveless forms print front and back', () => {
    expect(garmentPanels({ garmentId: 'tee' }).map((panel) => panel.id)).toEqual(
      ['front', 'back', 'left', 'right'],
    )
    expect(garmentPanels({ garmentId: 'gown' }).map((panel) => panel.id)).toEqual(['front', 'back'])
    expect(garmentPanels({ garmentId: 'coat' }).map((panel) => panel.id)).toEqual(['front', 'back', 'left', 'right'])
  })
})

describe('garmentSrc', () => {
  test('maps each form onto its seated file', () => {
    expect(garmentSrc({ garmentId: 'column' })).toBe('/models/garment.glb')
    expect(garmentSrc({ garmentId: 'gown' })).toBe('/models/garment.glb')
    expect(garmentSrc({ garmentId: 'slip' })).toBe('/models/slip.glb')
    expect(garmentSrc({ garmentId: 'mixed' })).toBe('/models/mixed.glb')
    expect(garmentSrc({ garmentId: 'coat' })).toBe('/models/coat.glb')
    expect(garmentSrc({ garmentId: 'suit' })).toBe('/models/suit.glb')
    expect(garmentSrc({ garmentId: 'jacket' })).toBe('/models/jacket.glb')
    expect(garmentSrc({ garmentId: 'tee' })).toBe('/models/tee.glb')
    expect(
      garmentSrc({ garmentId: 'tee', structural: { neck: 'v' } }),
    ).toBe('/models/tee-v.glb')
    expect(garmentSrc({ garmentId: 'missing' })).toBe('/models/garment.glb')
  })

  test('a look with a V and no ink still seats a V', () => {
    const document = documentFromDesign({
      design: {
        garmentId: 'tee',
        overrides: [],
        structural: { neck: 'v' },
      },
    })

    expect(document.structural).toEqual({ neck: 'v' })
    expect(
      garmentSrc({
        garmentId: 'tee',
        structural: document.structural,
      }),
    ).toBe('/models/tee-v.glb')
  })
})
