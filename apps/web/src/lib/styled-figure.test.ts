import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { ANKLE_SHAPE, easeArmpits, easeShoulders, FOOT_HIDDEN_SHARE, HAND_HIDDEN_SHARE, hemTriangle, KNEE_BEND, kneeOnBend, legReach, shapeAnkles, type SkinRegion, skinRegionForBone, wholeHands } from './styled-figure'

/** Ten hand vertices a side, then an arm's and the torso's. */
function skin() {
  const region: SkinRegion[] = [...Array<SkinRegion>(20).fill('hand'), 'arm', 'arm', 'torso']
  const side: ('l' | 'r')[] = [...Array<'l'>(10).fill('l'), ...Array<'r'>(10).fill('r'), 'l', 'r', 'l']
  return { region, side, inside: new Uint8Array(region.length), covered: new Uint8Array(region.length) }
}

describe('wholeHands', () => {
  test('a hand mostly inside its cuff goes whole, fingertips and all', () => {
    const hands = skin()
    hands.inside.fill(1, 0, 6)
    wholeHands(hands)
    expect(Array.from(hands.covered.subarray(0, 10))).toEqual(Array(10).fill(1))
  })

  test('a hand mostly out of its sleeve stays whole, with no specks cut out of it', () => {
    const hands = skin()
    hands.inside.fill(1, 10, 12)
    wholeHands(hands)
    expect(Array.from(hands.covered.subarray(10, 20))).toEqual(Array(10).fill(0))
  })

  test('a hand already left out (an empty sleeve) stays out', () => {
    const hands = skin()
    hands.covered.fill(1, 0, 10)
    wholeHands(hands)
    expect(Array.from(hands.covered.subarray(0, 10))).toEqual(Array(10).fill(1))
  })

  test('each hand is decided on its own, and other skin is left as it was', () => {
    const hands = skin()
    hands.inside.fill(1, 0, 10)
    hands.covered[20] = 1
    wholeHands(hands)
    expect(hands.covered[0]).toBe(1)
    expect(hands.covered[10]).toBe(0)
    expect(Array.from(hands.covered.subarray(20))).toEqual([1, 0, 0])
  })

  test('the share is a threshold: a hand at it goes, one just under stays', () => {
    const at = skin()
    at.inside.fill(1, 0, Math.ceil(10 * HAND_HIDDEN_SHARE))
    wholeHands(at)
    expect(at.covered[9]).toBe(1)

    const under = skin()
    under.inside.fill(1, 0, Math.ceil(10 * HAND_HIDDEN_SHARE) - 1)
    wholeHands(under)
    expect(under.covered[9]).toBe(0)
  })

  test('the rig names its hand and finger bones as hands', () => {
    for (const name of ['hand_l', 'index_01_r', 'thumb_02_l', 'pinky_03_r']) expect(skinRegionForBone(name)).toBe('hand')
  })
  test('a foot under a floor-length hem goes whole; one under a trouser hem stays (audit, 14 Dec: toes through a gown)', () => {
    const region: SkinRegion[] = [...Array<SkinRegion>(10).fill('foot'), ...Array<SkinRegion>(10).fill('foot')]
    const side: ('l' | 'r')[] = [...Array<'l'>(10).fill('l'), ...Array<'r'>(10).fill('r')]
    const inside = new Uint8Array(20)
    const covered = new Uint8Array(20)
    // The gown holds a third of the left foot; a trouser hem a tenth of the right.
    inside.fill(1, 0, 3)
    inside.fill(1, 10, 11)
    wholeHands({ region, side, inside, covered, part: 'foot' })
    expect(Array.from(covered.subarray(0, 10))).toEqual(Array(10).fill(1))
    expect(Array.from(covered.subarray(10))).toEqual(Array(10).fill(0))
    expect(FOOT_HIDDEN_SHARE).toBeGreaterThan(0.07)
    expect(FOOT_HIDDEN_SHARE).toBeLessThan(0.31)
  })

  test('the rig names its foot bones as feet, and hands are decided apart from them', () => {
    for (const name of ['foot_l', 'ball_r']) expect(skinRegionForBone(name)).toBe('foot')
    const region: SkinRegion[] = ['foot', 'foot', 'hand', 'hand']
    const covered = new Uint8Array(4)
    wholeHands({ region, side: ['l', 'l', 'l', 'l'], inside: new Uint8Array([1, 1, 0, 0]), covered })
    expect(Array.from(covered)).toEqual([0, 0, 0, 0])
  })
})

describe('hemTriangle (beta audit, 10 Dec: white notches below a sleeve’s hem)', () => {
  const arm: SkinRegion[] = ['arm', 'arm', 'arm']
  // Vertex 0 pokes through the sleeve (and so is covered); 1 and 2 are bare.
  const poking = [1, 0, 0]
  const covered = [1, 0, 0]

  test('an arm’s triangle from bare skin below the hem up into the sleeve stays', () => {
    const heights = [1.3, 1.2, 1.25]
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: arm, height: (i) => heights[i]! })).toBe(true)
  })

  test('one with its bare skin above the poking corner (over a shoulder) goes', () => {
    const heights = [1.3, 1.4, 1.35]
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: arm, height: (i) => heights[i]! })).toBe(false)
  })

  test('only an arm’s, and only with a bare corner', () => {
    const heights = [1.3, 1.2, 1.25]
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: ['arm', 'torso', 'arm'], height: (i) => heights[i]! })).toBe(false)
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered: [1, 1, 1], region: arm, height: (i) => heights[i]! })).toBe(false)
  })

  test('below a top’s hem, a leg’s triangle from bare thigh up into the hem stays (audit, 15 Dec)', () => {
    const heights = [0.9, 0.85, 0.87]
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: ['leg', 'leg', 'leg'], height: (i) => heights[i]! })).toBe(true)
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: ['leg', 'torso', 'leg'], height: (i) => heights[i]! })).toBe(true)
  })

  test('on the hips, one from bare skin above a waistband down into it stays; on the torso alone it goes', () => {
    const heights = [0.95, 1.0, 1.02]
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: ['leg', 'torso', 'torso'], height: (i) => heights[i]! })).toBe(true)
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: ['torso', 'torso', 'torso'], height: (i) => heights[i]! })).toBe(false)
  })

  test('a thigh poking out through a trouser leg goes, so it doesn’t show on the cloth (the suit’s shorts, 15 Dec)', () => {
    const heights = [0.63, 0.6, 0.6]
    const region: SkinRegion[] = ['leg', 'leg', 'leg']
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region, height: (i) => heights[i]!, through: [0, 0, 0] })).toBe(true)
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region, height: (i) => heights[i]!, through: [0.03, 0, 0] })).toBe(false)
    // A sleeve's rule is unchanged.
    expect(hemTriangle({ corners: [0, 1, 2], poking, covered, region: arm, height: (i) => [0.9, 0.85, 0.87][i]!, through: [0.03, 0, 0] })).toBe(true)
  })
})

describe('kneeOnBend and legReach (audit, 14 Dec: locked knees)', () => {
  const hip = new Vector3(0.1, 0.95, 0)
  const toAnkle = new Vector3(-0.02, -1, 0).normalize()

  test('a straight leg reaches its whole length, a bent one a little less', () => {
    expect(legReach({ thighLength: 0.45, calfLength: 0.45, bend: 0 })).toBeCloseTo(0.9, 6)
    const bent = legReach({ thighLength: 0.45, calfLength: 0.45, bend: KNEE_BEND })
    expect(bent).toBeLessThan(0.9)
    // Slight: the foot lifts by about a millimetre.
    expect(0.9 - bent).toBeLessThan(0.002)
  })

  test('the knee sits forward of the hip-to-ankle line, each bone its own length', () => {
    const knee = kneeOnBend({ hip, toAnkle, thighLength: 0.42, calfLength: 0.46, bend: KNEE_BEND })
    const ankle = hip.clone().addScaledVector(toAnkle, legReach({ thighLength: 0.42, calfLength: 0.46, bend: KNEE_BEND }))
    expect(knee.distanceTo(hip)).toBeCloseTo(0.42, 6)
    expect(knee.distanceTo(ankle)).toBeCloseTo(0.46, 6)
    expect(knee.z).toBeGreaterThan(0.01)
    expect(knee.z).toBeLessThan(0.03)
    // The angle between thigh and calf is the bend.
    const thigh = knee.clone().sub(hip).normalize()
    const calf = ankle.clone().sub(knee).normalize()
    expect(Math.acos(thigh.dot(calf))).toBeCloseTo(KNEE_BEND, 6)
  })
})

describe('easeShoulders (audit, 14 Dec: a corner on top of the shoulder)', () => {
  /** A strip of skin across the top of a left shoulder (joint at x 0.215, y 1.44), handed from collarbone to upper arm at x 0.24. */
  function shoulder() {
    const spine = new Bone()
    spine.name = 'spine_03'
    spine.position.set(0, 1.3, 0)
    const clavicle = new Bone()
    clavicle.name = 'clavicle_l'
    clavicle.position.set(0.03, 0.18, 0.05)
    const upper = new Bone()
    upper.name = 'upperarm_l'
    upper.position.set(0.185, -0.04, -0.05)
    spine.add(clavicle)
    clavicle.add(upper)
    const xs = Array.from({ length: 16 }, (_, i) => 0.1 + i * 0.015)
    const positions: number[] = []
    const indices: number[] = []
    const weights: number[] = []
    const bones: number[] = []
    // Two rows: the cap (above the joint), and the armpit (below it).
    for (const y of [1.48, 1.36]) {
      for (const x of xs) {
        positions.push(x, y, 0)
        const onArm = x >= 0.24
        bones.push(onArm ? 2 : 1, 0, 0, 0)
        weights.push(1, 0, 0, 0)
      }
    }
    for (let i = 0; i + 1 < xs.length; i += 1) indices.push(i, i + 1, i + xs.length, i + 1, i + xs.length + 1, i + xs.length)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
    geometry.setIndex(indices)
    const mesh = new SkinnedMesh(geometry)
    mesh.add(spine)
    mesh.updateMatrixWorld(true)
    mesh.bind(new Skeleton([spine, clavicle, upper]))
    return { mesh, count: xs.length }
  }

  /** Each vertex's share hanging from the upper arm (bone 2). */
  function armShare(mesh: SkinnedMesh) {
    const index = mesh.geometry.getAttribute('skinIndex')
    const weight = mesh.geometry.getAttribute('skinWeight')
    return Array.from({ length: index.count }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + (index.getComponent(i, k) === 2 ? weight.getComponent(i, k) : 0), 0))
  }

  test('the cap hands over from collarbone to upper arm by degrees, not in one step', () => {
    const { mesh, count } = shoulder()
    easeShoulders(mesh)
    const cap = armShare(mesh).slice(0, count)
    // Still collarbone by the neck, upper arm out along the arm, and in order between.
    expect(cap[0]).toBeLessThan(0.05)
    expect(cap[count - 1]).toBeGreaterThan(0.6)
    for (let i = 1; i < count; i += 1) expect(cap[i]).toBeGreaterThanOrEqual(cap[i - 1] - 1e-6)
    // Spread: some skin inside the old hand-over turns a little with the arm, some outside it holds back a little.
    expect(cap.filter((share) => share > 0.05 && share < 0.95).length).toBeGreaterThanOrEqual(3)
  })

  test('each vertex still hangs wholly from its bones, and the armpit is left as built', () => {
    const { mesh, count } = shoulder()
    easeShoulders(mesh)
    const weight = mesh.geometry.getAttribute('skinWeight')
    for (let i = 0; i < weight.count; i += 1) expect([0, 1, 2, 3].reduce((sum, k) => sum + weight.getComponent(i, k), 0)).toBeCloseTo(1, 5)
    const armpit = armShare(mesh).slice(count)
    expect(armpit).toEqual(Array.from({ length: count }, (_, i) => (0.1 + i * 0.015 >= 0.24 ? 1 : 0)))
  })

  test('easeArmpits spreads the armpit’s hand-over to the arm, holding its edge and the cap', () => {
    const { mesh, count } = shoulder()
    const before = armShare(mesh)
    easeArmpits(mesh)
    const after = armShare(mesh)
    // The cap (above the joint) is not the armpit's.
    expect(after.slice(0, count)).toEqual(before.slice(0, count))
    // Just inside the old hand-over (x 0.235) turns a little with the arm now; outside the region (x 0.25, x 0.175) as built.
    const pit = after.slice(count)
    expect(pit[9]).toBeGreaterThan(0.05)
    expect(pit[9]).toBeLessThan(0.95)
    expect(pit[10]).toBe(1)
    expect(pit[5]).toBe(0)
    const weight = mesh.geometry.getAttribute('skinWeight')
    for (let i = 0; i < weight.count; i += 1) expect([0, 1, 2, 3].reduce((sum, k) => sum + weight.getComponent(i, k), 0)).toBeCloseTo(1, 5)
  })
})

describe('shapeAnkles (audit, 15 Dec: the shin ran into the foot as one column)', () => {
  /** A left lower leg: rings of 8 round (0.1, z 0.03), radius 4 cm, from the ankle joint (y 0.08) up, hung from the calf. */
  function lowerLeg() {
    const calf = new Bone()
    calf.name = 'calf_l'
    calf.position.set(0.1, 0.5, 0)
    const foot = new Bone()
    foot.name = 'foot_l'
    foot.position.set(0, -0.42, 0)
    calf.add(foot)
    const heights = [0.08, 0.08 + ANKLE_SHAPE.from, 0.08 + (ANKLE_SHAPE.from + ANKLE_SHAPE.to) / 2, 0.08 + ANKLE_SHAPE.to, 0.3]
    const positions: number[] = []
    const indices: number[] = []
    for (const y of heights) {
      for (let k = 0; k < 8; k += 1) positions.push(0.1 + 0.04 * Math.sin((k * Math.PI) / 4), y, 0.03 + 0.04 * Math.cos((k * Math.PI) / 4))
    }
    for (let r = 0; r + 1 < heights.length; r += 1) {
      for (let k = 0; k < 8; k += 1) {
        const a = r * 8 + k
        const b = r * 8 + ((k + 1) % 8)
        indices.push(a, b, a + 8, b, b + 8, a + 8)
      }
    }
    const count = positions.length / 3
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count * 4 }, () => 0), 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4))
    geometry.setIndex(indices)
    const mesh = new SkinnedMesh(geometry)
    mesh.add(calf)
    mesh.updateMatrixWorld(true)
    mesh.bind(new Skeleton([calf, foot]))
    return mesh
  }

  test('the back of the leg is taken in most halfway up, the front and the ends not at all', () => {
    const mesh = lowerLeg()
    const before = Float32Array.from(mesh.geometry.getAttribute('position').array)
    shapeAnkles(mesh)
    const after = mesh.geometry.getAttribute('position').array
    const z = (array: ArrayLike<number>, ring: number, k: number) => array[(ring * 8 + k) * 3 + 2]!
    // k = 4 is the back of the ring (z 0.03 − 0.04), k = 0 the front.
    expect(z(after, 2, 4) - z(before, 2, 4)).toBeCloseTo(0.04 * ANKLE_SHAPE.back, 3)
    expect(z(after, 2, 0)).toBeCloseTo(z(before, 2, 0), 6)
    for (const ring of [0, 1, 3, 4]) for (let k = 0; k < 8; k += 1) expect(z(after, ring, k)).toBeCloseTo(z(before, ring, k), 6)
  })
})
