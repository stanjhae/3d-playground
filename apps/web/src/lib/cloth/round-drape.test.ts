import { describe, expect, test } from 'vitest'

import { clothFromPattern } from '../pattern/build-cloth'
import { placementFor } from '../pattern/place'
import { SKETCH_EXAMPLES } from '../sketch/examples'
import { interpretSketch } from '../sketch/interpret'
import type { PatternPlacement } from '../pattern/pattern-document'
import { BODY_DEPTH, DRAPE_SHAPE, bodyColliders } from './colliders'
import { drapeNormals, shareSeamNormals } from './drape-job'
import { DRAPE_ENGINE_LATEST, DRAPE_ENGINE_VERSION, simulateCloth } from './solver'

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

  test('round hips end where the legs part, not in a ball between the thighs below the crotch (14 Dec)', () => {
    const hips = capsule('round', 'hips')
    const seatBottom = Math.min(hips.a[1], hips.b[1]) - hips.r * hips.s[1]
    // The sketch reader's crotch is at 0.76 m at most (`MAX_CROTCH_MM`): the seat ends above it.
    expect(seatBottom).toBeGreaterThan(0.76)
    // Still as deep, at the hip line.
    expect(2 * hips.r * hips.s[2]).toBeCloseTo(0.222, 3)
  })

  test('the female build’s bust stands proud of the round chest', () => {
    const colliders = bodyColliders({ build: 'female', shape: 'round' })
    const bust = colliders.find((entry) => entry.name.startsWith('bust'))!
    const torso = colliders.find((entry) => entry.name === 'torso')!
    expect(bust.a[2] + bust.r * bust.s[2]).toBeGreaterThan(torso.a[2] + torso.r * BODY_DEPTH.round.torso)
  })

  test('on unless VITE_FLP_ROUND_DRAPE=false: engine 4 then, engine 2 with it off; the server accepts either', () => {
    expect(DRAPE_SHAPE).toBe(import.meta.env.VITE_FLP_ROUND_DRAPE === 'false' ? 'flat' : 'round')
    expect(DRAPE_ENGINE_VERSION).toBe(DRAPE_SHAPE === 'round' ? 4 : 2)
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
  /** Unit normals `degrees` apart, either side of +z, round the y axis. */
  const apart = (degrees: number) => {
    const h = (degrees * Math.PI) / 360
    return [Math.sin(h), 0, Math.cos(h), -Math.sin(h), 0, Math.cos(h)]
  }

  test('sewn particles that meet smoothly share one normal, the average of theirs; the rest keep their own', () => {
    // Particles 0 and 1 sewn, 20° apart; 2 free; 3, 4 and 5 sewn in a chain (a corner where three pieces meet).
    const third = [Math.sin(0.15), Math.cos(0.15) * Math.sin(0.1), Math.cos(0.15) * Math.cos(0.1)]
    const normals = new Float32Array([...apart(20), 1, 0, 0, ...apart(10), ...third])
    shareSeamNormals(normals, [0, 1, 3, 4, 4, 5])
    const at = (v: number) => [...normals.slice(v * 3, v * 3 + 3)]
    expect(at(0)).toEqual(at(1))
    expect(at(0)[2]).toBeCloseTo(1, 6)
    expect(at(2)).toEqual([1, 0, 0])
    expect(at(3)).toEqual(at(5))
    expect(Math.hypot(...at(3))).toBeCloseTo(1, 6)
  })

  test('where the cloth folds at a seam (more than 60°), each side keeps its own normal; between 30° and 60° they ease', () => {
    const fold = new Float32Array(apart(100))
    shareSeamNormals(fold, [0, 1])
    expect([...fold]).toEqual([...new Float32Array(apart(100))])

    const eased = new Float32Array(apart(45))
    shareSeamNormals(eased, [0, 1])
    const angle = (Math.acos(eased[0]! * eased[3]! + eased[1]! * eased[4]! + eased[2]! * eased[5]!) * 180) / Math.PI
    expect(angle).toBeGreaterThan(5)
    expect(angle).toBeLessThan(40)
  })

  /**
   * Beta evidence, 11 Dec (`side-boxy-tee-round.png`): a scalloped line of
   * shade down the boxy tee's side seam. Its seam is a real fold, front and
   * back about 100° apart; their averaged normal pointed about 50° off the
   * faces beside it (3° on the flat body), and the shading between made the
   * scallops. The seam's vertices now keep within a few degrees of their faces.
   */
  test('on the round body, the boxy tee’s side seam is lit like the cloth beside it', () => {
    const result = interpretSketch({ sketch: SKETCH_EXAMPLES.find((entry) => entry.id === 'boxy-tee')!.sketch })

    if (!result.ok) {
      throw new Error(result.message)
    }

    const built = clothFromPattern({ pattern: result.pattern, colliders: bodyColliders({ shape: 'round' }), shape: 'round' })
    const x = simulateCloth(built.input, { maxSeconds: 8, selfCollision: 'full' }).positions
    const tri = built.triangles
    const normals = drapeNormals({ positions: x, indices: tri, stitches: built.input.stitches, shape: 'round' })
    const faces = new Map<number, number[]>()

    for (let t = 0; t < tri.length; t += 3) {
      for (let k = 0; k < 3; k += 1) {
        faces.set(tri[t + k]!, [...(faces.get(tri[t + k]!) ?? []), t])
      }
    }

    // How far a vertex's normal is from the faces round it, at worst.
    const offFaces = (v: number) => {
      let worst = 0

      for (const t of faces.get(v) ?? []) {
        const [a, b, c] = [tri[t]! * 3, tri[t + 1]! * 3, tri[t + 2]! * 3]
        const u = [x[b]! - x[a]!, x[b + 1]! - x[a + 1]!, x[b + 2]! - x[a + 2]!]
        const w = [x[c]! - x[a]!, x[c + 1]! - x[a + 1]!, x[c + 2]! - x[a + 2]!]
        const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!]
        const dot = (n[0]! * normals[v * 3]! + n[1]! * normals[v * 3 + 1]! + n[2]! * normals[v * 3 + 2]!) / (Math.hypot(n[0]!, n[1]!, n[2]!) || 1)
        worst = Math.max(worst, (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI)
      }

      return worst
    }

    // The side seams, between the hem and the underarm.
    const side: number[] = []
    const stitches = built.input.stitches

    for (let k = 0; k < stitches.length; k += 1) {
      const v = stitches[k]!

      if (x[v * 3 + 1]! > 0.8 && x[v * 3 + 1]! < 1.15 && Math.abs(x[v * 3]!) > 0.12) {
        side.push(v)
      }
    }

    expect(side.length).toBeGreaterThan(40)
    const mean = side.reduce((sum, v) => sum + offFaces(v), 0) / side.length
    // 52° before; the flat body's 3°.
    expect(mean).toBeLessThan(10)
  }, 30_000)

  test('on the round body, the boxy tee’s side seam is cloth, not a hinge: front and back meet nearly in line', () => {
    const result = interpretSketch({ sketch: SKETCH_EXAMPLES.find((entry) => entry.id === 'boxy-tee')!.sketch })

    if (!result.ok) {
      throw new Error(result.message)
    }

    const built = clothFromPattern({ pattern: result.pattern, colliders: bodyColliders({ shape: 'round' }), shape: 'round' })
    const x = simulateCloth(built.input, { maxSeconds: 8, selfCollision: 'full' }).positions
    const tri = built.triangles
    const faces = new Map<number, number[]>()

    for (let t = 0; t < tri.length; t += 3) {
      for (let k = 0; k < 3; k += 1) {
        faces.set(tri[t + k]!, [...(faces.get(tri[t + k]!) ?? []), t])
      }
    }

    // A particle's own piece's facing there: its faces' normals, averaged.
    const facing = (v: number) => {
      const sum = [0, 0, 0]

      for (const t of faces.get(v) ?? []) {
        const [a, b, c] = [tri[t]! * 3, tri[t + 1]! * 3, tri[t + 2]! * 3]
        const u = [x[b]! - x[a]!, x[b + 1]! - x[a + 1]!, x[b + 2]! - x[a + 2]!]
        const w = [x[c]! - x[a]!, x[c + 1]! - x[a + 1]!, x[c + 2]! - x[a + 2]!]
        const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!]
        const length = Math.hypot(n[0]!, n[1]!, n[2]!) || 1
        sum[0]! += n[0]! / length
        sum[1]! += n[1]! / length
        sum[2]! += n[2]! / length
      }

      const length = Math.hypot(sum[0]!, sum[1]!, sum[2]!) || 1
      return sum.map((value) => value / length)
    }

    // Front against back at each stitch of the side seams, between the hem and the underarm.
    const angles: number[] = []
    const stitches = built.input.stitches
    const front = built.pieceIds.indexOf('front')
    const back = built.pieceIds.indexOf('back')

    for (let k = 0; k < stitches.length; k += 2) {
      const [a, b] = [stitches[k]!, stitches[k + 1]!]

      if (built.pieceOf[a] !== front || built.pieceOf[b] !== back || x[a * 3 + 1]! < 0.8 || x[a * 3 + 1]! > 1.15 || Math.abs(x[a * 3]!) < 0.12) {
        continue
      }

      const [p, q] = [facing(a), facing(b)]
      angles.push((Math.acos(Math.max(-1, Math.min(1, p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!))) * 180) / Math.PI)
    }

    angles.sort((p, q) => p - q)
    expect(angles.length).toBeGreaterThan(20)
    // About 110° apart while a seam was a free hinge (a ridge down the side, 14 Dec); about 20° now.
    expect(angles[Math.floor(angles.length / 2)]).toBeLessThan(45)
  }, 30_000)
})
