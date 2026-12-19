import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { Matrix4, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, type CanonicalDocument } from './canonical-document'
import type { DesignLayer, GraphicLayer, PanelId, TextLayer } from './design-document'
import { layerBox } from './layer-hit'
import {
  acrossFace,
  faceMiddle,
  fitDocumentToPrintFaces,
  fitPanelToPrintFace,
  fitToPrintFace,
  freeSlotShift,
  layerExtent,
  layerReach,
  PRINT_FACES,
  PRINT_SPOTS,
  printFace,
  printSpot,
  SLOT_GAP,
  type PrintFace,
} from './print-face'
import { renderPanelSurface, toRenderDocument } from './render-projection'
import { STARTER_DESIGNS } from './starter-designs'
import { resolveTemplate, type TemplateManifest } from './template-manifest'

/** Node's file reader; tests run in Vitest, not the browser bundle. */
async function readBytes({ path }: { path: string }) {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in
    'node:fs'
  )) as { readFileSync: (filePath: string) => Uint8Array<ArrayBuffer> }
  return readFileSync(path)
}

type PrintTriangles = { positions: number[]; uv: number[] }

/** Every printing triangle of a model: corners in garment space and their print UVs. */
async function printTriangles({ file }: { file: string }): Promise<PrintTriangles> {
  // @ts-expect-error untyped CommonJS module
  const draco3d = (await import('draco3dgltf')) as { default: { createDecoderModule: () => Promise<unknown> } }
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.default.createDecoderModule() })
  const document = await io.readBinary(await readBytes({ path: `public${file}` }))
  const out: PrintTriangles = { positions: [], uv: [] }
  const point = new Vector3()

  for (const node of document.getRoot().listNodes()) {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix())

    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const uv = primitive.getAttribute('TEXCOORD_1')
      const position = primitive.getAttribute('POSITION')!
      const indices = primitive.getIndices()?.getArray()

      if (!uv || !indices) {
        continue
      }

      for (const corner of indices) {
        const [x, y, z] = position.getElement(corner, [0, 0, 0])
        point.set(x!, y!, z!).applyMatrix4(matrix)
        out.positions.push(point.x, point.y, point.z)
        out.uv.push(...uv.getElement(corner, [0, 0]))
      }
    }
  }

  return out
}

const BINS = 40
/** The cloth turned further than this from the panel's view is round the side. */
const MOST_TURN = Math.cos(Math.PI / 3)

/**
 * A panel's face, measured: across the chest (a fifth to four-fifths up the
 * panel), in strips of its width, which way the cloth faces (area-weighted,
 * so wrinkles cancel) and where it sits across the body. The face runs out
 * from the body's centre line while the cloth turns less than 60° from the
 * view, and is as wide on both sides as on the narrower.
 */
function measureFace({ triangles, rect, view }: { triangles: PrintTriangles; rect: { u0: number; u1: number; v0: number; v1: number }; view: 1 | -1 }): PrintFace {
  const strips = Array.from({ length: BINS }, () => ({ nx: 0, nz: 0, area: 0, x: 0 }))
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const normal = new Vector3()
  // The body's axis: the middle of the printing cloth's depth.
  let [zMin, zMax] = [Infinity, -Infinity]

  for (let at = 2; at < triangles.positions.length; at += 3) {
    zMin = Math.min(zMin, triangles.positions[at]!)
    zMax = Math.max(zMax, triangles.positions[at]!)
  }

  const AXIS_Z = (zMin + zMax) / 2

  for (let at = 0; at < triangles.uv.length; at += 6) {
    const u = (triangles.uv[at]! + triangles.uv[at + 2]! + triangles.uv[at + 4]!) / 3
    const v = (triangles.uv[at + 1]! + triangles.uv[at + 3]! + triangles.uv[at + 5]!) / 3
    const across = (u - rect.u0) / (rect.u1 - rect.u0)
    const up = (v - rect.v0) / (rect.v1 - rect.v0)

    if (across < 0 || across > 1 || up < 0.3 || up > 0.8) {
      continue
    }

    a.fromArray(triangles.positions, (at / 2) * 3)
    b.fromArray(triangles.positions, (at / 2) * 3 + 3)
    c.fromArray(triangles.positions, (at / 2) * 3 + 6)
    normal.crossVectors(b.clone().sub(a), c.clone().sub(a))

    // The inner face of cloth printed on both faces (the zip jacket @2's thick shell) faces in, toward the body's axis.
    if (normal.x * (a.x + b.x + c.x) + normal.z * (a.z + b.z + c.z - 3 * AXIS_Z) < 0) {
      continue
    }

    const area = normal.length() / 2
    const strip = strips[Math.min(BINS - 1, Math.floor(across * BINS))]!
    strip.nx += normal.x
    strip.nz += normal.z * view
    strip.area += area
    strip.x += ((a.x + b.x + c.x) / 3) * area
  }

  const facing = strips.map((strip) => (strip.area > 0 ? strip.nz / Math.hypot(strip.nx, strip.nz) : -1))
  const across = strips.map((strip) => (strip.area > 0 ? strip.x / strip.area : NaN))
  // The body's centre line (x = 0 on every model), between the strips either side of it.
  let centre = NaN

  for (let index = 0; index + 1 < BINS; index += 1) {
    const [left, right] = [across[index]!, across[index + 1]!]

    if (Math.sign(left) !== Math.sign(right) && !Number.isNaN(left) && !Number.isNaN(right)) {
      centre = (index + 0.5 + left / (left - right)) / BINS
      break
    }
  }

  const middle = Math.floor(centre * BINS)
  let start = middle
  let end = middle

  while (start > 0 && facing[start - 1]! >= MOST_TURN) start -= 1
  while (end < BINS - 1 && facing[end + 1]! >= MOST_TURN) end += 1

  const reach = Math.min(centre - start / BINS, (end + 1) / BINS - centre)
  return { x0: centre - reach, x1: centre + reach }
}

const FRONT_FACE = PRINT_FACES['tee-crew-short@7']!.front!

describe('print faces: what a picture shows of a wrapped panel', () => {
  for (const [key, faces] of Object.entries(PRINT_FACES)) {
    test(`${key}: each face is measured from the model`, async () => {
      const [id, version] = key.split('@') as [string, string]
      const resolved = resolveTemplate({ id, version: Number(version) })
      expect(resolved.ok).toBe(true)
      const { manifest } = resolved as { ok: true; manifest: TemplateManifest }
      const triangles = await printTriangles({ file: manifest.geometry.file })

      for (const [panel, face] of Object.entries(faces) as [PanelId, PrintFace][]) {
        const region = Object.values(manifest.regions).find((entry) => entry.renderPanel === panel)!
        const measured = measureFace({ triangles, rect: region.uv, view: panel === 'back' ? -1 : 1 })

        // To a strip's width: the numbers are rounded from these.
        expect(Math.abs(face.x0 - measured.x0), `${panel} x0`).toBeLessThan(1 / BINS)
        expect(Math.abs(face.x1 - measured.x1), `${panel} x1`).toBeLessThan(1 / BINS)
        // A tee's chest is most of its front; an overall's is its bib, a fifth of a panel wrapped seam to seam.
        expect(face.x1 - face.x0, panel).toBeGreaterThan(id === 'overall' ? 0.15 : 0.4)
      }
    })
  }

  test('the real tee wraps: its front face is well inside the panel, round the body’s middle, not the panel’s', () => {
    const face = printFace({ template: { id: 'tee-crew-short', version: 7 }, panel: 'front' })!
    expect(face.x1 - face.x0).toBeLessThan(0.6)
    expect((face.x0 + face.x1) / 2).toBeGreaterThan(0.55)
  })

  test('a starter’s shares across the front are taken across the face; a word placed for you starts at its middle', () => {
    expect(acrossFace({ x: 0.5, face: FRONT_FACE })).toBeCloseTo((FRONT_FACE.x0 + FRONT_FACE.x1) / 2, 9)
    expect(acrossFace({ x: 0, face: FRONT_FACE })).toBe(FRONT_FACE.x0)
    expect(acrossFace({ x: 0.66 })).toBe(0.66)
    expect(faceMiddle({ face: FRONT_FACE })).toBe(0.6)
  })

  test('sleeves and the procedural tee have no face', () => {
    expect(printFace({ template: { id: 'tee-crew-short', version: 7 }, panel: 'left' })).toBeUndefined()
    expect(printFace({ template: { id: 'tee-crew-short', version: 3 }, panel: 'front' })).toBeUndefined()
    expect(printFace({ panel: 'front' })).toBeUndefined()
  })
})

const V7 = { id: 'tee-crew-short', version: 7 } as const
const FRONT = printFace({ template: V7, panel: 'front' })!

function word(overrides: Partial<TextLayer> = {}): TextLayer {
  return {
    id: 'word',
    kind: 'text',
    panel: 'front',
    content: 'BOLD',
    face: 'condensed',
    color: '#111111',
    x: 0.5,
    y: 0.55,
    scale: 0.2,
    rotation: 0,
    opacity: 1,
    visible: true,
    surface: renderPanelSurface({ panel: 'front', template: V7 })!,
    ...overrides,
  }
}

/** One layer fitted to the front's face. */
const fit = (layer: TextLayer) => fitToPrintFace({ layers: [layer], face: FRONT })[0]!

const edges = ({ layer }: { layer: TextLayer }) => {
  const half = layerReach({ layer }) / 2
  return { left: layer.x - half, right: layer.x + half }
}

describe('fitToPrintFace', () => {
  test('the Statement starter’s word ran past both sides of the front’s face', () => {
    const { left, right } = edges({ layer: word() })
    expect(left).toBeLessThan(FRONT.x0)
    expect(right).toBeGreaterThan(FRONT.x0)
    expect(right - left).toBeGreaterThan(FRONT.x1 - FRONT.x0)
  })

  test('a word wider than the face is made smaller and centred on the body', () => {
    const fitted = fit(word())
    const { left, right } = edges({ layer: fitted })

    expect(fitted.scale).toBeLessThan(0.2)
    expect(left).toBeGreaterThanOrEqual(FRONT.x0 - 1e-6)
    expect(right).toBeLessThanOrEqual(FRONT.x1 + 1e-6)
    expect(right - left).toBeCloseTo(FRONT.x1 - FRONT.x0, 3)
    // Nothing else about it changes.
    expect({ ...fitted, x: 0, scale: 0 }).toEqual({ ...word(), x: 0, scale: 0 })
  })

  test('a word that fits but overhangs an edge only moves in', () => {
    const layer = word({ scale: 0.1, x: 0.4 })
    const fitted = fit(layer)

    expect(fitted.scale).toBe(0.1)
    expect(fitted.x).toBeGreaterThan(0.4)
    expect(edges({ layer: fitted }).left).toBeCloseTo(FRONT.x0, 6)
  })

  test('a stretched word keeps its proportions', () => {
    const fitted = fit(word({ scaleY: 0.3 }))
    expect(fitted.scaleY! / fitted.scale).toBeCloseTo(1.5, 6)
  })

  test('a turned word is measured as it is turned: upright down the chest it fits', () => {
    const layer = word({ rotation: Math.PI / 2, scale: 0.1 })
    expect(layerBox({ layer }).width).toBeGreaterThan(FRONT.x1 - FRONT.x0 - 0.1)
    expect(fit(layer)).toBe(layer)
  })

  test('a word inside the face, one placed out on a side, and one on an older template are left alone', () => {
    const small = word({ scale: 0.06, x: 0.6 })
    const side = word({ scale: 0.06, x: 0.95 })
    const atlasOnly = word({ surface: undefined })

    expect(fit(small)).toBe(small)
    expect(fit(side)).toBe(side)
    expect(fit(atlasOnly)).toBe(atlasOnly)
    expect(fitToPrintFace({ layers: [small] })[0]).toBe(small)
  })
})

describe('fitPanelToPrintFace', () => {
  test('a group is fitted as one piece: its words keep their places relative to each other', () => {
    const top = word({ id: 'top', group: 'g', x: 0.45, y: 0.7, scale: 0.18 })
    const under = word({ id: 'under', group: 'g', content: 'EST', x: 0.45, y: 0.55, scale: 0.08 })
    const alone = word({ id: 'alone', content: 'x', x: 0.6, y: 0.2, scale: 0.05 })
    const paint: DesignLayer = { id: 'paint', kind: 'paint', visible: true, strokes: [] }
    const fitted = fitPanelToPrintFace({ layers: [paint, top, under, alone], face: FRONT }) as TextLayer[]

    expect(fitted.map((layer) => layer.id)).toEqual(['paint', 'top', 'under', 'alone'])
    expect(fitted[0]).toBe(paint)
    expect(fitted[3]).toBe(alone)
    const [fitTop, fitUnder] = [fitted[1]!, fitted[2]!]
    expect(fitTop.scale).toBeLessThan(0.18)
    // Shrunk together: the same factor for sizes and the gap between them, and still one above the other.
    expect(fitUnder.scale / fitTop.scale).toBeCloseTo(0.08 / 0.18, 6)
    expect((fitTop.y - fitUnder.y) / 0.15).toBeCloseTo(fitTop.scale / 0.18, 6)
    expect(fitTop.x).toBeCloseTo(fitUnder.x, 6)
    expect(edges({ layer: fitTop }).left).toBeGreaterThanOrEqual(FRONT.x0 - 1e-6)
  })
})

describe('fitDocumentToPrintFaces: saved designs open and show on the front', () => {
  function statementOn({ template, panel = 'front', x }: { template: CanonicalDocument['template']; panel?: 'front' | 'back'; x?: number }) {
    const document = createEmptyCanonicalDocument()
    document.template = template
    const item = STARTER_DESIGNS.find((starter) => starter.id === 'statement')!.items[0]!
    document.panels[panel]!.layers.push({
      id: 'word-bold',
      kind: 'text',
      content: 'BOLD',
      face: 'condensed',
      color: '#111111',
      x: x ?? item.x,
      y: item.y,
      scale: item.scale,
      rotation: 0,
      opacity: 1,
      visible: true,
    } as never)
    return document
  }

  const drawnWord = ({ document }: { document: CanonicalDocument }) =>
    toRenderDocument({ document }).document.layers.find((layer) => layer.id === 'word-bold') as TextLayer

  test('a wide front word made before faces existed is fitted inside the face', () => {
    const saved = statementOn({ template: { ...V7 } })
    const opened = fitDocumentToPrintFaces({ document: saved })
    const { left, right } = edges({ layer: drawnWord({ document: opened }) })

    expect((opened.panels.front!.layers[0] as { scale: number }).scale).toBeLessThan(0.2)
    expect(left).toBeGreaterThanOrEqual(FRONT.x0 - 1e-6)
    expect(right).toBeLessThanOrEqual(FRONT.x1 + 1e-6)
    // The saved design itself is untouched, and fitting again changes nothing.
    expect((saved.panels.front!.layers[0] as { scale: number }).scale).toBe(0.2)
    expect(fitDocumentToPrintFaces({ document: opened })).toBe(opened)
  })

  test('on the back, which renders mirrored, the word is fitted as drawn and stored the canonical way round', () => {
    const back = printFace({ template: V7, panel: 'back' })!
    // Canonical x 0.4 is render x 0.6: past the back face's edge once drawn.
    const opened = fitDocumentToPrintFaces({ document: statementOn({ template: { ...V7 }, panel: 'back', x: 0.4 }) })
    const drawn = drawnWord({ document: opened })
    const half = layerReach({ layer: drawn }) / 2

    expect(drawn.scale).toBeLessThan(0.2)
    expect(drawn.x - half).toBeGreaterThanOrEqual(back.x0 - 1e-6)
    expect(drawn.x + half).toBeLessThanOrEqual(back.x1 + 1e-6)
    expect((opened.panels.back!.layers[0] as { x: number }).x).toBeCloseTo(1 - drawn.x, 9)
  })

  test('a design that already fits, and one on the procedural tee, come back as they are', () => {
    const fits = createEmptyCanonicalDocument()
    expect(fitDocumentToPrintFaces({ document: fits })).toBe(fits)
    const procedural = statementOn({ template: { id: 'tee-crew-short', version: 3 } })
    expect(fitDocumentToPrintFaces({ document: procedural })).toBe(procedural)
  })
})

/** The figure's chest, where a front print placed for you is centred (`PRINT_SPOTS`). */
const CHEST_HEIGHT = 1.38

/**
 * A panel's spot, measured: on the body's centre line (|x| under 3 cm), the
 * collar's and hem's heights; the chest at 1.38 m or 15 cm under the collar,
 * whichever is lower (or the first cloth below it, under an open back);
 * then each height read as panel y from the cloth there.
 * Sleeves and hood sides: the middle of the cloth's reach up the panel.
 */
function measureSpot({ triangles, rect, body }: { triangles: PrintTriangles; rect: { u0: number; u1: number; v0: number; v1: number }; body: boolean }) {
  const corners: { y: number; x: number; height: number }[] = []

  for (let at = 0; at < triangles.uv.length; at += 2) {
    const across = (triangles.uv[at]! - rect.u0) / (rect.u1 - rect.u0)
    const up = (triangles.uv[at + 1]! - rect.v0) / (rect.v1 - rect.v0)

    if (across >= 0 && across <= 1 && up >= 0 && up <= 1) {
      corners.push({ y: up, x: triangles.positions[(at / 2) * 3]!, height: triangles.positions[(at / 2) * 3 + 1]! })
    }
  }

  if (!body) {
    const ups = corners.map((corner) => corner.y)
    const [low, high] = [Math.min(...ups), Math.max(...ups)]
    return { y: (low + high) / 2, top: high - 0.03, bottom: low + 0.03 }
  }

  const centre = corners.filter((corner) => Math.abs(corner.x) < 0.03)
  const collar = Math.max(...centre.map((corner) => corner.height))
  const hem = Math.min(...centre.map((corner) => corner.height))
  const shareAt = (height: number) => {
    const near = corners.filter((corner) => Math.abs(corner.x) < 0.04 && Math.abs(corner.height - height) < 0.02)
    return near.reduce((sum, corner) => sum + corner.y, 0) / near.length
  }

  // An open back (the gown's keyhole) has no cloth on the centre line at
  // chest height: the spot is the first cloth below the opening.
  let chest = Math.min(CHEST_HEIGHT, collar - 0.15)
  while (chest > hem && Number.isNaN(shareAt(chest))) chest -= 0.01
  return { y: shareAt(chest), top: shareAt(collar - 0.04), bottom: shareAt(hem + 0.04) }
}

describe('print spots: where a print placed for you sits up its side', () => {
  for (const [key, spots] of Object.entries(PRINT_SPOTS)) {
    test(`${key}: each spot is measured from the model`, async () => {
      const [id, version] = key.split('@') as [string, string]
      const resolved = resolveTemplate({ id, version: Number(version) })
      expect(resolved.ok).toBe(true)
      const { manifest } = resolved as { ok: true; manifest: TemplateManifest }
      const triangles = await printTriangles({ file: manifest.geometry.file })

      expect(Object.keys(spots).sort()).toEqual(Object.values(manifest.regions).map((region) => region.renderPanel).sort())

      for (const [panel, spot] of Object.entries(spots) as [PanelId, { y: number; top: number; bottom: number }][]) {
        const region = Object.values(manifest.regions).find((entry) => entry.renderPanel === panel)!
        const measured = measureSpot({ triangles, rect: region.uv, body: panel === 'front' || panel === 'back' })

        // To the hundredth the numbers are rounded to, and a little.
        expect(Math.abs(spot.y - measured.y), `${panel} y`).toBeLessThan(0.015)
        expect(Math.abs(spot.top - measured.top), `${panel} top`).toBeLessThan(0.015)
        expect(Math.abs(spot.bottom - measured.bottom), `${panel} bottom`).toBeLessThan(0.015)
        expect(spot.bottom).toBeLessThan(spot.y)
        expect(spot.y).toBeLessThan(spot.top)
      }
    }, 30_000)
  }

  test('the real tee’s front print sits on the chest, a quarter of the way down from the collar, not on the belly', () => {
    const spot = printSpot({ template: V7, panel: 'front' })!
    // The procedural tee measured its chest at 0.691 (`template-manifest.ts`); the old default was 0.38.
    expect(spot.y).toBeCloseTo(0.69, 2)
    expect((spot.top - spot.y) / (spot.top - spot.bottom)).toBeGreaterThan(0.2)
    expect((spot.top - spot.y) / (spot.top - spot.bottom)).toBeLessThan(0.3)
    expect(printSpot({ template: V7, panel: 'left' })!.y).toBe(0.5)
  })

  test('trousers, the procedural tee and an unpinned design have no spot', () => {
    expect(printSpot({ template: { id: 'trousers', version: 1 }, panel: 'front' })).toBeUndefined()
    expect(printSpot({ template: { id: 'tee-crew-short', version: 3 }, panel: 'front' })).toBeUndefined()
    expect(printSpot({ panel: 'front' })).toBeUndefined()
  })
})

describe('freeSlotShift: the next free slot on a side', () => {
  const spot = printSpot({ template: V7, panel: 'front' })!

  function mark(overrides: Partial<GraphicLayer> = {}): GraphicLayer {
    return {
      id: 'mark',
      kind: 'graphic',
      panel: 'front',
      src: '/graphics/crown.svg',
      x: 0.6,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
      surface: renderPanelSurface({ panel: 'front', template: V7 })!,
      ...overrides,
    }
  }

  const landed = ({ layer, others }: { layer: GraphicLayer | TextLayer; others: (GraphicLayer | TextLayer)[] }) => {
    const shift = freeSlotShift({ piece: [layer], others, spot })
    return layerExtent({ layer: { ...layer, y: layer.y + shift } })
  }

  test('on a bare side it goes to the spot', () => {
    expect(landed({ layer: mark(), others: [] })).toMatchObject({ bottom: expect.any(Number) })
    expect(mark().y + freeSlotShift({ piece: [mark()], others: [], spot })).toBeCloseTo(spot.y, 9)
  })

  test('a word added after a crown goes under it, clear of it ("QUEEN" landed on the crown)', () => {
    const crown = mark({ y: spot.y })
    const queen = word({ content: 'QUEEN', scale: 0.08, x: 0.6, y: spot.y })
    const box = landed({ layer: queen, others: [crown] })
    const crownBox = layerExtent({ layer: crown })

    expect(box.top).toBeLessThanOrEqual(crownBox.bottom - SLOT_GAP + 1e-9)
    expect(box.bottom).toBeGreaterThanOrEqual(spot.bottom)
  })

  test('with no room under, it goes over; out of the column, nothing is in the way', () => {
    const crown = mark({ y: spot.y - 0.05, scale: 0.06 })
    const crownBox = layerExtent({ layer: crown })
    // A tall mark fills the side from the crown down to the hem.
    const filler = mark({ id: 'filler', scale: 0.3 })
    const fillerHalf = (layerExtent({ layer: filler }).top - layerExtent({ layer: filler }).bottom) / 2
    const low = { ...filler, y: crownBox.bottom - SLOT_GAP / 2 - fillerHalf }
    expect(low.y - fillerHalf).toBeLessThan(spot.bottom + 0.1)
    const queen = word({ content: 'QUEEN', scale: 0.04, x: 0.6, y: spot.y })
    const box = landed({ layer: queen, others: [crown, low] })

    expect(box.bottom).toBeGreaterThanOrEqual(crownBox.top + SLOT_GAP - 1e-9)
    expect(box.top).toBeLessThanOrEqual(spot.top + 1e-9)

    const aside = mark({ x: 0.1, y: spot.y, scale: 0.05 })
    expect(freeSlotShift({ piece: [queen], others: [aside], spot }) + queen.y).toBeCloseTo(spot.y, 9)
  })

  test('a piece never starts across the collar', () => {
    const big = mark({ scale: 0.3, y: spot.y })
    const box = layerExtent({ layer: big })
    expect(box.top - box.bottom).toBeLessThan(spot.top - spot.bottom)
    expect(box.top).toBeGreaterThan(spot.top)
    expect(landed({ layer: big, others: [] }).top).toBeCloseTo(spot.top, 9)
  })
})
