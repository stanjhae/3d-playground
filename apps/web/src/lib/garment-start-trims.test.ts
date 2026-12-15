import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { garmentStartTrims } from './garment-start-trims'
import { ZIP_TAPE_MM } from './trims/garment-trims'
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

  test('the field jacket starts with a stand collar, a concealed front and four flap pockets about its waist seam', () => {
    const trims = garmentStartTrims({ template: { id: 'field', version: 1 } })!
    expect(trims.collar?.style).toBe('rib')
    const neck = framePoint({ templateId: 'field', piece: 'frontUpper', point: 'neckC' })
    const hem = framePoint({ templateId: 'field', piece: 'frontLower', point: 'hemL' })
    const channel = framePoint({ templateId: 'field', piece: 'frontLower', point: 'chanL' })
    const side = framePoint({ templateId: 'field', piece: 'frontLower', point: 'hemR' })
    const arm = framePoint({ templateId: 'field', piece: 'frontUpper', point: 'armR' })
    const { frame } = neck
    const mm = ({ x, y }: { x: number; y: number }) => ({ x: x * frame.width, y: y * frame.height })

    // Concealed: a zip down the centre front, neckline to hem, in the cloth's own colour, teeth matched.
    const zip = trims.fittings!.find((fitting) => fitting.kind === 'zip')!
    expect(zip.x).toBe(0.5)
    expect(Math.abs(zip.w - (neck.y - hem.y))).toBeLessThan(2)
    expect(Math.abs(mm(zip).y - (neck.y + hem.y) / 2)).toBeLessThan(2)
    expect(zip.teeth).toBe('match')

    // Four flapped pockets, a pair above the channel and a pair below it, each inside the side seams and clear of the front.
    const pockets = trims.pockets!
    expect(pockets).toHaveLength(4)
    for (const pocket of pockets) {
      const at = mm(pocket)
      expect(pocket.flap?.button).toBe(true)
      expect(at.x - pocket.w / 2).toBeGreaterThan(hem.x)
      expect(at.x + pocket.w / 2).toBeLessThan(side.x)
      expect(Math.abs(at.x - frame.width / 2)).toBeGreaterThan(pocket.w / 2 + ZIP_TAPE_MM / 2)
      expect(at.y - pocket.h / 2).toBeGreaterThan(hem.y)
    }
    const [chest, hip] = [pockets.slice(0, 2), pockets.slice(2)]
    for (const pocket of chest) {
      expect(mm(pocket).y - pocket.h / 2).toBeGreaterThan(channel.y)
      expect(mm(pocket).y + pocket.h / 2).toBeLessThan(arm.y + 120)
    }
    for (const pocket of hip) {
      expect(mm(pocket).y + pocket.h / 2).toBeLessThan(channel.y)
    }
  })

  test('a new bomber design carries them and is valid; other garments start bare, as before', () => {
    const bomber = createEmptyCanonicalDocument({ templateId: 'bomber' })
    expect(bomber.trims?.collar?.style).toBe('rib')
    expect(validateCanonicalDocument({ value: bomber }).ok).toBe(true)

    const trucker = createEmptyCanonicalDocument({ templateId: 'trucker' })
    expect(validateCanonicalDocument({ value: trucker }).ok).toBe(true)
    expect(trucker.trims?.pockets).toHaveLength(4)

    const field = createEmptyCanonicalDocument({ templateId: 'field' })
    expect(validateCanonicalDocument({ value: field }).ok).toBe(true)
    expect(field.trims?.fittings?.map((fitting) => fitting.kind)).toEqual(['zip'])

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
