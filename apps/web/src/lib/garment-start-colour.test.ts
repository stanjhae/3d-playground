import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument } from './canonical-document'
import { toRenderDocument } from './render-projection'
import { listRailGarments } from './garments'
import { templateForGarment } from './template-manifest'

describe('starting colours', () => {
  test('every garment a new design can start from opens white', () => {
    for (const garment of listRailGarments()) {
      const template = templateForGarment({ garmentId: garment.id })

      if (template) {
        expect(createEmptyCanonicalDocument({ templateId: template.id }).base, garment.id).toEqual({ kind: 'solid', color: '#ffffff' })
      }
    }
  })

  // The colour is written into each design when it is made (`base.color`), so the template's new white doesn't reach it.
  test.each([
    ['bomber', '#6f7556'],
    ['trucker', '#3f5f86'],
  ] as const)('a %s saved in its old colour still renders in it', (id, color) => {
    const saved = { ...createEmptyCanonicalDocument({ templateId: id }), base: { kind: 'solid' as const, color: color as `#${string}` } }
    expect(toRenderDocument({ document: saved }).document.overrides).toEqual([{ meshName: 'body', color, roughness: 0.86, metalness: 0 }])
  })
})
