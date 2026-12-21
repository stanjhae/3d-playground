import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { Matrix4, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { type CanonicalDocument, createEmptyCanonicalDocument } from './canonical-document'
import type { PanelId } from './design-document'
import { type AtlasBuffer, createAtlasBuffer, rasterizeLayers } from './paint-atlas'
import { PRINT_SPACES } from './print-space.gen'
import PRINT_SPACE_SHAS from './print-space.shas.json'
import { panelPrintSpace, printSpaceTable } from './print-space'
import { toRenderDocument } from './render-projection'
import { TEMPLATE_IDS, currentTemplateFor, resolveTemplate } from './template-manifest'

/**
 * Prints that match at the seams (collaborator point 8, 6 Dec): his check
 * tee's squares were offset at the side seams and smaller on the sleeves.
 * These read each model's own mesh, find every edge the cloth sews together
 * that the atlas holds twice (a seam), and sample the atlas just inside each
 * side of it: the same colour on both sides is a print that meets itself.
 */

const SIZE = 1024

/** Node's file reader; tests run in Vitest, not the browser bundle. */
async function readBytes({ path }: { path: string }) {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (filePath: string) => Uint8Array<ArrayBuffer> }
  return readFileSync(path)
}

type SeamSide = { uv: number[]; inside: number[] }

/** Every seam of a model, sampled at three points along each sewn edge. */
async function seamsOf({ file }: { file: string }) {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const point = new Vector3()
  const edges = new Map<string, Array<{ a: number[]; b: number[]; opposite: number[] }>>()
  const keyOf = (p: number[]) => p.map((value) => Math.round(value * 2000)).join(',')

  for (const node of document.getRoot().listNodes()) {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix())

    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const uv = primitive.getAttribute('TEXCOORD_1')
      const position = primitive.getAttribute('POSITION')!
      const indices = primitive.getIndices()?.getArray()

      if (!uv) continue

      const count = indices ? indices.length : position.getCount()
      for (let at = 0; at < count; at += 3) {
        const corners = [0, 1, 2].map((k) => (indices ? indices[at + k]! : at + k))
        const uvs = corners.map((corner) => uv.getElement(corner, []))
        if (uvs.some(([u]) => u! < 0)) continue
        const keys = corners.map((corner) => keyOf(point.fromArray(position.getElement(corner, [])).applyMatrix4(matrix).toArray()))

        for (let k = 0; k < 3; k += 1) {
          const [first, second] = [k, (k + 1) % 3]
          const flip = keys[first]! > keys[second]!
          const key = flip ? `${keys[second]}|${keys[first]}` : `${keys[first]}|${keys[second]}`
          const list = edges.get(key) ?? []
          list.push({ a: uvs[flip ? second : first]!, b: uvs[flip ? first : second]!, opposite: uvs[(k + 2) % 3]! })
          edges.set(key, list)
        }
      }
    }
  }

  const seams: Array<{ one: SeamSide; two: SeamSide }> = []
  for (const list of edges.values()) {
    if (list.length !== 2) continue
    const [one, two] = list as [(typeof list)[0], (typeof list)[0]]
    if (Math.hypot(one.a[0]! - two.a[0]!, one.a[1]! - two.a[1]!) + Math.hypot(one.b[0]! - two.b[0]!, one.b[1]! - two.b[1]!) < 0.002) continue

    for (const s of [0.25, 0.5, 0.75]) {
      const side = (edge: typeof one): SeamSide => {
        const at = [edge.a[0]! + (edge.b[0]! - edge.a[0]!) * s, edge.a[1]! + (edge.b[1]! - edge.a[1]!) * s]
        const toward = [edge.opposite[0]! - at[0]!, edge.opposite[1]! - at[1]!]
        const length = Math.hypot(toward[0]!, toward[1]!) || 1
        // Half a texel in: off the seam line itself, still beside it.
        return { uv: at, inside: [at[0]! + (toward[0]! / length) * (0.5 / SIZE), at[1]! + (toward[1]! / length) * (0.5 / SIZE)] }
      }
      seams.push({ one: side(one), two: side(two) })
    }
  }

  return seams
}

function panelAt({ rects, uv: [u, v] }: { rects: Record<string, { u0: number; v0: number; u1: number; v1: number }>; uv: number[] }) {
  return Object.entries(rects).find(([, rect]) => u! >= rect.u0 - 0.003 && u! <= rect.u1 + 0.003 && v! >= rect.v0 - 0.003 && v! <= rect.v1 + 0.003)?.[0] ?? null
}

/** Ink or ground at a UV: ink is the dark half of a light/dark print; transparent is the ground (the cloth). */
function inkAt({ buffer, uv: [u, v] }: { buffer: AtlasBuffer; uv: number[] }) {
  const column = Math.min(SIZE - 1, Math.floor(u! * SIZE))
  const row = Math.min(SIZE - 1, Math.floor((1 - v!) * SIZE))
  const index = (row * SIZE + column) * 4
  return buffer.pixels[index + 3]! >= 128 && buffer.pixels[index]! < 128
}

function checkDocument({ templateId, variant, version }: { templateId: string; variant: 'fill' | 'base' | 'turned'; version?: number }) {
  const document = createEmptyCanonicalDocument({ templateId: templateId as never, ...(version ? { version } : {}) }) as CanonicalDocument

  if (variant === 'base') {
    document.base = { kind: 'check', colors: ['#ffffff', '#000000'], period: 0.06 }
  } else if (variant === 'turned') {
    document.base = { kind: 'stripes', colors: ['#ffffff', '#000000'], period: 0.03, angle: 0.6 }
  } else {
    for (const panel of Object.keys(document.panels) as Array<keyof typeof document.panels>) {
      document.panels[panel]!.layers = [
        { id: `fill-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { pattern: 'check', colors: ['#ffffff', '#000000'] }, tile: 0.2, rotation: 0 },
      ]
    }
  }

  return toRenderDocument({ document }).document
}

/** How many of the front-to-back seam samples show the same side of the check on both sides. */
async function sideSeamAgreement({ templateId, variant, version }: { templateId: string; variant: 'fill' | 'base' | 'turned'; version?: number }) {
  const manifest = version ? (resolveTemplate({ id: templateId, version }) as { manifest: { geometry: { file: string } } }).manifest : currentTemplateFor({ templateId })
  const render = checkDocument({ templateId, variant, version })
  const buffer = rasterizeLayers({ document: render, width: SIZE, height: SIZE })
  let same = 0
  let total = 0

  for (const { one, two } of await seamsOf({ file: manifest.geometry.file })) {
    const panels = [panelAt({ rects: render.panelUv!, uv: one.uv }), panelAt({ rects: render.panelUv!, uv: two.uv })].sort().join('-')

    if (panels !== 'back-front') continue

    total += 1
    same += inkAt({ buffer, uv: one.inside }) === inkAt({ buffer, uv: two.inside }) ? 1 : 0
  }

  return { same, total }
}

/** Pattern-cut and the tee's wrapped panels meet almost everywhere; scanned planar prints have rougher seams. */
const MATCHED = [
  ['tee-crew-short', 0.95],
  ['dress', 0.97],
  ['crop', 0.97],
  ['vest', 0.97],
  ['trousers', 0.97],
  ['trucker', 0.97],
  ['coat', 0.9],
  // @2, wrapped: its outer side seams meet. Each leg is lined up by its outer seam, so a check breaks along the inner leg.
  ['tailored', 0.86],
  ['mixed', 0.88],
  ['hoodie', 0.9],
  // @2, wrapped: its outer side seams meet. Each leg is lined up by its outer seam, so a check breaks along the inner leg, and the jacket, the top and the shorts lie over one another at three girths.
  ['suit', 0.79],
  ['gown', 0.9],
  ['slip', 0.9],
  ['overall', 0.9],
  // From a download, wrapped (the sides meet; its shoulder line runs along the rows, as the tee's does).
  ['bomber', 0.82],
] as const

describe('print space tables', () => {
  const glbFiles = [
    ...new Map(
      TEMPLATE_IDS.flatMap((id) =>
        Array.from({ length: 20 }, (_, index) => resolveTemplate({ id, version: index + 1 })).flatMap((resolved) =>
          resolved.ok && resolved.manifest.geometry.kind === 'glb' ? [[resolved.manifest.geometry.file, resolved.manifest.geometry.sha256] as const] : [],
        ),
      ),
    ),
  ]

  test.each(glbFiles)('%s is measured from the model it names', (file, sha256) => {
    // A re-baked model needs `node scripts/build-print-space.mjs` again.
    expect(PRINT_SPACES[file]).toBeDefined()
    expect((PRINT_SPACE_SHAS as Record<string, string>)[file]).toBe(sha256.slice(0, 16))
  })

  test('pattern mode drapes its own pieces, so it keeps per-panel drawing', () => {
    expect(printSpaceTable({ document: { modelSrc: '/models/tee-real-v7.glb' } })).not.toBeNull()
    expect(printSpaceTable({ document: { modelSrc: '/models/tee-real-v7.glb', pattern: {} as never } })).toBeNull()
    expect(printSpaceTable({ document: {} })).toBeNull()
  })

  test('the back runs mirrored and every panel is placed at one scale', () => {
    const table = PRINT_SPACES['/models/tee-real-v7.glb']!
    const rects = toRenderDocument({ document: createEmptyCanonicalDocument() }).document.panelUv!
    const spaces = (['front', 'back', 'left', 'right'] as PanelId[]).map((panel) => panelPrintSpace({ table, panel, rect: rects[panel], width: 2048, height: 2048 })!)

    expect(spaces.map((space) => space.mirror)).toEqual([false, true, false, false])
    expect(new Set(spaces.map((space) => space.metresPerPixel)).size).toBe(1)
    // A pixel is about half a millimetre of cloth at 2048.
    expect(spaces[0]!.metresPerPixel).toBeCloseTo(1.157 / 2048, 4)
  })
})

describe('prints match at the side seams', () => {
  test.each(MATCHED)('%s: a check fill on every side meets itself across the front-to-back seams', async (templateId, least) => {
    const { same, total } = await sideSeamAgreement({ templateId, variant: 'fill' })

    expect(total).toBeGreaterThan(20)
    expect(same / total).toBeGreaterThanOrEqual(least)
    // The zip jacket @2's mesh is dense (both faces print): it reads for longer than the default 5 s under a full run.
  }, 20_000)

  test.each(MATCHED)('%s: a base check meets itself across the front-to-back seams', async (templateId, least) => {
    const { same, total } = await sideSeamAgreement({ templateId, variant: 'base' })

    expect(total).toBeGreaterThan(20)
    // The tee's, the hoodie's and the shirt's shoulder seams run along the rows, where a stretch across can't follow them; their sides match.
    expect(same / total).toBeGreaterThanOrEqual({ 'tee-crew-short': 0.88, hoodie: 0.85, mixed: 0.84 }[templateId as string] ?? least)
  }, 20_000)

  test.each([6, 7])('tee @%i: turned stripes meet across the front-to-back seams', async (version) => {
    const { same, total } = await sideSeamAgreement({ templateId: 'tee-crew-short', variant: 'turned', version })

    expect(same / total).toBeGreaterThanOrEqual(0.88)
  })

  // Where each front's right side seam is, in canonical panel coordinates:
  // the dress's front rectangle is wider than the cloth.
  test.each([
    ['tee-crew-short', 0.97, 0.45],
    ['dress', 0.76, 0.7],
  ] as const)('%s: a graphic across the side seam carries on round onto the back', async (templateId, x, y) => {
    const manifest = currentTemplateFor({ templateId })
    const document = createEmptyCanonicalDocument({ templateId: templateId as never }) as CanonicalDocument
    // A solid graphic on the front, its right part hanging past the seam.
    document.panels.front!.layers = [
      { id: 'logo', kind: 'image', visible: true, opacity: 1, assetId: 'asset_wrap00000001', aspect: 1, x, y, scale: 0.12, rotation: 0 },
    ]
    const render = toRenderDocument({ document, assetSources: { asset_wrap00000001: '/wrap.png' } }).document
    const solid = createAtlasBuffer({ width: 8, height: 8 })
    solid.pixels.set(Array.from({ length: 64 }, () => [0, 0, 0, 255]).flat())
    const images = { '/wrap.png': solid }
    const buffer = rasterizeLayers({ document: render, images, width: SIZE, height: SIZE })
    const cut = rasterizeLayers({ document: render, images, width: SIZE, height: SIZE, roundSeams: false })
    let printed = 0
    let met = 0

    for (const { one, two } of await seamsOf({ file: manifest.geometry.file })) {
      const [front, back] = panelAt({ rects: render.panelUv!, uv: one.uv }) === 'front' ? [one, two] : [two, one]

      if (panelAt({ rects: render.panelUv!, uv: front.uv }) !== 'front' || panelAt({ rects: render.panelUv!, uv: back.uv }) !== 'back') continue
      // Where the graphic reaches the seam on the front, the back carries it on.
      if (!inkAt({ buffer, uv: front.inside })) continue

      printed += 1
      met += inkAt({ buffer, uv: back.inside }) ? 1 : 0
      // Without the wrap, the back is bare there: the cut the collaborator saw.
      expect(inkAt({ buffer: cut, uv: back.inside })).toBe(false)
    }

    expect(printed).toBeGreaterThan(2)
    expect(met / printed).toBeGreaterThanOrEqual(0.9)
  })

  test('a fill is the same size on the sleeves as on the front', () => {
    const render = checkDocument({ templateId: 'tee-crew-short', variant: 'fill' })
    const buffer = rasterizeLayers({ document: render, width: SIZE, height: SIZE })
    // The typical run of one square along the middle row of a panel, in pixels.
    const squareWidth = (panel: PanelId) => {
      const rect = render.panelUv![panel]
      const row = Math.floor((1 - (rect.v0 + rect.v1) / 2) * SIZE)
      const runs: number[] = []
      let run = 0
      let last: boolean | null = null

      for (let column = Math.ceil(rect.u0 * SIZE) + 2; column < Math.floor(rect.u1 * SIZE) - 2; column += 1) {
        const ink = inkAt({ buffer, uv: [(column + 0.5) / SIZE, 1 - (row + 0.5) / SIZE] })
        if (ink === last) {
          run += 1
        } else {
          if (last !== null) runs.push(run)
          run = 1
          last = ink
        }
      }

      // Whole squares only: not the cut one at the start.
      const whole = runs.slice(1).sort((a, b) => a - b)
      return whole[Math.floor(whole.length / 2)]!
    }

    // 0.2 of the front's width per repeat, two squares to a repeat, on every
    // side; the front and back stretch by a few percent to meet at the seams.
    const nominal = (0.2 * (render.panelUv!.front.u1 - render.panelUv!.front.u0) * SIZE) / 2
    for (const panel of ['front', 'back', 'left', 'right'] as PanelId[]) {
      expect(Math.abs(squareWidth(panel) / nominal - 1), panel).toBeLessThanOrEqual(0.08)
    }
  })
})
