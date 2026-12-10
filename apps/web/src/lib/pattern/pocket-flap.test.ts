import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { bodyColliders } from '../cloth/colliders'
import { type DrapeMessage, runDrapeJob } from '../cloth/drape-job'
import { simulateCloth } from '../cloth/solver'
import { clothFromPattern } from './build-cloth'
import type { CanonicalPattern, PatternTrims } from './pattern-document'
import { patternTemplateFor } from './templates'
import { type FlatMesh, addTrims, baryPoint, flapPieceId, locate, locateButton, pocketPieceId } from './trim-cloth'
import { FLAP_GAP_MM, describeTrim, flapButtonAt, flapShape, pocketOutline, resizePocket, setPocketFlap, setPocketSewn, trimIssues } from './trims'
import { pointInPolygon } from './triangulate'

/**
 * Pocket flaps: a piece sewn along its top edge just above a patch
 * pocket's open mouth, falling over it and resting on it (cloth-to-cloth
 * collision keeps it from passing through), optionally buttoned to it.
 */

/**
 * The first tee pattern (pattern version 1), as a design saved on tee @7
 * before the drafted block has it: these pockets were placed on its wider
 * chest. A pocket added to the block finds its own place (`addPocket`).
 */
function tee(): CanonicalPattern {
  const first = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 6 })!.pattern
  return { ...first, basis: { ...first.basis, templateVersion: 7 } }
}

const POCKET = { id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right' as const, 'bottom' as const, 'left' as const] }
const TRIMS: PatternTrims = { pockets: [{ ...POCKET, flap: { h: 50, button: true } }] }

function issues(pattern: CanonicalPattern) {
  const result = validateCanonicalDocument({ value: { ...createEmptyCanonicalDocument(), pattern } })
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`)
}

describe('a pocket flap in the pattern', () => {
  test('is stored on its pocket and fits the tee’s front', () => {
    const pattern = { ...tee(), trims: TRIMS }
    expect(issues(pattern)).toEqual([])
    expect(trimIssues({ pattern })).toEqual([])
    expect(describeTrim({ pattern, id: 'pocket1' })).toBe('Pocket 1 on Front, 12.0 by 13.5 cm, sewn on the right side, bottom and left side, with a 5.0 cm flap and a button')
  })

  test('hangs from just above the pocket’s mouth, a little wider than the pocket', () => {
    const shape = flapShape(TRIMS.pockets![0]!)!
    const top = POCKET.y + POCKET.h / 2
    expect(shape.y + shape.h / 2).toBe(top + FLAP_GAP_MM)
    expect(shape.w).toBeGreaterThan(POCKET.w)
    expect(shape.sewn).toEqual(['top'])
    // Its button is on the flap, over the pocket.
    const button = flapButtonAt(TRIMS.pockets![0]!)!
    expect(pointInPolygon(button, pocketOutline(shape))).toBe(true)
    expect(pointInPolygon(button, pocketOutline(POCKET))).toBe(true)
  })

  test('only goes over an open top: sewing the top drops it, and it can’t be added then', () => {
    const pattern = { ...tee(), trims: TRIMS }
    const sewnTop = setPocketSewn({ pattern, id: 'pocket1', sewn: ['top', 'right', 'bottom'] })
    expect(sewnTop.trims!.pockets![0]!.flap).toBeUndefined()
    expect(setPocketFlap({ pattern: sewnTop, id: 'pocket1', flap: { h: 50 } }).trims!.pockets![0]!.flap).toBeUndefined()
    // The document check says why, for a pattern saved elsewhere.
    const bad = { ...tee(), trims: { pockets: [{ ...POCKET, sewn: ['top' as const, 'right' as const, 'bottom' as const], flap: { h: 50 } }] } }
    expect(issues(bad)).toEqual(['$.pattern.trims.pockets[0].flap: a flap needs the pocket open at the top'])
  })

  test('its height stays within the limits and no longer than the pocket, and goes with a smaller pocket', () => {
    const pattern = { ...tee(), trims: { pockets: [POCKET] } }
    expect(setPocketFlap({ pattern, id: 'pocket1', flap: { h: 500 } }).trims!.pockets![0]!.flap).toEqual({ h: 100 })
    expect(setPocketFlap({ pattern, id: 'pocket1', flap: { h: 5, button: true } }).trims!.pockets![0]!.flap).toEqual({ h: 30, button: true })
    const flapped = setPocketFlap({ pattern, id: 'pocket1', flap: { h: 90 } })
    expect(resizePocket({ pattern: flapped, id: 'pocket1', w: 120, h: 70 }).trims!.pockets![0]!.flap).toEqual({ h: 70 })
    expect(setPocketFlap({ pattern: flapped, id: 'pocket1', flap: null }).trims!.pockets![0]).toEqual(POCKET)
    expect(issues({ ...tee(), trims: { pockets: [{ ...POCKET, flap: { h: 140 } }] } })).toEqual(['$.pattern.trims.pockets[0].flap.h: out of range [30, 100]'])
  })

  test('the flap is checked as well as its pocket: one reaching over the neckline is reported against the pocket', () => {
    const high = { ...tee(), trims: { pockets: [{ ...POCKET, y: 540, flap: { h: 50 } }] } }
    expect(trimIssues({ pattern: high })).toEqual([{ code: 'trim-outside', trim: 'pocket1', name: 'Pocket 1', piece: 'front' }])
  })
})

describe('a pocket flap draped on the tee', () => {
  const messages: DrapeMessage[] = []
  const pattern = { ...tee(), trims: TRIMS }
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const done = messages.at(-1)!

  if (done.type !== 'done') {
    throw new Error('no drape')
  }

  const mesh = done.mesh
  const flat = { flat: mesh.flat, pieceOf: mesh.pieceOf, triangles: mesh.indices }
  const flapPiece = mesh.pieceIds.indexOf(flapPieceId('pocket1'))
  const pocketPiece = mesh.pieceIds.indexOf(pocketPieceId('pocket1'))

  test('it is cloth in the drape, and the drape settles', () => {
    expect(flapPiece).toBeGreaterThan(0)
    expect(pocketPiece).toBeGreaterThan(0)
    expect(mesh.settled).toBe(true)
  })

  test('it stays above its pocket: every point of it over the pocket is outside the pocket’s cloth', () => {
    const { checked, nearest, inside } = flapClearance({ mesh: flat, positions: mesh.positions, flapPiece, pocketPiece })
    expect(checked).toBeGreaterThan(5)
    // Resting on it, about a fabric's thickness out (2 mm for jersey), never inside it.
    expect(inside).toBe(0)
    expect(nearest).toBeGreaterThan(0.0015)
  })

  test('without cloth-to-cloth collision it sinks into the pocket (so the test means something)', () => {
    const built = addTrims({ built: clothFromPattern({ pattern, colliders: bodyColliders() }), pattern })
    const positions = simulateCloth(built.input, { maxSeconds: 10, selfCollision: 'off' }).positions
    const mesh = { flat: built.flat, pieceOf: built.pieceOf, triangles: built.triangles }
    const { inside } = flapClearance({ mesh, positions, flapPiece: built.pieceIds.indexOf(flapPieceId('pocket1')), pocketPiece: built.pieceIds.indexOf(pocketPieceId('pocket1')) })
    expect(inside).toBeGreaterThan(0)
  }, 20_000)

  test('it covers the mouth: its bottom edge hangs below the pocket’s top', () => {
    const p = mesh.positions
    const mouth = locate(flat, pocketPiece, [POCKET.x, POCKET.y + POCKET.h / 2 - 1])!
    const mouthY = baryPoint(p, mouth)[1]
    const shape = flapShape(TRIMS.pockets![0]!)!
    const hem = locate(flat, flapPiece, [shape.x, shape.y - shape.h / 2 + 1])!
    expect(baryPoint(p, hem)[1]).toBeLessThan(mouthY - 0.02)
  })

  test('a button on the flap’s spot lands on the flap, the outer layer', () => {
    const at = flapButtonAt(TRIMS.pockets![0]!)!
    const bary = locateButton({ mesh: { ...flat, pieceIds: mesh.pieceIds }, pattern, button: { piece: 'front', x: at[0], y: at[1] } })!
    expect(mesh.pieceOf[bary.tri[0]]).toBe(flapPiece)
  })
})

/**
 * How far each point of the flap over the pocket is out from the pocket's
 * cloth, along its outward normal: the nearest, and how many are inside.
 * Points by the flap's own seam and by its button (which holds the two
 * together) are left out.
 */
function flapClearance({ mesh, positions: p, flapPiece, pocketPiece }: { mesh: FlatMesh; positions: ArrayLike<number>; flapPiece: number; pocketPiece: number }) {
  const ring = pocketOutline(POCKET)
  const top = POCKET.y + POCKET.h / 2
  const button = flapButtonAt(TRIMS.pockets![0]!)!
  let checked = 0
  let inside = 0
  let nearest = Infinity

  for (let i = 0; i < mesh.pieceOf.length; i += 1) {
    const point: [number, number] = [mesh.flat[i * 2]!, mesh.flat[i * 2 + 1]!]

    if (mesh.pieceOf[i] !== flapPiece || !pointInPolygon(point, ring) || point[1] > top - 5 || Math.hypot(point[0] - button[0], point[1] - button[1]) < 20) {
      continue
    }

    const on = locate(mesh, pocketPiece, point)!
    const [x, y, z] = baryPoint(p, on)
    const [a, b, c] = on.tri.map((k) => [p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!])
    const u = [b![0]! - a![0]!, b![1]! - a![1]!, b![2]! - a![2]!]
    const v = [c![0]! - a![0]!, c![1]! - a![1]!, c![2]! - a![2]!]
    let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
    const length = Math.hypot(n[0]!, n[1]!, n[2]!)
    // Outward: the tee's front faces +z.
    n = n.map((value) => value / length)
    n = n[2]! < 0 ? n.map((value) => -value) : n
    const height = (p[i * 3]! - x) * n[0]! + (p[i * 3 + 1]! - y) * n[1]! + (p[i * 3 + 2]! - z) * n[2]!
    nearest = Math.min(nearest, height)
    inside += height < 0 ? 1 : 0
    checked += 1
  }

  return { checked, inside, nearest }
}
