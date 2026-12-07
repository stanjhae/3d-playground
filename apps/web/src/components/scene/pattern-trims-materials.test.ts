import { type Material, Mesh } from 'three'
import { describe, expect, test } from 'vitest'

import { type DrapeMessage, runDrapeJob } from '../../lib/cloth/drape-job'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { patternSeat } from '../../lib/pattern/pattern-scene'
import { patternTemplateFor } from '../../lib/pattern/templates'
import { dressTrims } from './PatternTrims'

/**
 * Each re-drape dresses the trims afresh. Their materials are shared from
 * one dressing to the next: with new ones each time, the old ones were
 * disposed and three let their shader programs go, so every pocket added
 * compiled the trim shaders again on the main thread (about a second of a
 * slow phone's time, most of what a pocket added).
 */

function materialsOf(root: Mesh['parent'] & object) {
  const found = new Map<string, Material>()
  root.traverse((object) => {
    if (object instanceof Mesh) {
      found.set(object.name, object.material as Material)
    }
  })
  return found
}

describe('trim materials', () => {
  const base = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern
  const pattern: CanonicalPattern = {
    ...base,
    trims: {
      pockets: [{ id: 'pocket1', piece: 'front', x: 110, y: 450, w: 120, h: 135, sewn: ['right', 'bottom', 'left'] }],
      buttons: [{ id: 'button1', piece: 'front', x: 0, y: 420, size: 15 }],
      collar: { style: 'rib', height: 20 },
    },
  }
  const messages: DrapeMessage[] = []
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const done = messages.at(-1)!

  test('are the same from one dressing to the next, so their shaders stay compiled', () => {
    if (done.type !== 'done') {
      throw new Error('no drape')
    }

    const dress = () => dressTrims({ mesh: done.mesh, pattern, seat: patternSeat({ pattern }), color: '#6f8fb8' })
    const first = materialsOf(dress().root)
    const second = materialsOf(dress().root)
    expect([...first.keys()].sort()).toEqual(expect.arrayContaining(['trim-topstitch', 'trim-pocket-lip', 'trim-collar', 'trim-button-button1-body']))

    for (const [name, material] of first) {
      expect(second.get(name), name).toBe(material)
    }
  })
})
