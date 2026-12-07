import { describe, expect, test } from 'vitest'

import { bodyColliders } from '../cloth/colliders'
import { simulateCloth } from '../cloth/solver'
import { clothFromPattern } from './build-cloth'
import { addClothCollar, clothCollarIds, removePiece } from './collar-cloth'
import { checkPattern, type CanonicalPattern } from './pattern-document'
import { hashPattern } from './pattern-hash'
import { patternTemplateFor } from './templates'
import { setCollar } from './trims'
import { validateGeometry } from './validate-geometry'

/** A template's own pattern, as a design starts from it. */
function templatePattern(templateId: string, templateVersion: number) {
  return patternTemplateFor({ templateId, templateVersion })!.pattern
}

const GARMENTS = [
  { name: 'tee', templateId: 'tee-crew-short', templateVersion: 7 },
  { name: 'coat', templateId: 'coat', templateVersion: 1 },
] as const

function readerIssues(pattern: CanonicalPattern) {
  const issues: string[] = []
  const panels = [...new Set(pattern.pieces.map((piece) => piece.panel))]
  checkPattern({ value: pattern, path: 'p', panels, templateId: pattern.basis.templateId, report: (path, message) => issues.push(`${path}: ${message}`) })
  return issues
}

describe('a cloth collar on the pattern', () => {
  test('rib: a band joined at the centre back, sewn round the whole neckline in one seam', () => {
    const tee = templatePattern('tee-crew-short', 7)
    const added = addClothCollar({ pattern: tee, style: 'rib' })

    expect(added.ok).toBe(true)

    if (!added.ok) {
      return
    }

    const seam = added.pattern.seams.at(-1)!
    expect(seam).toMatchObject({ id: 'collarNeck', kind: 'sew', a: { piece: 'collar', from: 'footL', to: 'footR' } })
    // Back (centre to side), the whole front, back (side to centre).
    expect([seam.b, ...seam.chain!].map((side) => side.piece)).toEqual(['back', 'front', 'back'])
    expect(seam.b.from).toBe(seam.chain![1]!.to)
    expect(added.pattern.pieces.at(-1)).toMatchObject({ id: 'collar', label: 'Rib collar', fabric: 'jersey', place: { anchor: 'neck', wrap: 'cylinder', rot: 0 } })
    expect(validateGeometry({ pattern: added.pattern })).toEqual([])
    expect(readerIssues(added.pattern)).toEqual([])
    expect(clothCollarIds({ pattern: added.pattern })).toEqual(['collar'])
  })

  test('shirt: its points meet at the centre front, so the chain starts and ends there', () => {
    const added = addClothCollar({ pattern: templatePattern('tee-crew-short', 7), style: 'shirt' })

    if (!added.ok) {
      throw new Error(added.message)
    }

    const seam = added.pattern.seams.at(-1)!
    expect([seam.b, ...seam.chain!].map((side) => side.piece)).toEqual(['front', 'back', 'front'])
    expect(seam.b.from).toBe('neckC')
    expect(seam.chain![1]!.to).toBe('neckC')
    expect(validateGeometry({ pattern: added.pattern })).toEqual([])
  })

  test('the swept rib trim makes way for it; an old pattern with that trim is left exactly as it was', async () => {
    const tee = templatePattern('tee-crew-short', 7)
    const withTrim = setCollar({ pattern: tee, collar: { style: 'rib', height: 25 } })
    const hash = await hashPattern({ pattern: withTrim })
    const added = addClothCollar({ pattern: withTrim, style: 'rib' })

    expect(added.ok && added.pattern.trims?.collar).toBeFalsy()
    expect(await hashPattern({ pattern: withTrim })).toBe(hash)
    expect(withTrim.trims?.collar).toEqual({ style: 'rib', height: 25 })
  })

  test('refused where there is no open neckline, or a collar already; removed with its seam', () => {
    const hoodie = templatePattern('hoodie', 1)
    expect(addClothCollar({ pattern: hoodie, style: 'rib' })).toEqual({ ok: false, message: 'A collar needs an open neckline on the front and back.' })

    const tee = templatePattern('tee-crew-short', 7)
    const added = addClothCollar({ pattern: tee, style: 'rib' })

    if (!added.ok) {
      throw new Error(added.message)
    }

    expect(addClothCollar({ pattern: added.pattern, style: 'shirt' })).toMatchObject({ ok: false })
    const removed = removePiece({ pattern: added.pattern, pieceId: 'collar' })
    expect(removed.ok && removed.pattern).toEqual(tee)
    expect(removePiece({ pattern: tee, pieceId: 'sleeveR' })).toMatchObject({ ok: false })
    expect(removePiece({ pattern: added.pattern, pieceId: 'front' })).toMatchObject({ ok: false, message: expect.stringContaining('own pattern') })
  })
})

describe('the collar drapes in the same solve', () => {
  for (const garment of GARMENTS) {
    for (const style of ['rib', 'shirt'] as const) {
      test(`${garment.name}, ${style}: sewn closed round the neck, its ${style === 'rib' ? 'join at the back' : 'points at the front'}`, () => {
        const added = addClothCollar({ pattern: templatePattern(garment.templateId, garment.templateVersion), style })

        if (!added.ok) {
          throw new Error(added.message)
        }

        const built = clothFromPattern({ pattern: added.pattern, colliders: bodyColliders() })
        const result = simulateCloth(built.input, { maxSeconds: 8 })
        const collar = built.pieceIds.indexOf('collar')
        const x = result.positions
        let lowest = Infinity
        let highest = -Infinity
        let widest = 0
        /** The collar's centre line (flat x ≈ 0) and its two ends, front-to-back (z). */
        const centre: number[] = []
        const ends: number[] = []
        let maxFlatX = 0

        for (let i = 0; i < built.pieceOf.length; i += 1) {
          if (built.pieceOf[i] === collar) {
            maxFlatX = Math.max(maxFlatX, Math.abs(built.flat[i * 2]!))
          }
        }

        for (let i = 0; i < built.pieceOf.length; i += 1) {
          if (built.pieceOf[i] !== collar) {
            continue
          }

          lowest = Math.min(lowest, x[i * 3 + 1]!)
          highest = Math.max(highest, x[i * 3 + 1]!)
          widest = Math.max(widest, Math.hypot(x[i * 3]!, x[i * 3 + 2]!))

          if (Math.abs(built.flat[i * 2]!) < 15) {
            centre.push(x[i * 3 + 2]!)
          }

          if (Math.abs(built.flat[i * 2]!) > maxFlatX - 40) {
            ends.push(x[i * 3 + 2]!)
          }
        }

        const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

        expect(result.stitchGap).toBeLessThan(0.01)
        // Round the neck: above the chest, below the chin, close to the body's axis.
        expect(lowest).toBeGreaterThan(garment.name === 'coat' ? 1.1 : 1.25)
        expect(highest).toBeLessThan(1.65)
        expect(widest).toBeLessThan(0.22)

        if (style === 'rib') {
          // The band's middle at the front, its join at the back.
          expect(mean(centre)).toBeGreaterThan(0)
          expect(mean(ends)).toBeLessThan(mean(centre))
        } else {
          expect(mean(centre)).toBeLessThan(0)
          expect(mean(ends)).toBeGreaterThan(mean(centre))
        }
      }, 60_000)
    }
  }
})
