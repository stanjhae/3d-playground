import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { garmentStartTrims } from './garment-start-trims'
import { resolveTemplate, type TemplateManifest } from './template-manifest'

describe('the trims a new design starts with', () => {
  test('the bomber starts with a front zip down its centre line, from the hem to the collar’s front edge; its collar is the model’s own', () => {
    const trims = garmentStartTrims({ template: { id: 'bomber', version: 1 } })!
    expect(trims.collar).toBeUndefined()
    const zip = trims.fittings!.find((fitting) => fitting.kind === 'zip')!
    const resolved = resolveTemplate({ id: 'bomber', version: 1 })
    expect(resolved.ok).toBe(true)
    const frame = (resolved as { ok: true; manifest: TemplateManifest }).manifest.regions.front!.frame!
    const mm = { x: (frame.x1 - frame.x0) * 1000, y: (frame.y1 - frame.y0) * 1000 }

    expect(zip.panel).toBe('front')
    // On the body's centre line (x = 0), to the millimetre or two.
    expect(Math.abs(frame.x0 * 1000 + zip.x * mm.x)).toBeLessThan(2)
    // From the hem (the frame's foot) up to the collar's front edge, 1.467 m up (measured from the model).
    expect(Math.abs(zip.y * mm.y - zip.w / 2)).toBeLessThan(2)
    expect(Math.abs(frame.y0 * 1000 + zip.y * mm.y + zip.w / 2 - 1467)).toBeLessThan(3)
  })

  test('a new bomber design carries them and is valid; other garments start bare, as before', () => {
    const bomber = createEmptyCanonicalDocument({ templateId: 'bomber' })
    expect(bomber.trims?.fittings?.[0]?.kind).toBe('zip')
    expect(validateCanonicalDocument({ value: bomber }).ok).toBe(true)

    for (const templateId of ['tee-crew-short', 'coat', 'vest'] as const) {
      expect(createEmptyCanonicalDocument({ templateId }).trims).toBeUndefined()
    }
  })

  test('each design gets its own copy', () => {
    const one = garmentStartTrims({ template: { id: 'bomber', version: 1 } })!
    one.fittings![0]!.w = 10
    expect(garmentStartTrims({ template: { id: 'bomber', version: 1 } })!.fittings![0]!.w).toBe(602)
  })
})
