import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Scene } from 'three'
import { describe, expect, test } from 'vitest'

import { type DrapeMessage, runDrapeJob } from '../../lib/cloth/drape-job'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { patternSeat } from '../../lib/pattern/pattern-scene'
import { patternTemplateFor } from '../../lib/pattern/templates'
import { presentedBounds } from '../../lib/presented-bounds'
import { dressTrims } from './PatternTrims'

/**
 * The stage frames what `presentedBounds` measures. Adding a pocket on beta
 * (8 Dec) zoomed the stage far out, the tee a fifth of its size: the
 * topstitching is one instanced unit cube, and read without its instances'
 * matrices it measured as a metre-wide box at the origin. Trims sit on the
 * cloth, so dressing them must leave the framed box about where the drape
 * alone puts it, on every garment that takes them.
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

/** The drape as the stage draws it: lit cloth, seated (`patternSeat`). */
function clothOf({ mesh, seat }: { mesh: ReturnType<typeof drape>; seat: readonly [number, number, number] }) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3))
  const cloth = new Mesh(geometry, new MeshStandardMaterial())
  cloth.position.set(...seat)
  return cloth
}

const CASES = [
  { templateId: 'tee-crew-short', templateVersion: 7, collar: true },
  { templateId: 'hoodie', templateVersion: 1, collar: false },
  { templateId: 'coat', templateVersion: 1, collar: false },
] as const

describe('framing a garment with trims', () => {
  for (const { templateId, templateVersion, collar } of CASES) {
    test(`${templateId}: a pocket, buttons${collar ? ' and a rib collar' : ''} leave the framed box where the cloth puts it`, () => {
      const base = patternTemplateFor({ templateId, templateVersion })!.pattern
      const pattern: CanonicalPattern = {
        ...base,
        trims: {
          pockets: [{ id: 'pocket1', piece: 'front', x: 110, y: 300, w: 120, h: 135, sewn: ['right', 'bottom', 'left'] }],
          // One on the pocket (a flap's button) and one on the back.
          buttons: [
            { id: 'button1', piece: 'front', x: 110, y: 330, size: 15 },
            { id: 'button2', piece: 'back', x: 0, y: 300, size: 15 },
          ],
          ...(collar ? { collar: { style: 'rib' as const, height: 20 } } : {}),
        },
      }
      const mesh = drape(pattern)
      const seat = patternSeat({ pattern })
      const bare = new Scene()
      bare.add(clothOf({ mesh, seat }))
      const before = presentedBounds({ root: bare })!

      const { root, view } = dressTrims({ mesh, pattern, seat, color: '#6f8fb8' })
      expect(view.pockets).toBe(1)
      expect(view.stitches).toBeGreaterThan(20)
      expect(view.buttons).toBeGreaterThan(0)
      expect(view.collar).toBe(collar)

      // Under a group, as the stage holds it.
      const dressed = new Scene()
      const held = new Group()
      held.add(clothOf({ mesh, seat }), root)
      dressed.add(held)
      const after = presentedBounds({ root: dressed })!

      // A collar stands a couple of centimetres proud of the neckline; nothing else moves the box.
      for (let axis = 0; axis < 3; axis += 1) {
        expect(Math.abs(after.min[axis]! - before.min[axis]!)).toBeLessThan(0.03)
        expect(Math.abs(after.max[axis]! - before.max[axis]!)).toBeLessThan(0.03)
      }

      // The topstitching's own bounds are its dashes', for culling and `Box3.setFromObject`.
      const stitches = root.getObjectByName('trim-topstitch') as Mesh & { boundingBox: { min: { y: number } } | null }
      expect(stitches.boundingBox!.min.y).toBeGreaterThan(before.min[1]! - 0.01)
    })
  }
})
