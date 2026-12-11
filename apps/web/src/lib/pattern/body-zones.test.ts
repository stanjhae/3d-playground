import { describe, expect, test } from 'vitest'

import { DRAPE_SHAPE, armAxis, BODY_LANDMARKS, bodyColliders } from '../cloth/colliders'
import { simulateCloth } from '../cloth/solver'
import { BODY_ZONES, describePlacement, nudgePlacement, placeInZone, startMesh, zoneOf, zonePlacement } from './body-zones'
import { clothFromPattern } from './build-cloth'
import { addPenPiece } from './freehand'
import { fixtureTeePattern } from './pattern-fixtures'

/** The fixture tee with a 30 × 40 cm piece drawn on the pen pad. */
function withPiece() {
  const added = addPenPiece({
    pattern: fixtureTeePattern(),
    points: [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 400 },
      { x: 0, y: 400 },
    ],
  })

  if (!added.ok) {
    throw new Error(added.messages.join(' '))
  }

  return added.pattern
}

/** The piece's particles where its drape starts, metres. */
function startOf(pattern: ReturnType<typeof withPiece>, pieceId = 'piece1') {
  const built = clothFromPattern({ pattern, colliders: [] })
  const piece = built.pieceIds.indexOf(pieceId)
  const points: [number, number, number][] = []

  for (let i = 0; i < built.pieceOf.length; i += 1) {
    if (built.pieceOf[i] === piece) {
      points.push([built.input.positions[i * 3]!, built.input.positions[i * 3 + 1]!, built.input.positions[i * 3 + 2]!])
    }
  }

  return points
}

const mean = (points: readonly [number, number, number][], axis: 0 | 1 | 2) => points.reduce((sum, point) => sum + point[axis], 0) / points.length

describe('body zones', () => {
  test('every zone is one of the existing anchors, and a placement reads back as its zone', () => {
    expect(BODY_ZONES.map((zone) => zone.id)).toEqual(['front', 'back', 'arm-left', 'arm-right', 'hips', 'leg-left', 'leg-right'])

    for (const zone of BODY_ZONES) {
      expect(zoneOf(zonePlacement({ zone: zone.id, outline: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'c', x: 0, y: 100 }] }))).toBe(zone.id)
    }

    expect(zoneOf({ anchor: 'hip-back', wrap: 'plane', offset: [0, 0, 0], rot: 0 })).toBe('hips')
    expect(zoneOf({ anchor: 'neck', wrap: 'cylinder', offset: [0, 0, 0], rot: 0 })).toBeNull()
  })

  test('the drape starts where the piece is placed: in front, behind, round either arm, at the hips, round either leg', () => {
    const pattern = withPiece()
    const front = startOf(pattern)
    const back = startOf(placeInZone({ pattern, pieceId: 'piece1', zone: 'back' }))
    const left = startOf(placeInZone({ pattern, pieceId: 'piece1', zone: 'arm-left' }))
    const right = startOf(placeInZone({ pattern, pieceId: 'piece1', zone: 'arm-right' }))
    const hips = startOf(placeInZone({ pattern, pieceId: 'piece1', zone: 'hips' }))
    const legL = startOf(placeInZone({ pattern, pieceId: 'piece1', zone: 'leg-left' }))
    const legR = startOf(placeInZone({ pattern, pieceId: 'piece1', zone: 'leg-right' }))

    expect(mean(front, 2)).toBeCloseTo(0.12, 3)
    expect(mean(back, 2)).toBeCloseTo(-0.12, 3)
    // Its top at the shoulder.
    expect(Math.max(...front.map((point) => point[1]))).toBeCloseTo(BODY_LANDMARKS.shoulderY, 3)
    // The wearer's left is +x.
    expect(mean(left, 0)).toBeGreaterThan(0.15)
    expect(mean(right, 0)).toBeLessThan(-0.15)
    // Rolled round the arm: about its girth from the arm's axis.
    const arm = armAxis('left')
    const radius = 300 / (2 * Math.PI) / 1000 + 0.012

    for (const [x, y, z] of left) {
      const rel = [x - arm.origin[0], y - arm.origin[1], z - arm.origin[2]]
      const along = rel[0]! * arm.dir[0] + rel[1]! * arm.dir[1] + rel[2]! * arm.dir[2]
      const off = Math.hypot(rel[0]! - arm.dir[0] * along, rel[1]! - arm.dir[1] * along, rel[2]! - arm.dir[2] * along)
      expect(off).toBeCloseTo(radius, 2)
    }

    expect(Math.max(...hips.map((point) => point[1]))).toBeCloseTo(BODY_LANDMARKS.hipY, 3)
    expect(mean(legL, 0)).toBeCloseTo(BODY_LANDMARKS.legX, 2)
    expect(mean(legR, 0)).toBeCloseTo(-BODY_LANDMARKS.legX, 2)
    expect(Math.max(...legL.map((point) => point[1]))).toBeCloseTo(BODY_LANDMARKS.hipY, 2)
  })

  test('a move to another zone takes that zone’s print panel, centred; within a zone the panel stays', () => {
    const pattern = withPiece()
    const back = placeInZone({ pattern, pieceId: 'piece1', zone: 'back' })
    const arm = placeInZone({ pattern, pieceId: 'piece1', zone: 'arm-right' })

    expect(back.pieces.find((piece) => piece.id === 'piece1')!.panel).toBe('back')
    expect(arm.pieces.find((piece) => piece.id === 'piece1')!.panel).toBe('right')
    expect(placeInZone({ pattern, pieceId: 'piece1', zone: 'front' }).pieces.find((piece) => piece.id === 'piece1')!.panelOrigin).toEqual(
      pattern.pieces.find((piece) => piece.id === 'piece1')!.panelOrigin,
    )
    // Other pieces never move.
    expect(back.pieces.filter((piece) => piece.id !== 'piece1')).toEqual(pattern.pieces.filter((piece) => piece.id !== 'piece1'))
  })

  // Pinned to the flat drape body's numbers (engine 2): `round-drape.test.ts` holds the round one.
  test.skipIf(DRAPE_SHAPE === 'round')('a nudge moves the start across, up and out by whole millimetres, and a turn wraps round', () => {
    const pattern = withPiece()
    const before = startOf(pattern)
    const nudged = nudgePlacement({ pattern, pieceId: 'piece1', dx: 50, dy: -20, dz: 30 })
    const after = startOf(nudged)

    expect(mean(after, 0) - mean(before, 0)).toBeCloseTo(0.05, 5)
    expect(mean(after, 1) - mean(before, 1)).toBeCloseTo(-0.02, 5)
    expect(mean(after, 2) - mean(before, 2)).toBeCloseTo(0.03, 5)

    const turned = nudgePlacement({ pattern, pieceId: 'piece1', drot: 175 })
    expect(nudgePlacement({ pattern: turned, pieceId: 'piece1', drot: 15 }).pieces.at(-1)!.place.rot).toBe(-170)
    // Turned a quarter, the 30 × 40 cm piece is wider than it is tall.
    const quarter = startOf(nudgePlacement({ pattern, pieceId: 'piece1', drot: 90 }))
    const span = (axis: 0 | 1) => Math.max(...quarter.map((point) => point[axis])) - Math.min(...quarter.map((point) => point[axis]))
    expect(span(0)).toBeGreaterThan(span(1))

    // Out from the body is held off the skin and not past arm's reach.
    expect(nudgePlacement({ pattern, pieceId: 'piece1', dz: -1000 }).pieces.at(-1)!.place.offset[2]).toBe(-60)
    expect(describePlacement(nudged.pieces.at(-1)!.place)).toBe('Front, +5.0 across, -42.0 up, +15.0 out (cm), turned 0°')
  })

  test('the 3D preview mesh is the start of the drape', () => {
    const pattern = placeInZone({ pattern: withPiece(), pieceId: 'piece1', zone: 'arm-left' })
    const mesh = startMesh({ pattern, pieceId: 'piece1' })!

    expect(mesh.indices.length % 3).toBe(0)
    expect(mesh.indices.length).toBeGreaterThan(30)
    const xs = Array.from({ length: mesh.positions.length / 3 }, (_, index) => mesh.positions[index * 3]!)
    expect(Math.min(...xs)).toBeGreaterThan(0.1)
  })

  test('a piece placed on the left arm drapes there: it ends up on the wearer’s left, off the floor', () => {
    const pattern = placeInZone({ pattern: withPiece(), pieceId: 'piece1', zone: 'arm-left' })
    const built = clothFromPattern({ pattern, colliders: bodyColliders() })
    const result = simulateCloth(built.input, { maxSeconds: 4 })
    const piece = built.pieceIds.indexOf('piece1')
    const xs: number[] = []

    for (let i = 0; i < built.pieceOf.length; i += 1) {
      if (built.pieceOf[i] === piece) {
        xs.push(result.positions[i * 3]!)
      }
    }

    expect(xs.reduce((sum, x) => sum + x, 0) / xs.length).toBeGreaterThan(0.1)
  }, 30_000)
})
