import { describe, expect, test } from 'vitest'

import { placementFor } from '../pattern/place'
import type { PatternPlacement } from '../pattern/pattern-document'
import { BODY_DEPTH, DRAPE_SHAPE, bodyColliders } from './colliders'
import { shareSeamNormals } from './drape-job'
import { DRAPE_ENGINE_LATEST, DRAPE_ENGINE_VERSION } from './solver'

/**
 * The round drape body, its pieces' start and its seams' light (client
 * feedback, 11 Dec, clip 11), and the switch that turns it off.
 */

const capsule = (shape: 'flat' | 'round', name: string) => bodyColliders({ shape }).find((entry) => entry.name === name)!

describe('the drape body’s depth', () => {
  test('round: the bake’s dress form, a chest 20 cm and hips 22 cm deep; flat as before, 12 and 13 cm', () => {
    const depth = (shape: 'flat' | 'round', name: string) => 2 * capsule(shape, name).r * capsule(shape, name).s[2]
    expect(depth('flat', 'torso')).toBeCloseTo(0.116, 3)
    expect(depth('flat', 'hips')).toBeCloseTo(0.126, 3)
    expect(depth('round', 'torso')).toBeCloseTo(0.204, 3)
    expect(depth('round', 'hips')).toBeCloseTo(0.222, 3)
    // Width is untouched: the figure drawn on the canvas is the same.
    expect(capsule('round', 'torso').s[0]).toBe(capsule('flat', 'torso').s[0])
  })

  test('round has a waist, about 71 cm round, so a fitted waist seam is not held stretched (beta, 7 Dec)', () => {
    const waist = capsule('round', 'waist')
    const a = waist.r * waist.s[0]
    const b = waist.r * waist.s[2]
    const girth = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
    expect(girth).toBeGreaterThan(0.68)
    expect(girth).toBeLessThan(0.74)
    // The chest stops above it and the hips below it.
    expect(capsule('round', 'torso').a[1]).toBeGreaterThan(waist.b[1])
    expect(capsule('round', 'hips').b[1]).toBeLessThan(waist.a[1])
    expect(capsule('flat', 'waist')).toBeUndefined()
  })

  test('the female build’s bust stands proud of the round chest', () => {
    const colliders = bodyColliders({ build: 'female', shape: 'round' })
    const bust = colliders.find((entry) => entry.name.startsWith('bust'))!
    const torso = colliders.find((entry) => entry.name === 'torso')!
    expect(bust.a[2] + bust.r * bust.s[2]).toBeGreaterThan(torso.a[2] + torso.r * BODY_DEPTH.round.torso)
  })

  test('off unless VITE_FLP_ROUND_DRAPE=true: engine 2 then, engine 3 with it; the server accepts either', () => {
    expect(DRAPE_SHAPE).toBe(import.meta.env.VITE_FLP_ROUND_DRAPE === 'true' ? 'round' : 'flat')
    expect(DRAPE_ENGINE_VERSION).toBe(DRAPE_SHAPE === 'round' ? 3 : 2)
    expect(DRAPE_ENGINE_LATEST).toBeGreaterThanOrEqual(DRAPE_ENGINE_VERSION)
  })
})

describe('a torso piece’s start', () => {
  const front: PatternPlacement = { anchor: 'front', wrap: 'plane', offset: [0, -100, 100], rot: 0 }
  const outline: [number, number][] = [
    [-260, 0],
    [260, 0],
    [260, 500],
    [-260, 500],
  ]

  test('flat: a sheet in front of the body, as before', () => {
    const place = placementFor({ place: front, outline, shape: 'flat' })
    expect(place([-260, 200])[2]).toBeCloseTo(0.1, 6)
    expect(place([260, 200])[2]).toBeCloseTo(0.1, 6)
  })

  test('round: wrapped round the torso, the middle in front, the edges round the sides, never inside the chest', () => {
    const place = placementFor({ place: front, outline, shape: 'round' })
    const middle = place([0, 200])
    const edge = place([260, 200])
    const other = place([-260, 200])
    expect(middle[0]).toBeCloseTo(0, 6)
    expect(middle[2]).toBeGreaterThan(0.1)
    // Round the side: further out, much less far forward, and symmetric.
    expect(edge[2]).toBeLessThan(middle[2] / 2)
    expect(edge[0]).toBeGreaterThan(0.17)
    expect(other[0]).toBeCloseTo(-edge[0], 6)
    const torso = capsule('round', 'torso')

    for (let x = -260; x <= 260; x += 20) {
      const [px, , pz] = place([x, 200])
      expect((px / (torso.r * torso.s[0])) ** 2 + (pz / (torso.r * torso.s[2])) ** 2).toBeGreaterThan(1)
    }

    // Never longer round than flat across: the cloth starts slack, not stretched.
    let round = 0

    for (let x = -260; x < 260; x += 10) {
      const a = place([x, 200])
      const b = place([x + 10, 200])
      round += Math.hypot(b[0] - a[0], b[2] - a[2])
    }

    expect(round).toBeLessThanOrEqual(0.52 + 1e-6)
  })

  test('the back wraps the other way, behind the body', () => {
    const place = placementFor({ place: { ...front, anchor: 'back' }, outline, shape: 'round' })
    expect(place([0, 200])[2]).toBeLessThan(-0.1)
    expect(place([260, 200])[2]).toBeGreaterThan(place([0, 200])[2] / 2)
  })

  test('sleeves and skirts start as before', () => {
    for (const anchor of ['hip-front', 'side-left'] as const) {
      const place: PatternPlacement = { anchor, wrap: 'plane', offset: [0, 0, 110], rot: 0 }
      expect(placementFor({ place, outline, shape: 'round' })([100, 100])).toEqual(placementFor({ place, outline, shape: 'flat' })([100, 100]))
    }
  })
})

describe('seams don’t show as creases of light', () => {
  test('sewn particles share one normal, the average of theirs; the rest keep their own', () => {
    // Particles 0 and 1 sewn, 2 free; 3, 4 and 5 sewn in a chain (a corner where three pieces meet).
    const normals = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1])
    shareSeamNormals(normals, [0, 1, 3, 4, 4, 5])
    const at = (v: number) => [...normals.slice(v * 3, v * 3 + 3)]
    expect(at(0)).toEqual(at(1))
    expect(at(0)[0]).toBeCloseTo(Math.SQRT1_2, 6)
    expect(at(2)).toEqual([0, 0, 1])
    expect(at(3)).toEqual(at(5))
    expect(Math.hypot(...at(3))).toBeCloseTo(1, 6)
    expect(at(3)[2]).toBeCloseTo(1 / Math.sqrt(3), 6)
  })
})
