import { BufferGeometry, Mesh, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { dressTrims } from '../../components/scene/PatternTrims'
import { type DrapeMessage, runDrapeJob } from '../cloth/drape-job'
import type { CanonicalPattern } from './pattern-document'
import { patternSeat } from './pattern-scene'
import { patternTemplateFor } from './templates'

/**
 * The rib collar's band stands square to the neckline all the way round,
 * on a crew neck (the tee) and down a deep V (the coat). Before, the band
 * was stood on world up, which runs almost along a V's sides: the
 * cross-section twisted there and the rib read as a sawtooth.
 */

const PROFILE = 9

function collarOn(templateId: string, templateVersion: number) {
  const pattern: CanonicalPattern = { ...patternTemplateFor({ templateId, templateVersion })!.pattern, trims: { collar: { style: 'rib', height: 20 } } }
  const messages: DrapeMessage[] = []
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const done = messages.at(-1)!

  if (done.type !== 'done') {
    throw new Error('no drape')
  }

  const { root } = dressTrims({ mesh: done.mesh, pattern, seat: patternSeat({ pattern }), color: '#6f8fb8' })
  return (root.getObjectByName('trim-collar') as Mesh<BufferGeometry>).geometry.getAttribute('position')
}

/** Per cross-section: how square the band (base to top) stands to the run of the neckline, and how far it turns from the last one. */
function bandFrames(position: ReturnType<typeof collarOn>) {
  const rings = position.count / PROFILE
  const at = (ring: number, k: number) => new Vector3().fromBufferAttribute(position, ring * PROFILE + k)
  const out: { skew: number; turn: number }[] = []
  let last: Vector3 | null = null

  for (let ring = 0; ring < rings - 1; ring += 1) {
    const base = at(ring, 1).add(at(ring, 7)).multiplyScalar(0.5)
    const band = at(ring, 4).sub(base).normalize()
    const along = at(ring + 1, 4).sub(at(ring, 4)).normalize()
    // The across-the-band direction, inside to outside.
    const across = at(ring, 7).sub(at(ring, 1)).normalize()
    out.push({ skew: Math.abs(band.dot(along)), turn: last ? across.angleTo(last) : 0 })
    last = across
  }

  return out
}

describe('the rib collar', () => {
  for (const [name, templateId, version] of [
    ['a crew neck (tee)', 'tee-crew-short', 7],
    ['a deep V (coat)', 'coat', 1],
  ] as const) {
    test(`stands square to ${name}, with no twist from one section to the next`, () => {
      const frames = bandFrames(collarOn(templateId, version))
      // The band rises across the neckline, not along it: everywhere but the
      // V's very point, where the neckline turns back on itself. (Before, the
      // band leant up to 0.87 along the front of both necks.)
      // That one section leans about 0.55–0.62 on the coat, as the drape settles
      // the V's point (0.62 with cloth-to-cloth collision, 0.55 without).
      expect(frames.filter((frame) => frame.skew > 0.3).length).toBeLessThanOrEqual(1)
      expect(Math.max(...frames.map((frame) => frame.skew))).toBeLessThan(0.7)
      // Neighbouring sections (2° of the loop apart) turn a little, never flip.
      expect(Math.max(...frames.map((frame) => frame.turn))).toBeLessThan(Math.PI / 4)
    })
  }
})
