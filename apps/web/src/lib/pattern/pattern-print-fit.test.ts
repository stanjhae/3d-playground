import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { beforeAll, describe, expect, test } from 'vitest'
import { DRAPE_SHAPE } from '../cloth/colliders'

import { type DrapedMesh, runDrapeJob } from '../cloth/drape-job'
import type { PanelId } from '../design-document'
import { TEE_CREW_SHORT_V7 } from '../templates/tee-v7'
import { patternPrintUv, patternSeat } from './pattern-scene'
import { expandPieces } from './mirror'
import { patternTemplateFor } from './templates'

/**
 * A pattern drape prints where the garment model prints (beta, 4 Dec): the
 * tee's own pattern, draped, against the tee @7 model. Every cloth point is
 * matched to the nearest model point of its panel, and its print position
 * (panel-normalised) compared with the model's there.
 *
 * Before the print frames, the front and back were off by a sixth of the
 * panel (a design 1.4 times too big, cut off at the side seams).
 */

type ModelPoint = [x: number, y: number, z: number, u: number, v: number]

const UNIT = { u0: 0, v0: 0, u1: 1, v1: 1 }
let model: Record<string, ModelPoint[]> = {}
let mesh: DrapedMesh

beforeAll(async () => {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (path: string) => Uint8Array }
  // @ts-expect-error no types for the Draco decoder
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(readFileSync(`public${TEE_CREW_SHORT_V7.geometry.file}`))
  model = {}

  for (const node of document.getRoot().listNodes()) {
    const m = node.getWorldMatrix() as number[]

    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const positions = primitive.getAttribute('POSITION')!.getArray()!
      const uvs = primitive.getAttribute('TEXCOORD_1')?.getArray()

      if (!uvs) {
        continue
      }

      for (const [panel, region] of Object.entries(TEE_CREW_SHORT_V7.regions)) {
        const r = region.uv

        for (let i = 0; i < uvs.length / 2; i += 1) {
          const u = uvs[i * 2]!
          const v = uvs[i * 2 + 1]!

          if (u < r.u0 || u > r.u1 || v < r.v0 || v > r.v1) {
            continue
          }

          const [x, y, z] = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]
          ;(model[panel] ??= []).push([
            m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
            m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
            m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
            (u - r.u0) / (r.u1 - r.u0),
            (v - r.v0) / (r.v1 - r.v0),
          ])
        }
      }
    }
  }

  const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
  runDrapeJob({ type: 'drape', job: 1, pattern: template.pattern }, (message) => {
    if (message.type === 'done') {
      mesh = message.mesh
    }
  })
}, 60_000)

/** The median distance, in panel widths, between the drape's print and the model's, per piece. */
function printError({ printFrames }: { printFrames: boolean }) {
  const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!

  if (!printFrames) {
    delete template.printFrames
  }

  const renderPanels = Object.fromEntries(Object.keys(TEE_CREW_SHORT_V7.regions).map((panel) => [panel, panel as PanelId]))
  const panelUv = Object.fromEntries(Object.keys(renderPanels).map((panel) => [panel, UNIT]))
  const uv = patternPrintUvFor({ template, renderPanels, panelUv })
  const seat = patternSeat({ pattern: template.pattern })
  const pieces = new Map(expandPieces({ pattern: template.pattern }).map((piece) => [piece.id, piece]))
  const errors: Record<string, number> = {}

  mesh.pieceIds.forEach((id, which) => {
    const points = model[pieces.get(id)!.panel]!
    const distances: number[] = []

    for (let i = 0; i < mesh.pieceOf.length; i += 1) {
      if (mesh.pieceOf[i] !== which) {
        continue
      }

      const x = mesh.positions[i * 3]! + seat[0]
      const y = mesh.positions[i * 3 + 1]! + seat[1]
      const z = mesh.positions[i * 3 + 2]! + seat[2]
      let best = Infinity
      let nearest: ModelPoint | null = null

      for (const point of points) {
        const d = (point[0] - x) ** 2 + (point[1] - y) ** 2 + (point[2] - z) ** 2

        if (d < best) {
          best = d
          nearest = point
        }
      }

      // Only cloth lying on the model's panel: within 3 cm.
      if (nearest && Math.sqrt(best) < 0.03) {
        distances.push(Math.hypot(uv[i * 2]! - nearest[3], uv[i * 2 + 1]! - nearest[4]))
      }
    }

    distances.sort((a, b) => a - b)
    errors[id] = Number(distances[distances.length >> 1]!.toFixed(3))
  })

  return errors
}

function patternPrintUvFor({
  template,
  renderPanels,
  panelUv,
}: {
  template: NonNullable<ReturnType<typeof patternTemplateFor>>
  renderPanels: Record<string, PanelId>
  panelUv: Record<string, typeof UNIT>
}) {
  return patternPrintUv({ mesh, render: { pattern: template.pattern, renderPanels }, panelUv, template })
}

describe('a pattern drape prints where the tee model prints', () => {
  // Pinned to the flat drape body's numbers (engine 2): `round-drape.test.ts` holds the round one.
  test.skipIf(DRAPE_SHAPE === 'round')('front and back land within 5% of the model, from a sixth off', () => {
    const before = printError({ printFrames: false })
    const after = printError({ printFrames: true })

    expect(before.front).toBeGreaterThan(0.12)
    expect(before.back).toBeGreaterThan(0.12)
    expect(after.front).toBeLessThan(0.05)
    expect(after.back).toBeLessThan(0.05)
  })

  /**
   * The same sleeve, read round its own axis rather than at its front-most
   * point, so it holds on either drape body. On the round body (engine 3)
   * the sleeve hangs a little flatter, pressed like a sleeve on a hanger:
   * its front is a flat face about 6 cm tall, and the front-most point of a
   * wide slice landed anywhere on it (a "half turn" of 0.33 where the model
   * has 0.5). Round the axis, the print sits where the model has it on both
   * bodies (14 Dec).
   */
  test('round its axis, a sleeve prints its top, front and back where the model does, on either drape body', () => {
    const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
    const renderPanels = Object.fromEntries(Object.keys(TEE_CREW_SHORT_V7.regions).map((panel) => [panel, panel as PanelId]))
    const panelUv = Object.fromEntries(Object.keys(renderPanels).map((panel) => [panel, UNIT]))
    const uv = patternPrintUvFor({ template, renderPanels, panelUv })
    const pieces = new Map(expandPieces({ pattern: template.pattern }).map((piece) => [piece.id, piece]))
    const seen: Record<string, { top: number; front: number; back: number }> = {}

    mesh.pieceIds.forEach((id, which) => {
      const panel = pieces.get(id)!.panel

      if (panel !== 'left' && panel !== 'right') {
        return
      }

      const points: Array<{ x: number; y: number; z: number; u: number }> = []

      for (let i = 0; i < mesh.pieceOf.length; i += 1) {
        if (mesh.pieceOf[i] === which) {
          points.push({ x: Math.abs(mesh.positions[i * 3]!), y: mesh.positions[i * 3 + 1]!, z: mesh.positions[i * 3 + 2]!, u: uv[i * 2]! })
        }
      }

      const reach = Math.max(...points.map((p) => p.x))
      const span = reach - Math.min(...points.map((p) => p.x))
      // A thin ring halfway along the arm, and its centre.
      const ring = points.filter((p) => Math.abs(p.x - (reach - span / 2)) < span * 0.06)
      const cy = ring.reduce((sum, p) => sum + p.y, 0) / ring.length
      const cz = ring.reduce((sum, p) => sum + p.z, 0) / ring.length
      // The print at the point round the ring nearest an angle from the top (+90° the front).
      const at = (degrees: number) =>
        ring.reduce((best, p) => {
          const turn = (q: typeof p) => Math.abs(((((Math.atan2(q.z - cz, q.y - cy) * 180) / Math.PI - degrees) % 360) + 540) % 360 - 180)
          return turn(p) < turn(best) ? p : best
        }).u

      seen[panel] = { top: Number(at(0).toFixed(2)), front: Number(at(90).toFixed(2)), back: Number(at(-90).toFixed(2)) }
    })

    // The model: the outside (top) at u 0.5; the left sleeve's front at 0.25 and back at 0.75, the right's the other way.
    expect(seen.left!.top).toBeCloseTo(0.5, 1)
    expect(seen.right!.top).toBeCloseTo(0.5, 1)
    expect(Math.abs(seen.left!.front - 0.25), JSON.stringify(seen)).toBeLessThan(0.08)
    expect(Math.abs(seen.left!.back - 0.75), JSON.stringify(seen)).toBeLessThan(0.08)
    expect(Math.abs(seen.right!.front - 0.75), JSON.stringify(seen)).toBeLessThan(0.08)
    expect(Math.abs(seen.right!.back - 0.25), JSON.stringify(seen)).toBeLessThan(0.08)
  })

  // A sleeve is matched by where on the arm a point lies, not by nearest
  // model point: the drape's narrower sleeve sits inside the model's, so a
  // nearest point snaps to whichever side is closer.
  // Pinned to the flat drape body's numbers (engine 2): `round-drape.test.ts` holds the round one.
  test.skipIf(DRAPE_SHAPE === 'round')('a sleeve prints its outside at the middle, its front on the model\'s front, its cuff at the cuff', () => {
    const template = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
    const renderPanels = Object.fromEntries(Object.keys(TEE_CREW_SHORT_V7.regions).map((panel) => [panel, panel as PanelId]))
    const panelUv = Object.fromEntries(Object.keys(renderPanels).map((panel) => [panel, UNIT]))
    const uv = patternPrintUvFor({ template, renderPanels, panelUv })
    const pieces = new Map(expandPieces({ pattern: template.pattern }).map((piece) => [piece.id, piece]))
    const found: Record<string, unknown> = {}

    mesh.pieceIds.forEach((id, which) => {
      const panel = pieces.get(id)!.panel

      if (panel !== 'left' && panel !== 'right') {
        return
      }

      const points: Array<{ x: number; y: number; z: number; u: number; v: number }> = []

      for (let i = 0; i < mesh.pieceOf.length; i += 1) {
        if (mesh.pieceOf[i] === which) {
          points.push({ x: mesh.positions[i * 3]!, y: mesh.positions[i * 3 + 1]!, z: mesh.positions[i * 3 + 2]!, u: uv[i * 2]!, v: uv[i * 2 + 1]! })
        }
      }

      const out = (p: { x: number }) => Math.abs(p.x)
      const reach = Math.max(...points.map(out))
      const span = reach - Math.min(...points.map(out))
      // Halfway along the arm: the top, the front and the back of the sleeve.
      const middle = points.filter((p) => Math.abs(out(p) - (reach - span / 2)) < span * 0.15)
      const top = middle.reduce((a, b) => (b.y > a.y ? b : a))
      const front = middle.reduce((a, b) => (b.z > a.z ? b : a))
      const back = middle.reduce((a, b) => (b.z < a.z ? b : a))
      const cuff = points.filter((p) => out(p) > reach - span * 0.08)
      const cap = points.filter((p) => out(p) < reach - span * 0.85)
      const mean = (list: typeof points) => list.reduce((sum, p) => sum + p.v, 0) / list.length

      found[panel] = {
        top: Number(top.u.toFixed(2)),
        frontBeforeBack: panel === 'left' ? front.u < back.u : front.u > back.u,
        halfTurn: Number(Math.abs(front.u - back.u).toFixed(2)),
        cuff: Number(mean(cuff).toFixed(2)),
        capAboveMiddle: mean(cap) > 0.6,
      }
    })

    // The model: outside at u 0.5; the left sleeve's front at 0.25, the
    // right's at 0.75, so front to back is half the print; the cuff at v
    // 0.04, the cap at v 1. Through the whole frame a sleeve's print was
    // about 1.5 times too big (front to back 0.35) and began 0.17 up.
    for (const panel of ['left', 'right']) {
      const seen = found[panel] as { top: number; frontBeforeBack: boolean; halfTurn: number; cuff: number; capAboveMiddle: boolean }
      expect({
        panel,
        seen,
        top: Math.abs(seen.top - 0.5) < 0.08,
        front: seen.frontBeforeBack,
        // The drafted block's sleeve (pattern version 2) is wider round the arm than the model's, about 0.67 here: the print keeps the model's scale.
        scale: seen.halfTurn > 0.42 && seen.halfTurn < 0.72,
        cuff: seen.cuff < 0.1,
        cap: seen.capAboveMiddle,
      }).toMatchObject({ panel, top: true, front: true, scale: true, cuff: true, cap: true })
    }
  })
})
