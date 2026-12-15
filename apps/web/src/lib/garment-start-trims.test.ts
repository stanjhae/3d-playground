import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { garmentStartTrims } from './garment-start-trims'
import { patternTemplateFor } from './pattern/templates'

/** A point of a piece, in its panel's print frame (mm, y up). */
function framePoint({ templateId, piece, point }: { templateId: string; piece: string; point: string }) {
  const template = patternTemplateFor({ templateId, templateVersion: 1 })!
  const found = template.pattern.pieces.find((entry) => entry.id === piece)!
  const at = found.outline!.find((entry) => entry.id === point)!
  return { x: at.x + found.panelOrigin![0], y: at.y + found.panelOrigin![1], frame: template.frames[found.panel!]! }
}

describe('the trims a new design starts with', () => {
  test('the bomber starts with its rib collar and a front zip from the neckline to the foot of its hem band', () => {
    const trims = garmentStartTrims({ template: { id: 'bomber', version: 1 } })!
    expect(trims.collar).toEqual({ style: 'rib', height: 45 })

    const zip = trims.fittings!.find((fitting) => fitting.kind === 'zip')!
    const neck = framePoint({ templateId: 'bomber', piece: 'front', point: 'neckC' })
    const foot = framePoint({ templateId: 'bomber', piece: 'bandFront', point: 'bandBL' })
    const { frame } = neck

    // Down the centre front.
    expect(zip.panel).toBe('front')
    expect(zip.x).toBe(0.5)
    // Neckline to band foot, to the millimetre or two.
    expect(Math.abs(zip.w - (neck.y - foot.y))).toBeLessThan(2)
    expect(Math.abs(zip.y * frame.height - (neck.y + foot.y) / 2)).toBeLessThan(2)
  })

  test('a new bomber design carries them and is valid; other garments start bare, as before', () => {
    const bomber = createEmptyCanonicalDocument({ templateId: 'bomber' })
    expect(bomber.trims?.collar?.style).toBe('rib')
    expect(validateCanonicalDocument({ value: bomber }).ok).toBe(true)

    for (const templateId of ['tee-crew-short', 'coat', 'vest'] as const) {
      expect(createEmptyCanonicalDocument({ templateId }).trims).toBeUndefined()
    }
  })

  test('each design gets its own copy', () => {
    const one = garmentStartTrims({ template: { id: 'bomber', version: 1 } })!
    one.collar!.height = 10
    expect(garmentStartTrims({ template: { id: 'bomber', version: 1 } })!.collar!.height).toBe(45)
  })
})
