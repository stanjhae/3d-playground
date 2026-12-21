import { Resvg, initWasm } from '@resvg/resvg-wasm'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { type CanonicalDocument, type CanonicalFillLayer, createEmptyCanonicalDocument, validateCanonicalDocument } from './canonical-document'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { imageName } from './export/tech-pack-spec'
import { unknownLibraryReferences } from './flp-api/contract'
import { layerVoice } from './layer-hit'
import { LIBRARY_ASSET_SOURCES, isLibraryAssetId } from './library-assets'
import { type AtlasBuffer, rasterizeLayers } from './paint-atlas'
import { fillRepeatCm } from './print-resolution'
import { READY_PRINTS, READY_PRINT_GROUPS, readyPrint, readyPrintsOn, storedPrintTile } from './ready-prints'
import { toRenderDocument } from './render-projection'

const files = import.meta.glob('/public/graphics/print-*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const fileOf = (id: string) => files[`/public/graphics/${id}.svg`]!

beforeAll(async () => {
  // Tests run in Node, which the app's types leave out.
  // @ts-expect-error Node built-in
  const { readFileSync } = (await import('node:fs')) as { readFileSync: (path: string) => Uint8Array<ArrayBuffer> }
  // @ts-expect-error Node built-in
  const { createRequire } = (await import('node:module')) as { createRequire: (from: string) => { resolve: (id: string) => string } }
  await initWasm(readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')))
})

/** A tile drawn small, as pixels. */
function draw({ svg, size = 256 }: { svg: string; size?: number }) {
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render()
  return { width: image.width, height: image.height, pixels: image.pixels }
}

type Drawn = ReturnType<typeof draw>

/** How many pixels change colour between two lines of a tile, columns or rows. */
function changes({ image, from, to, axis }: { image: Drawn; from: number; to: number; axis: 'column' | 'row' }) {
  const length = axis === 'column' ? image.height : image.width
  let count = 0

  for (let along = 0; along < length; along += 1) {
    const at = (line: number) => (axis === 'column' ? along * image.width + line : line * image.width + along) * 4
    const [a, b] = [at(from), at(to)]
    count += Math.abs(image.pixels[a]! - image.pixels[b]!) + Math.abs(image.pixels[a + 1]! - image.pixels[b + 1]!) + Math.abs(image.pixels[a + 2]! - image.pixels[b + 2]!) > 90 ? 1 : 0
  }

  return count
}

/**
 * Whether the tile meets itself: no more changes across its edge than across
 * some line inside it, give or take a few soft pixels (a print of squares has
 * a line of its own along every edge, as busy as the ones inside).
 */
function meetsItself({ image }: { image: Drawn }) {
  return (['column', 'row'] as const).every((axis) => {
    const lines = axis === 'column' ? image.width : image.height
    const inside = Array.from({ length: lines - 1 }, (_, line) => changes({ image, from: line, to: line + 1, axis })).sort((a, b) => a - b)
    return changes({ image, from: lines - 1, to: 0, axis }) <= inside.at(-1)! * 1.03 + 2
  })
}

describe('the ready-made prints', () => {
  test('at least fifteen, in four rows of three or more, each with a name, tags and a size', () => {
    expect(READY_PRINTS.length).toBeGreaterThanOrEqual(15)
    expect(new Set(READY_PRINTS.map((print) => print.id)).size).toBe(READY_PRINTS.length)
    expect(new Set(READY_PRINTS.map((print) => print.label)).size).toBe(READY_PRINTS.length)

    for (const group of READY_PRINT_GROUPS) {
      expect(READY_PRINTS.filter((print) => print.group === group.id).length, group.id).toBeGreaterThanOrEqual(3)
    }

    for (const print of READY_PRINTS) {
      expect(print.label, print.id).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/)
      expect(print.tags.length, print.id).toBeGreaterThan(2)
      expect(print.tile, print.id).toBeGreaterThanOrEqual(0.05)
      expect(print.tile, print.id).toBeLessThanOrEqual(1)
    }
  })

  test('each has its picture, which is also its thumbnail: a square SVG, no script, no link, under 48 KB', () => {
    expect(Object.keys(files).sort()).toEqual(READY_PRINTS.map((print) => `/public${print.src}`).sort())

    for (const print of READY_PRINTS) {
      const svg = fileOf(print.id)
      expect(svg, print.id).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="512" height="512" viewBox="0 0 512 512"/)
      expect(svg, print.id).not.toMatch(/<script|<image|href|NaN|undefined/)
      expect(svg.length, print.id).toBeLessThan(48 * 1024)
    }
  })

  test.each(READY_PRINTS.map((print) => [print.id]))('%s meets itself at every edge and covers the cloth', (id) => {
    const image = draw({ svg: fileOf(id) })
    expect(meetsItself({ image })).toBe(true)
    let clear = 0

    for (let at = 3; at < image.pixels.length; at += 4) {
      clear += image.pixels[at]! < 250 ? 1 : 0
    }

    expect(clear).toBe(0)
  })

  test('the seam check sees a seam: a tile cut short fails it', () => {
    const cut = (id: string) => meetsItself({ image: draw({ svg: fileOf(id).replace('viewBox="0 0 512 512"', 'viewBox="0 0 470 470"') }) })
    expect(cut('print-street-camo')).toBe(false)
    expect(cut('print-big-blooms')).toBe(false)
    expect(cut('print-meadow-flowers')).toBe(false)
  })

  test('each is a library asset the server takes and the tech pack names', () => {
    for (const print of READY_PRINTS) {
      expect(LIBRARY_ASSET_SOURCES[print.assetId]).toBe(print.src)
      expect(isLibraryAssetId({ assetId: print.assetId })).toBe(true)
      expect(imageName({ assetId: print.assetId })).toContain(print.label)
    }

    const document = createEmptyCanonicalDocument()
    document.panels.front!.layers = [{ id: 'a', kind: 'fill', visible: true, opacity: 1, source: { assetId: READY_PRINTS[0]!.assetId, aspect: 1 }, tile: 0.3, rotation: 0 }]
    expect(validateCanonicalDocument({ value: document }).ok).toBe(true)
    expect(unknownLibraryReferences({ document })).toEqual([])
  })
})

const store = () => useEditorStore.getState()
const cloud = { designId: 'd', headSeq: 1, title: 'Test', visibility: 'private' } as never

function open(document: CanonicalDocument = createEmptyCanonicalDocument()) {
  store().reset()
  store().loadCanonical({ document, cloud })
}

const printsOf = (document = getCanonicalDocument()) =>
  Object.entries(document.panels).flatMap(([panel, value]) =>
    value!.layers.flatMap((layer) => (layer.kind === 'fill' && 'assetId' in layer.source ? [{ panel, layer: layer as CanonicalFillLayer, assetId: layer.source.assetId }] : [])),
  )

describe('putting a print on', () => {
  beforeEach(() => open())

  test('one side, under what is there already, as one undo step', () => {
    store().addText({ content: 'HELLO' })
    const before = store().undoCount
    const ids = store().applyReadyPrint({ printId: 'print-paisley', side: 'front' })
    expect(ids).toHaveLength(1)
    expect(store().undoCount).toBe(before + 1)
    expect(getCanonicalDocument().panels.front!.layers.map((layer) => layer.kind)).toEqual(['fill', 'text'])
    expect(printsOf().map((entry) => entry.panel)).toEqual(['front'])
    expect(layerVoice({ layer: store().document.layers.find((layer) => layer.id === ids[0])! })).toBe('Paisley print')
    store().undoLast()
    expect(printsOf()).toEqual([])
    expect(getCanonicalDocument().panels.front!.layers.map((layer) => layer.kind)).toEqual(['text'])
  })

  test('every side; another print swaps it, keeping its size and its place; None takes off only prints', () => {
    store().setBasePattern({ patternId: 'gingham', ink: '#6b1d2a' })
    store().addSectionFill({ source: { kind: 'pattern', pattern: 'stripes', colors: ['#ffffff', '#000000'] }, sides: 'this' })
    store().applyReadyPrint({ printId: 'print-terrazzo', side: 'all' })
    const sides = Object.keys(getCanonicalDocument().panels).length
    expect(printsOf()).toHaveLength(sides)

    store().sizeReadyPrints({ side: 'all', tile: 0.5 })
    const before = store().undoCount
    store().applyReadyPrint({ printId: 'print-lightning', side: 'all' })
    expect(store().undoCount).toBe(before + 1)
    expect(new Set(printsOf().map((entry) => entry.assetId))).toEqual(new Set(['asset_lib_print-lightning']))
    expect(printsOf()).toHaveLength(sides)
    expect(printsOf().every((entry) => entry.layer.tile === 0.5)).toBe(true)

    // The pattern in your colours is untouched by all of it.
    expect(store().basePatternId).toBe('gingham')
    expect(store().clearReadyPrints({ side: 'front' })).toBe(1)
    expect(printsOf()).toHaveLength(sides - 1)
    expect(store().clearReadyPrints({ side: 'all' })).toBe(sides - 1)
    expect(getCanonicalDocument().base).toMatchObject({ kind: 'motif', motif: 'gingham', colors: [expect.any(String), '#6b1d2a'] })
    // A fill the designer made themselves in Graphics is not a ready-made print.
    expect(getCanonicalDocument().panels.front!.layers.map((layer) => layer.kind)).toEqual(['fill'])
  })

  test('a pattern picked, changed or taken off leaves the prints alone', () => {
    store().applyReadyPrint({ printId: 'print-paisley', side: 'front' })
    const before = JSON.stringify(getCanonicalDocument().panels)

    for (const patternId of ['tartan', 'zebra', 'stripe', 'check', 'solid'] as const) {
      store().setBasePattern({ patternId })
      expect(JSON.stringify(getCanonicalDocument().panels)).toBe(before)
    }
  })

  test('the same print again changes nothing, and a locked one stays', () => {
    store().applyReadyPrint({ printId: 'print-paisley', side: 'front' })
    const before = store().undoCount
    expect(store().applyReadyPrint({ printId: 'print-paisley', side: 'front' })).toEqual([])
    expect(store().undoCount).toBe(before)

    const { layer } = printsOf()[0]!
    store().updateLayer({ layerId: layer.id, patch: { locked: true } })
    expect(store().clearReadyPrints({ side: 'all' })).toBe(0)
    expect(printsOf()).toHaveLength(1)
  })

  test('an unknown print does nothing', () => {
    expect(store().applyReadyPrint({ printId: 'print-nothing', side: 'all' })).toEqual([])
    expect(readyPrint({ id: 'print-nothing' })).toBeNull()
  })
})

/**
 * The period of the bands down a panel's middle, in atlas pixels: the middle
 * gap between one band's start and the next. Not the mean: a panel cut in
 * pieces (a yoke, a placket) starts its bands again at each cut, which is one
 * odd gap and not another scale.
 */
function bandPeriod({ buffer, rect }: { buffer: AtlasBuffer; rect: { u0: number; v0: number; u1: number; v1: number } }) {
  const column = Math.round(((rect.u0 + rect.u1) / 2) * buffer.width)
  const starts: number[] = []
  let was = false

  for (let row = Math.ceil((1 - rect.v1) * buffer.height); row < Math.floor((1 - rect.v0) * buffer.height); row += 1) {
    const at = (row * buffer.width + column) * 4
    const on = buffer.pixels[at + 3]! > 128 && buffer.pixels[at]! < 100
    if (on && !was) starts.push(row)
    was = on
  }

  const gaps = starts.slice(1).map((start, at) => start - starts[at]!)
  return gaps.length > 1 ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)]! : null
}

// Client: the stripes on the sleeves did not match the body.
describe('one scale on the body and the sleeves', () => {
  const bands: AtlasBuffer = { width: 1, height: 64, pixels: new Uint8ClampedArray(64 * 4).map((_, at) => (at % 4 === 3 ? 255 : at < 128 ? 0 : 255)) }

  test.each([['tee-crew-short'], ['hoodie'], ['bomber'], ['coat']] as const)('%s: a pattern and a print repeat at one length on every side', (templateId) => {
    const size = 1024
    const pattern = createEmptyCanonicalDocument({ templateId: templateId as never })
    pattern.base = { kind: 'motif', motif: 'thin-stripe', colors: ['#ffffff', '#000000'], period: 0.08 }
    const print = createEmptyCanonicalDocument({ templateId: templateId as never })
    const render = toRenderDocument({ document: print }).document
    const assetId = READY_PRINTS[0]!.assetId

    for (const panel of Object.keys(print.panels) as (keyof typeof print.panels)[]) {
      const tile = storedPrintTile({ document: render, panel: panel as never, tile: 0.1 })
      print.panels[panel]!.layers = [{ id: `p-${panel}`, kind: 'fill', visible: true, opacity: 1, source: { assetId, aspect: 1 }, tile, rotation: 0 }]
    }

    for (const document of [pattern, print]) {
      const projected = toRenderDocument({ document, assetSources: LIBRARY_ASSET_SOURCES }).document
      const buffer = rasterizeLayers({ document: projected, width: size, height: size, images: { [READY_PRINTS[0]!.src]: bands } })
      const periods = Object.values(projected.panelUv!).flatMap((rect) => bandPeriod({ buffer, rect: rect! }) ?? [])
      expect(periods.length).toBeGreaterThan(2)

      for (const period of periods) {
        // Gaps are whole pixels, so one scale can read as 47 here and 48 there.
        expect(Math.abs(period - periods[0]!)).toBeLessThanOrEqual(1)
      }
    }
  })

  test('where fills are drawn to each side’s own width, a narrower side stores a larger share, and the step reads one size back', () => {
    const document = { modelSrc: '/models/none.glb', panelUv: { front: { u0: 0, u1: 0.4, v0: 0, v1: 0.5 }, sleeveL: { u0: 0.5, u1: 0.7, v0: 0, v1: 0.3 } }, layers: [] } as never
    expect(storedPrintTile({ document, panel: 'front', tile: 0.3 })).toBe(0.3)
    expect(storedPrintTile({ document, panel: 'sleeveL' as never, tile: 0.3 })).toBe(0.6)
    const src = READY_PRINTS[0]!.src
    const layer = { id: 'a', kind: 'fill', panel: 'sleeveL', source: { kind: 'image', src, aspect: 1 }, tile: 0.6, rotation: 0, opacity: 1, visible: true }
    const on = readyPrintsOn({ document: { ...(document as object), layers: [layer] } as never })
    expect([...on.values()][0]!.tile).toBeCloseTo(0.3)
  })

  test('a print’s size is told in centimetres', () => {
    const repeat = fillRepeatCm({ template: createEmptyCanonicalDocument().template, tile: 0.3 })
    expect(repeat?.cm).toBeGreaterThan(8)
    expect(repeat?.cm).toBeLessThan(30)
  })
})
