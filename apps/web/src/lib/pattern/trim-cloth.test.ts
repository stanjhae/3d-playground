import { describe, expect, test } from 'vitest'

import { type DrapeMessage, type DrapedMesh, runDrapeJob } from '../cloth/drape-job'
import { simulateCloth } from '../cloth/solver'
import { decodeMesh, encodeMesh } from './mesh-codec'
import type { CanonicalPattern, PatternTrims } from './pattern-document'
import { hashPattern } from './pattern-hash'
import { patternTemplateFor } from './templates'
import { baryPoint, locate, locateButton, pocketPieceId, trimLayout } from './trim-cloth'
import { addButtonSomewhere, addPocket, trimIssues } from './trims'

/**
 * Trims as cloth: the solver's attach constraint, finding a piece point on
 * a mesh, and real drapes of the tee (and the hoodie and coat) with a
 * pocket sewn on. The drape timings logged here are the PR's numbers.
 */

function template(templateId: string, templateVersion = 1): CanonicalPattern {
  return patternTemplateFor({ templateId, templateVersion })!.pattern
}

const TEE_TRIMS: PatternTrims = {
  pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
  buttons: [{ id: 'button1', piece: 'front', x: 112, y: 500, size: 15 }],
  collar: { style: 'rib', height: 20 },
}

function drape(pattern: CanonicalPattern) {
  const messages: DrapeMessage[] = []
  const started = performance.now()
  runDrapeJob({ type: 'drape', job: 1, pattern }, (message) => messages.push(message))
  const ms = performance.now() - started
  const done = messages.at(-1)!

  if (done.type !== 'done') {
    throw new Error(done.type === 'failed' ? done.message : 'no drape')
  }

  return { mesh: done.mesh, ms }
}

function distance(p: ArrayLike<number>, i: number, j: number) {
  return Math.hypot(p[i * 3]! - p[j * 3]!, p[i * 3 + 1]! - p[j * 3 + 1]!, p[i * 3 + 2]! - p[j * 3 + 2]!)
}

describe('the attach constraint', () => {
  // A free particle above a fixed triangle in the floor's plane, out of reach of anything else.
  const input = (compliance?: number) => ({
    positions: Float64Array.from([0, 1, 0, 0.2, 1, 0, 0, 1, 0.2, 0.05, 1.1, 0.05]),
    links: new Uint32Array(),
    rest: new Float64Array(),
    compliance: new Float64Array(),
    stitches: new Uint32Array(),
    colliders: [],
    pinned: Uint8Array.from([1, 1, 1, 0]),
    attach: {
      particle: Uint32Array.from([3]),
      tri: Uint32Array.from([0, 1, 2]),
      weights: Float64Array.from([0.5, 0.25, 0.25]),
      ...(compliance === undefined ? {} : { compliance: Float64Array.from([compliance]) }),
    },
  })

  test('pulls a particle onto its point in another piece’s triangle', () => {
    const result = simulateCloth(input(), { maxSeconds: 1 })
    // 0.5·(0,1,0) + 0.25·(0.2,1,0) + 0.25·(0,1,0.2)
    expect(result.positions[9]).toBeCloseTo(0.05, 4)
    expect(result.positions[10]).toBeCloseTo(1, 4)
    expect(result.positions[11]).toBeCloseTo(0.05, 4)
  })

  test('a soft one only rests the cloth there: gravity sags it further', () => {
    const sewn = simulateCloth(input(0), { maxSeconds: 1 }).positions[10]!
    const soft = simulateCloth(input(1e-2), { maxSeconds: 1 }).positions[10]!
    expect(soft).toBeLessThan(sewn - 0.005)
  })

  test('no attach, no change: a drape without trims is the same as before', () => {
    const { attach: _attach, ...plain } = input()
    void _attach
    const a = simulateCloth(plain, { maxSeconds: 0.5 })
    const b = simulateCloth({ ...plain, attach: { particle: new Uint32Array(), tri: new Uint32Array(), weights: new Float64Array() } }, { maxSeconds: 0.5 })
    expect(Array.from(b.positions)).toEqual(Array.from(a.positions))
  })
})

describe('locating a piece point', () => {
  // Two triangles of piece 0 making a 10 mm square, and one of piece 1.
  const mesh = {
    flat: Float64Array.from([0, 0, 10, 0, 10, 10, 0, 10, 50, 50, 60, 50, 50, 60]),
    pieceOf: Uint16Array.from([0, 0, 0, 0, 1, 1, 1]),
    triangles: Uint32Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6]),
  }

  test('finds the triangle and weights that give the point back', () => {
    const at = locate(mesh, 0, [7, 2])!
    expect(at.tri).toEqual([0, 1, 2])
    expect(at.weights.reduce((sum, w) => sum + w, 0)).toBeCloseTo(1, 12)
    const positions = Float64Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const [x, y] = baryPoint(positions, at)
    expect(x).toBeCloseTo(7, 9)
    expect(y).toBeCloseTo(2, 9)
  })

  test('only on the piece asked for, and clamped onto the nearest triangle just outside', () => {
    expect(locate(mesh, 1, [7, 2])!.tri).toEqual([4, 5, 6])
    const outside = locate(mesh, 0, [12, 5])!
    expect(Math.min(...outside.weights)).toBeGreaterThanOrEqual(0)
    expect(locate(mesh, 2, [0, 0])).toBeNull()
  })
})

describe('draping the tee with trims', () => {
  const plain = template('tee-crew-short', 7)
  const trimmed = { ...plain, trims: TEE_TRIMS }
  let runs: { plain: ReturnType<typeof drape>; trimmed: ReturnType<typeof drape> } | null = null
  const both = () => (runs ??= { plain: drape(plain), trimmed: drape(trimmed) })

  test('the pocket is real cloth: sewn on along its sides and bottom, open at the top, within the particle budget', () => {
    const { plain: before, trimmed: after } = both()
    const mesh = after.mesh
    expect(mesh.settled).toBe(true)
    expect(mesh.pieceIds).toEqual([...before.mesh.pieceIds, pocketPieceId('pocket1')])

    const added = mesh.pieceOf.length - before.mesh.pieceOf.length
    expect(added / before.mesh.pieceOf.length).toBeLessThanOrEqual(0.15)

    const layout = trimLayout({ mesh, pattern: trimmed })
    expect(layout.pockets).toHaveLength(1)
    const pocket = layout.pockets[0]!
    expect(pocket.ring.length).toBeGreaterThan(20)
    expect(pocket.sewn.some((flag) => flag === 0)).toBe(true)

    // Each sewn particle sits on the front, the open top stands off it a little.
    const front = Array.from({ length: mesh.pieceOf.length }, (_, i) => i).filter((i) => mesh.pieceOf[i] === pocket.host)
    const nearest = (i: number) => Math.min(...front.map((j) => distance(mesh.positions, i, j)))
    const sewnGap = Math.max(...Array.from(pocket.ring).filter((_, k) => pocket.sewn[k]).map(nearest))
    // Within a mesh triangle (25 mm) of a front particle: the attach holds it to the front's surface.
    expect(sewnGap).toBeLessThan(0.025)

    // The draped neckline loops all the way round for the collar.
    expect(layout.neckLoop.length).toBeGreaterThan(10)

    // The button lands on the pocket (it covers that point of the front).
    const button = locateButton({ mesh: { ...mesh, triangles: mesh.indices }, pattern: trimmed, button: TEE_TRIMS.buttons![0]! })!
    expect(mesh.pieceOf[button.tri[0]]).toBe(pocket.piece)

    console.info(
      JSON.stringify({
        drape: 'tee-crew-short@7',
        plainMs: Math.round(before.ms),
        trimmedMs: Math.round(after.ms),
        plainParticles: before.mesh.pieceOf.length,
        trimmedParticles: mesh.pieceOf.length,
        addedShare: Math.round((added / before.mesh.pieceOf.length) * 1000) / 10,
        plainSeconds: before.mesh.seconds,
        trimmedSeconds: mesh.seconds,
        sewnGapMm: Math.round(sewnGap * 1000),
      }),
    )
  }, 120_000)

  test('a stored drape is dressed the same as a fresh one', async () => {
    const { trimmed: after } = both()
    const bytes = encodeMesh({ mesh: after.mesh, patternHash: await hashPattern({ pattern: trimmed }) })
    const stored: DrapedMesh = decodeMesh(bytes)
    const fresh = trimLayout({ mesh: after.mesh, pattern: trimmed })
    const again = trimLayout({ mesh: stored, pattern: trimmed })
    expect(Array.from(again.pockets[0]!.ring)).toEqual(Array.from(fresh.pockets[0]!.ring))
    expect(Array.from(again.pockets[0]!.sewn)).toEqual(Array.from(fresh.pockets[0]!.sewn))
    expect(Array.from(again.neckLoop)).toEqual(Array.from(fresh.neckLoop))
  }, 120_000)

  test('two pockets of the largest size still stay within 15% more particles', () => {
    const big = {
      ...plain,
      trims: {
        pockets: [
          { id: 'pocket1', piece: 'front', x: 0, y: 200, w: 300, h: 220, r: 30, sewn: ['right' as const, 'bottom' as const, 'left' as const] },
          { id: 'pocket2', piece: 'back', x: 0, y: 200, w: 300, h: 220, r: 30, sewn: ['right' as const, 'bottom' as const, 'left' as const] },
        ],
      },
    }
    expect(trimIssues({ pattern: big })).toEqual([])
    const { mesh } = drape(big)
    const base = both().plain.mesh.pieceOf.length
    expect((mesh.pieceOf.length - base) / base).toBeLessThanOrEqual(0.15)
    expect(mesh.settled).toBe(true)
    // The back pocket drapes on the back.
    expect(trimLayout({ mesh, pattern: big }).pockets.map((pocket) => mesh.pieceIds[pocket.host])).toEqual(['front', 'back'])
  }, 120_000)
})

describe('trims on the hoodie and the coat', () => {
  for (const templateId of ['hoodie', 'coat']) {
    test(`${templateId}: a pocket and buttons drape and settle`, () => {
      let pattern = template(templateId)
      const pocket = addPocket({ pattern, pieceId: 'front' })
      expect(pocket.ok).toBe(true)
      pattern = pocket.ok ? pocket.pattern : pattern

      for (let k = 0; k < 3; k += 1) {
        const button = addButtonSomewhere({ pattern, pieceId: 'front' })
        expect(button.ok).toBe(true)
        pattern = button.ok ? button.pattern : pattern
      }

      expect(trimIssues({ pattern })).toEqual([])
      const { mesh, ms } = drape(pattern)
      expect(mesh.settled).toBe(true)
      const layout = trimLayout({ mesh, pattern })
      expect(layout.pockets[0]!.ring.length).toBeGreaterThan(20)
      console.info(JSON.stringify({ drape: `${templateId}@1 with a pocket`, ms: Math.round(ms), particles: mesh.pieceOf.length, seconds: mesh.seconds }))
    }, 120_000)
  }
})
