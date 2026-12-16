import { describe, expect, test } from 'vitest'

import { dressBands } from '../../components/scene/PatternTrims'
import { type DrapeMessage, runDrapeJob } from '../cloth/drape-job'
import { checkPattern, type CanonicalPattern } from './pattern-document'
import { patternSeat } from './pattern-scene'
import { patternTemplateFor } from './templates'
import { setBand, withoutBands } from './trims'

/**
 * Ribbed cuffs and a ribbed hem band on a drawn (pattern) garment (client
 * feedback, 15 Dec): stored in the pattern's trims, kept out of what the
 * cloth drapes (so turning one on never drapes again), and knitted onto
 * the drape's own open edges.
 */

function drape(pattern: CanonicalPattern) {
  const messages: DrapeMessage[] = []
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const done = messages.at(-1)!

  if (done.type !== 'done') {
    throw new Error('no drape')
  }

  return done.mesh
}

describe('ribbed cuffs and hem band on a drawn tee', () => {
  const tee = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern

  test('are stored and checked, in range, and never reach the drape', () => {
    const banded = setBand({ pattern: setBand({ pattern: tee, band: 'cuffs', value: { height: 500 } }), band: 'hem', value: { height: 60, color: '#1f2a44' } })
    expect(banded.trims).toEqual({ cuffs: { height: 120 }, hem: { height: 60, color: '#1f2a44' } })
    const issues = (value: unknown) => {
      const found: string[] = []
      checkPattern({ value, path: 'pattern', panels: tee.pieces.map((piece) => piece.panel), templateId: 'tee-crew-short', report: (path) => found.push(path) })
      return found
    }
    expect(issues(banded)).toEqual([])
    expect(issues({ ...banded, trims: { cuffs: { height: 5 } } })).toEqual(['pattern.trims.cuffs.height'])
    expect(issues({ ...banded, trims: { hem: { height: 60, color: 'navy' } } })).toEqual(['pattern.trims.hem.color'])
    expect(withoutBands(banded)).toEqual(tee)
    expect(setBand({ pattern: banded, band: 'cuffs', value: null }).trims).toEqual({ hem: { height: 60, color: '#1f2a44' } })
  })

  test('are knitted onto the draped sleeve ends (one each side) and the hem', () => {
    const mesh = drape(tee)
    const seat = patternSeat({ pattern: tee })
    const dressed = dressBands({ mesh, pattern: tee, seat, color: '#6f8fb8', bands: { cuffs: { height: 50 }, hem: { height: 60, color: '#1f2a44' } } })
    expect(dressed.cuffsRefusal).toBeNull()
    expect(dressed.hemRefusal).toBeNull()
    expect(dressed.cuffs).toBe(2)
    expect(dressed.hem).toBe(true)
    const names = dressed.meshes.map((made) => made.name).sort()
    expect(names).toEqual(['trim-cuff-1', 'trim-cuff-2', 'trim-hem-band'])
    // The hem band hangs below the cuffs, and the cuffs are either side of the body.
    const centre = (name: string) => {
      const made = dressed.meshes.find((entry) => entry.name === name)!
      made.geometry.computeBoundingBox()
      const box = made.geometry.boundingBox!
      return [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2]
    }
    expect(Math.sign(centre('trim-cuff-1')[0]!) * Math.sign(centre('trim-cuff-2')[0]!)).toBe(-1)
    expect(centre('trim-hem-band')[1]).toBeLessThan(Math.min(centre('trim-cuff-1')[1]!, centre('trim-cuff-2')[1]!))
  }, 120_000)
})
