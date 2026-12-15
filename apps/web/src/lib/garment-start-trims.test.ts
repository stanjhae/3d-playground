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

  test('the trucker starts with six buttons down its centre line, from the collar’s V to the hem; its collar and chest pockets are the model’s own', () => {
    const trims = garmentStartTrims({ template: { id: 'trucker', version: 1 } })!
    expect(trims.collar).toBeUndefined()
    expect(trims.pockets).toBeUndefined()
    const resolved = resolveTemplate({ id: 'trucker', version: 1 })
    expect(resolved.ok).toBe(true)
    const frame = (resolved as { ok: true; manifest: TemplateManifest }).manifest.regions.front!.frame!
    const mm = { x: (frame.x1 - frame.x0) * 1000, y: (frame.y1 - frame.y0) * 1000 }
    const buttons = trims.buttons!.map((button) => ({ x: frame.x0 * 1000 + button.x * mm.x, y: frame.y0 * 1000 + button.y * mm.y }))

    expect(buttons).toHaveLength(6)
    for (const button of buttons) expect(Math.abs(button.x)).toBeLessThan(2)
    // The top one 4.6 cm under the collar's V (1.406 m, measured from the model), the last 4.9 cm above the hem.
    expect(buttons[0]!.y).toBeLessThan(1406 - 40)
    expect(buttons.at(-1)!.y - frame.y0 * 1000).toBeGreaterThan(40)
    // Evenly spaced.
    const gaps = buttons.slice(1).map((button, k) => buttons[k]!.y - button.y)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(2)
  })

  test('a new bomber design carries them and is valid; other garments start bare, as before', () => {
    const bomber = createEmptyCanonicalDocument({ templateId: 'bomber' })
    expect(bomber.trims?.fittings?.[0]?.kind).toBe('zip')
    expect(validateCanonicalDocument({ value: bomber }).ok).toBe(true)

    const trucker = createEmptyCanonicalDocument({ templateId: 'trucker' })
    expect(validateCanonicalDocument({ value: trucker }).ok).toBe(true)
    expect(trucker.trims?.buttons).toHaveLength(6)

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
