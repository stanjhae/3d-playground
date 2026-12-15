import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { garmentStartTrims } from './garment-start-trims'
import { patternTemplateFor } from './pattern/templates'
import { resolveTemplate, type TemplateManifest } from './template-manifest'

/** A point of a piece, in its panel's print frame (mm, y up). */
function framePoint({ templateId, piece, point }: { templateId: string; piece: string; point: string }) {
  const template = patternTemplateFor({ templateId, templateVersion: 1 })!
  const found = template.pattern.pieces.find((entry) => entry.id === piece)!
  const at = found.outline!.find((entry) => entry.id === point)!
  return { x: at.x + found.panelOrigin![0], y: at.y + found.panelOrigin![1], frame: template.frames[found.panel!]! }
}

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

  test('the trucker starts with a pointed collar, a button front, two flap chest pockets and its waistband tabs, each where its cloth is', () => {
    const trims = garmentStartTrims({ template: { id: 'trucker', version: 1 } })!
    expect(trims.collar?.style).toBe('shirt')
    const yoke = framePoint({ templateId: 'trucker', piece: 'frontYoke', point: 'neckC' })
    const band = framePoint({ templateId: 'trucker', piece: 'bandFront', point: 'bandBL' })
    const bandTop = framePoint({ templateId: 'trucker', piece: 'bandFront', point: 'bandTL' })
    const seam = framePoint({ templateId: 'trucker', piece: 'frontYoke', point: 'armRm' })
    const panelSeam = framePoint({ templateId: 'trucker', piece: 'frontSideR', point: 'panelRT' })
    const { frame } = yoke
    const mm = ({ x, y }: { x: number; y: number }) => ({ x: x * frame.width, y: y * frame.height })

    // The front's buttons run down the centre front, below the neckline, the last on the waistband.
    const front = trims.buttons!.filter((button) => button.x === 0.5).map(mm)
    expect(front.length).toBe(6)
    expect(Math.max(...front.map((button) => button.y))).toBeLessThan(yoke.y)
    expect(front.at(-1)!.y).toBeGreaterThan(band.y)
    expect(front.at(-1)!.y).toBeLessThan(bandTop.y)

    const [right, left, ...tabs] = trims.pockets!
    // Each chest pocket hangs from the yoke seam on its side panel, clear of the panel seam and the centre front.
    for (const pocket of [right!, left!]) {
      const at = mm(pocket)
      expect(Math.abs(at.y + pocket.h / 2 - seam.y)).toBeLessThan(10)
      expect(pocket.flap?.button).toBe(true)
    }
    expect(mm(right!).x + right!.w / 2).toBeLessThan(panelSeam.x)
    expect(mm(left!).x).toBeCloseTo(frame.width - mm(right!).x, 0)
    // The tabs are labels sewn all round on the waistband, a button on each.
    for (const tab of tabs) {
      expect(tab.style).toBe('label')
      expect(mm(tab).y).toBeGreaterThan(band.y)
      expect(mm(tab).y).toBeLessThan(bandTop.y)
      expect(trims.buttons!.some((button) => button.x === tab.x && button.y === tab.y)).toBe(true)
    }
  })

  test('a new bomber design carries them and is valid; other garments start bare, as before', () => {
    const bomber = createEmptyCanonicalDocument({ templateId: 'bomber' })
    expect(bomber.trims?.fittings?.[0]?.kind).toBe('zip')
    expect(validateCanonicalDocument({ value: bomber }).ok).toBe(true)

    const trucker = createEmptyCanonicalDocument({ templateId: 'trucker' })
    expect(validateCanonicalDocument({ value: trucker }).ok).toBe(true)
    expect(trucker.trims?.pockets).toHaveLength(4)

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
