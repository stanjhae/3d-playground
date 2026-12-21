import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { Matrix4, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { SLEEVES_FROM_BODY_SINCE, capTop, fitLine, hoodShifts, sleeveFromBody, sleevesFollowBody } from '../../scripts/print-space-rules.mjs'
import { gradientAlong, gradientPanelShift, gradientPlace, printSpaceGradientBox } from './base-gradient'
import type { PanelId } from './design-document'
import { PRINT_SPACES } from './print-space.gen'
import { panelPrintSpace } from './print-space'
import { resolveTemplate } from './template-manifest'

/**
 * Sleeves phased from the body (client, zip jacket, 19 Dec): the sleeve's
 * stripes and checks didn't meet the body's at the shoulder, because each
 * sleeve's print was measured from its own middle. From the zip jacket @2
 * on (`SLEEVES_FROM_BODY_SINCE`), a sleeve shares the body's zero height
 * and scale, shifted so that at the top of the shoulder it reads what the
 * body reads there. Tables already shipped are never re-phased.
 */

async function readBytes({ path }: { path: string }) {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (filePath: string) => Uint8Array<ArrayBuffer> }
  return readFileSync(path)
}

type Corner = { position: [number, number, number]; uv: [number, number] }

/** Every printing triangle of a model, its corners in model space with their print UVs. */
async function trianglesOf({ file }: { file: string }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const point = new Vector3()
  const triangles: Corner[][] = []

  for (const node of document.getRoot().listNodes()) {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix())
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const uv = primitive.getAttribute('TEXCOORD_1')
      const position = primitive.getAttribute('POSITION')!
      const indices = primitive.getIndices()?.getArray()
      if (!uv || !indices) continue
      for (let at = 0; at < indices.length; at += 3) {
        const corners = [0, 1, 2].map((k) => {
          const index = indices[at + k]!
          point.fromArray(position.getElement(index, [0, 0, 0])).applyMatrix4(matrix)
          return { position: point.toArray() as [number, number, number], uv: uv.getElement(index, [0, 0]) as [number, number] }
        })
        if (corners.some(({ uv: [u] }) => u < 0)) continue
        triangles.push(corners)
      }
    }
  }

  return triangles
}

/**
 * At the top of each shoulder, where the sleeve is sewn to the body: the
 * print-space point (metres) the sleeve's cap top reads, and the one the
 * nearest body cloth reads.
 */
async function shoulderMatch({ id, version }: { id: string; version: number }) {
  const resolved = resolveTemplate({ id, version })
  if (!resolved.ok) throw new Error(`${id}@${version}`)
  const { manifest } = resolved
  const table = PRINT_SPACES[manifest.geometry.file]!
  const triangles = await trianglesOf({ file: manifest.geometry.file })
  const inRect = (rect: { u0: number; u1: number; v0: number; v1: number }, [u, v]: [number, number]) => u >= rect.u0 && u <= rect.u1 && v >= rect.v0 && v <= rect.v1
  const { width, height } = manifest.atlas
  // The table is kept by render panel (the region named `left` renders as `right`).
  const rectOf = (panel: PanelId) => Object.values(manifest.regions).find((region) => region.renderPanel === panel)!.uv
  const printAt = (panel: PanelId, uv: [number, number]) => {
    const space = panelPrintSpace({ table, panel, rect: rectOf(panel), width, height })!
    const row = space.row((1 - uv[1]) * height - 0.5)
    return [row.x0 + row.dx * (uv[0] * width - 0.5), row.y] as const
  }
  const out: Record<string, { sleeve: readonly [number, number]; body: readonly [number, number] }> = {}

  for (const sleeve of ['left', 'right'] as const) {
    const rect = rectOf(sleeve)
    const own = triangles.filter((corners) => corners.every(({ uv }) => inRect(rect, uv)))
    const cap = capTop({ triangles: own.map((corners) => ({ uvs: corners.map(({ uv }) => uv), positions: corners.map(({ position }) => position) })), metresPerUv: table.metresPerUv })
    let best: { distance: number; panel: PanelId; uv: [number, number] } | null = null
    for (const panel of ['front', 'back'] as const) {
      const body = rectOf(panel)
      for (const corner of triangles.flat()) {
        if (!inRect(body, corner.uv)) continue
        const distance = Math.hypot(...corner.position.map((value, axis) => value - cap.point[axis]!))
        if (!best || distance < best.distance) best = { distance, panel, uv: corner.uv }
      }
    }
    out[sleeve] = { sleeve: printAt(sleeve, [cap.u, cap.v]), body: printAt(best!.panel, best!.uv) }
  }

  return out
}

/**
 * Every print-space table shipped before the zip jacket @2, as it was
 * (hash of its JSON): a base pattern or fill on a saved or published design
 * draws exactly as before. A new model adds its own table; none of these
 * may change.
 */
const SHIPPED_TABLES: Record<string, string> = {
  '/models/tee-real.glb': 'fa5360b2b322736a',
  '/models/tee-real-v5.glb': '73d359352f6db46a',
  '/models/tee-real-v6.glb': '30e068968808efc6',
  '/models/tee-real-v7.glb': 'a08e46e3e542d4e6',
  // The T-shirt @8 (21 Dec), its sleeves phased from the body.
  '/models/tee-real-v8.glb': 'bb25ebb73f797bce',
  '/models/hoodie.glb': '624c7f636012f0ae',
  '/models/mixed.glb': '3fced4ba6d5161eb',
  '/models/slip.glb': '8334d7a8ccf628f0',
  '/models/slip-v2.glb': '7926ce9f995a7caf',
  '/models/coat.glb': '2b6822704a91a0ca',
  '/models/coat-v2.glb': '43b98daf71a721f3',
  '/models/overall.glb': '307b2446943a8986',
  '/models/overall-v2.glb': '0718a70e63d1941f',
  '/models/garment-print.glb': 'd1ba8bb641b881a8',
  '/models/garment-print-v2.glb': '6d666bf20a002f9d',
  '/models/suit.glb': 'df120aae143c333c',
  '/models/tailored.glb': '3e4b9210f3b1c124',
  '/models/vest.glb': '59013021b7eef31e',
  '/models/crop.glb': '6f956cd7930633c8',
  '/models/dress.glb': '32d0c351c15d1c55',
  '/models/trousers.glb': '0655995eae2ca1e1',
  '/models/trousers-v2.glb': 'b24b6ae643898e80',
  '/models/bomber.glb': '0e39cd295961c7a2',
  '/models/trucker.glb': 'd4e2f87360f4b846',
}

/**
 * Round the whole armhole: how far (metres, up the print) each sleeve point
 * reads from the body cloth it is sewn to (within 6 mm), as the middle of
 * each 2 cm of height, front and back apart.
 */
async function seamOffsets({ id, version }: { id: string; version: number }) {
  const resolved = resolveTemplate({ id, version })
  if (!resolved.ok) throw new Error(`${id}@${version}`)
  const { manifest } = resolved
  const table = PRINT_SPACES[manifest.geometry.file]!
  const corners = (await trianglesOf({ file: manifest.geometry.file })).flat()
  type Corner = (typeof corners)[number]
  const { width, height } = manifest.atlas
  const NEAR = 0.006
  const cellOf = (position: readonly number[]) => position.map((value) => Math.floor(value / NEAR))
  // One entry per place on the cloth, with the height its print reads there.
  const pointsOf = (panel: PanelId) => {
    const rect = Object.values(manifest.regions).find((region) => region.renderPanel === panel)!.uv
    const space = panelPrintSpace({ table, panel, rect, width, height })!
    const points = new Map<string, { position: Corner['position']; up: number }>()
    for (const { uv, position } of corners) {
      if (uv[0] < rect.u0 || uv[0] > rect.u1 || uv[1] < rect.v0 || uv[1] > rect.v1) continue
      points.set(position.map((value) => value.toFixed(4)).join(), { position, up: space.row((1 - uv[1]) * height - 0.5).y })
    }
    return [...points.values()]
  }
  const grid = new Map<string, ReturnType<typeof pointsOf>>()
  for (const point of [...pointsOf('front'), ...pointsOf('back')]) {
    const key = cellOf(point.position).join()
    grid.set(key, [...(grid.get(key) ?? []), point])
  }
  const out: Record<string, number[]> = {}

  for (const sleeve of ['left', 'right'] as const) {
    const bins = new Map<string, number[]>()
    for (const point of pointsOf(sleeve)) {
      const [x, y, z] = cellOf(point.position) as [number, number, number]
      let best: { distance: number; up: number } | null = null
      for (let at = 0; at < 27; at += 1) {
        for (const body of grid.get([x + (at % 3) - 1, y + (Math.floor(at / 3) % 3) - 1, z + Math.floor(at / 9) - 1].join()) ?? []) {
          const distance = Math.hypot(...point.position.map((value, axis) => value - body.position[axis]!))
          if (distance < (best?.distance ?? NEAR)) best = { distance, up: body.up }
        }
      }
      if (!best) continue
      const key = `${Math.round(point.position[1]! * 50)} ${point.position[2]! > 0}`
      bins.set(key, [...(bins.get(key) ?? []), Math.abs(point.up - best.up)])
    }
    out[sleeve] = [...bins.values()].filter((bin) => bin.length >= 5).map((bin) => bin.sort((one, two) => one - two)[bin.length >> 1]!)
  }

  return out
}

describe('sleeves phased from the body (zip jacket @2)', () => {
  test('every table shipped before is unchanged', async () => {
    for (const [file, pinned] of Object.entries(SHIPPED_TABLES)) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(PRINT_SPACES[file])))
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 16)
      expect(hash, file).toBe(pinned)
    }
  })

  test('only from the version named, per template: every table shipped before keeps its phase', () => {
    expect(SLEEVES_FROM_BODY_SINCE).toMatchObject({ coat: 2 })
    expect(sleevesFollowBody({ templateId: 'coat', version: 2 })).toBe(true)
    expect(sleevesFollowBody({ templateId: 'coat', version: 3 })).toBe(true)
    expect(sleevesFollowBody({ templateId: 'coat', version: 1 })).toBe(false)
    for (const [templateId, version] of Object.entries(SLEEVES_FROM_BODY_SINCE)) {
      expect(sleevesFollowBody({ templateId, version: version - 1 }), templateId).toBe(false)
    }
    // The T-shirt from @8 on (client, 21 Dec); @4 to @7 keep their own-middle sleeves.
    expect(sleevesFollowBody({ templateId: 'tee-crew-short', version: 8 })).toBe(true)
    for (const version of [1, 2, 3, 4, 5, 6, 7]) expect(sleevesFollowBody({ templateId: 'tee-crew-short', version }), `tee @${version}`).toBe(false)
    for (const templateId of ['crop', 'bomber', 'trucker']) {
      expect(sleevesFollowBody({ templateId, version: 99 }), templateId).toBe(false)
    }
  })

  test('the rules: a line through the body\'s heights, and the sleeve\'s offset and shift that meet it at its cap', () => {
    const line = fitLine([
      [1, 0.2],
      [2, 0.4],
      [3, 0.6],
    ])
    expect(line.slope).toBeCloseTo(0.2, 9)
    expect(line.at(1.5)).toBeCloseTo(0.3, 9)
    const cap = capTop({
      triangles: [
        { uvs: [[0.1, 0.5], [0.2, 0.5], [0.15, 0.1]], positions: [[0, 1.4, 0], [0.02, 1.4, 0], [0.01, 1, 0]] },
        { uvs: [[0.1, 0.2], [0.2, 0.2], [0.15, 0.1]], positions: [[0, 1.1, 0], [0.02, 1.1, 0], [0.01, 1, 0]] },
      ],
      metresPerUv: 1,
    })
    expect(cap).toEqual({ point: [0.01, 1.4, 0], u: expect.closeTo(0.15, 9), v: 0.5 })
    const { offset, shift } = sleeveFromBody({ cap, metresPerUv: 1, rawAcross: (u) => u - 0.15, bodyHeightAt: (y) => y - 0.9, bodyAcrossAt: () => 0.25 })
    // Its cap reads 0.5 m up and 0.25 m across, as the body there does.
    expect(cap.v + offset).toBeCloseTo(0.5, 9)
    expect(shift).toBeCloseTo(0.25, 9)
  })

  test('on the zip jacket @2 each sleeve meets the body at the top of the shoulder, within a centimetre and a half', async () => {
    const match = await shoulderMatch({ id: 'coat', version: 2 })
    for (const [sleeve, { sleeve: at, body }] of Object.entries(match)) {
      expect(Math.abs(at[0] - body[0]), `${sleeve} across`).toBeLessThan(0.015)
      expect(Math.abs(at[1] - body[1]), `${sleeve} up`).toBeLessThan(0.015)
    }
  }, 30_000)

  test('and stays within 2 cm of it all round the armhole, where @1 is over 8 cm out', async () => {
    const [now, before] = [await seamOffsets({ id: 'coat', version: 2 }), await seamOffsets({ id: 'coat', version: 1 })]
    for (const sleeve of ['left', 'right']) {
      expect(now[sleeve]!.length, sleeve).toBeGreaterThan(20)
      expect(Math.max(...now[sleeve]!), sleeve).toBeLessThan(0.02)
      expect(Math.min(...before[sleeve]!), sleeve).toBeGreaterThan(0.08)
    }
  }, 30_000)

  // A sleeve's rows run square to the arm, so where it hangs forward or out they leave the body's, most at the underarm.
  // A T-shirt's armhole is short: 2 cm bins, front and back, give it 14 a sleeve, where the long-sleeved garments have over 20.
  const BINS: Record<string, number> = { 'tee-crew-short': 12 }
  const OTHERS = Object.entries(SLEEVES_FROM_BODY_SINCE).filter(([id]) => id !== 'coat')

  test.each(OTHERS)('on the %s @%i each sleeve meets the body at the top of the shoulder, and drifts no more than 4.5 cm by the underarm', async (id, version) => {
    const match = await shoulderMatch({ id, version })
    for (const [sleeve, { sleeve: at, body }] of Object.entries(match)) {
      expect(Math.abs(at[0] - body[0]), `${sleeve} across`).toBeLessThan(0.015)
      expect(Math.abs(at[1] - body[1]), `${sleeve} up`).toBeLessThan(0.015)
    }
    const [now, before] = [await seamOffsets({ id, version }), await seamOffsets({ id, version: version - 1 })]
    for (const sleeve of ['left', 'right']) {
      expect(now[sleeve]!.length, sleeve).toBeGreaterThan(BINS[id] ?? 20)
      expect(Math.max(...now[sleeve]!), sleeve).toBeLessThan(0.045)
      // The version before measured each sleeve from its own middle: further out, or (the suit) by luck within 1.5 cm too.
      expect(Math.max(...now[sleeve]!), sleeve).toBeLessThan(Math.max(0.015, ...before[sleeve]!))
    }
  }, 30_000)

  test('a two-colour blend on the T-shirt @8 takes each sleeve where it is measured, and at the top of each shoulder its colour is the body\'s', async () => {
    const table = (version: number) => {
      const resolved = resolveTemplate({ id: 'tee-crew-short', version })
      if (!resolved.ok) throw new Error(`tee @${version}`)
      return PRINT_SPACES[resolved.manifest.geometry.file]!
    }
    const [seven, eight] = [table(7), table(8)]
    const box = printSpaceGradientBox({ table: eight })
    for (const panel of ['left', 'right']) {
      // @7's sleeves are measured from their own middles, so the blend hangs them from an estimate; @8's need none.
      expect(gradientPanelShift({ table: seven, panel, box: printSpaceGradientBox({ table: seven }) }), panel).not.toEqual({ dy: 0, x: null })
      expect(gradientPanelShift({ table: eight, panel, box }), panel).toEqual({ dy: 0, x: null })
    }
    const match = await shoulderMatch({ id: 'tee-crew-short', version: 8 })
    for (const [sleeve, { sleeve: at, body }] of Object.entries(match)) {
      for (const direction of ['down', 'right'] as const) {
        const share = (panel: string, [x, y]: readonly [number, number]) => gradientAlong({ direction, ...gradientPlace({ table: eight, panel, box, x, y }) })
        // Within 2% of the blend from one end to the other: a centimetre and a half on a garment 70 cm long.
        expect(Math.abs(share(sleeve, at) - share('front', body)), `${sleeve} ${direction}`).toBeLessThan(0.02)
      }
    }
  }, 30_000)

  test('a hood’s halves meet at the centre back: each row is shifted so its seam reads across 0', () => {
    const shifts = hoodShifts({ seams: [[], [0.1, 0.12], [], [], [-0.2]] })
    expect(shifts.map((value) => Number(value.toFixed(4)))).toEqual([-0.11, -0.11, -0.11, 0.2, 0.2])
    expect(hoodShifts({ seams: [[], []] })).toEqual([0, 0])
  })

  test('on the zip jacket @1, kept as it was, they don\'t: its sleeves are measured from their own middles', async () => {
    const match = await shoulderMatch({ id: 'coat', version: 1 })
    for (const [sleeve, { sleeve: at, body }] of Object.entries(match)) {
      expect(Math.max(Math.abs(at[0] - body[0]), Math.abs(at[1] - body[1])), sleeve).toBeGreaterThan(0.05)
    }
  }, 30_000)
})
