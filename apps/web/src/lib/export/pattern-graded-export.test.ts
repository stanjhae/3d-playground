import { describe, expect, test } from 'vitest'

import { FIT_SIZES } from '../fit-estimate'
import type { Point2 } from '../pattern/triangulate'
import type { CanonicalPattern } from '../pattern/pattern-document'
import { applyPatternOps } from '../pattern/pattern-ops'
import { patternPresetFor, patternTemplateFor } from '../pattern/templates'
import { validateGeometry } from '../pattern/validate-geometry'
import { DXF_LAYERS, dxfSizedBlockName, patternDxf } from './pattern-dxf'
import { NECK_ALLOWANCE_MM, NOTCH_DEPTH_MM, SEAM_ALLOWANCE_MM, exportGradedPieces, exportPieces, gradedExport } from './pattern-pieces'
import { NEST_STROKES, patternNestSvg } from './pattern-svg'

/** Graded pattern downloads: a DXF block per piece per size, and an SVG nest of every size. */

const tee = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!.pattern
const hoodie = patternTemplateFor({ templateId: 'hoodie', templateVersion: 1 })!.pattern

type Entity = { type: string; layer: string; values: [number, string][]; points: Point2[] }
type Block = { name: string; entities: Entity[] }

/**
 * A tiny R12 reader, enough to read our own files back: group-code pairs
 * into records, POLYLINE + VERTEX … SEQEND into one entity with its
 * points, and the BLOCKS section into named blocks.
 */
function readDxf(dxf: string) {
  const lines = dxf.split('\r\n')
  expect(lines.pop()).toBe('')
  expect(lines.length % 2).toBe(0)
  const records: [number, string][][] = []

  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]!.trim())
    expect(Number.isInteger(code)).toBe(true)

    if (code === 0) {
      records.push([])
    }

    records[records.length - 1]!.push([code, lines[i + 1]!])
  }

  const value = (record: [number, string][], code: number) => record.find(([entry]) => entry === code)?.[1] ?? ''
  const blocks: Block[] = []
  const header: [number, string][] = []
  const entities: Entity[] = []
  let section = ''
  let block: Block | null = null
  let polyline: Entity | null = null

  for (const record of records) {
    const type = record[0]![1]

    if (type === 'SECTION') {
      section = value(record, 2)

      if (section === 'HEADER') {
        header.push(...record.slice(2))
      }

      continue
    }

    if (section === 'HEADER') {
      header.push(...record)
      continue
    }

    if (type === 'BLOCK') {
      block = { name: value(record, 2), entities: [] }
      blocks.push(block)
      continue
    }

    if (type === 'ENDBLK') {
      block = null
      continue
    }

    if (type === 'VERTEX' && polyline) {
      polyline.points.push([Number(value(record, 10)), Number(value(record, 20))])
      continue
    }

    if (type === 'SEQEND') {
      polyline = null
      continue
    }

    if (!['POLYLINE', 'LINE', 'POINT', 'TEXT', 'INSERT'].includes(type)) {
      continue
    }

    const entity: Entity = { type, layer: value(record, 8), values: record, points: type === 'POLYLINE' ? [] : [[Number(value(record, 10)), Number(value(record, 20))]] }

    if (type === 'LINE') {
      entity.points.push([Number(value(record, 11)), Number(value(record, 21))])
    }

    if (type === 'POLYLINE') {
      polyline = entity
    }

    if (block && section === 'BLOCKS') {
      block.entities.push(entity)
    } else if (section === 'ENTITIES') {
      entities.push(entity)
    }
  }

  const texts = (list: Entity[]) => list.filter((entity) => entity.type === 'TEXT').map((entity) => value(entity.values, 1))
  return { blocks, header, entities, texts, value }
}

const layerOf = (block: Block, type: string, layer: string) => block.entities.filter((entity) => entity.type === type && entity.layer === layer)
const cutOf = (block: Block) => layerOf(block, 'POLYLINE', DXF_LAYERS.cut)[0]!.points

/** How far `point` is from the closed `ring`'s nearest edge. */
function distanceToRing(point: Point2, ring: readonly Point2[]) {
  let best = Infinity

  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(a[0] + t * dx - point[0], a[1] + t * dy - point[1]))
  }

  return best
}

describe('graded DXF', () => {
  const graded = exportGradedPieces({ pattern: tee })
  const dxf = patternDxf({ sizes: graded, title: 'Café tee' })
  const read = readDxf(dxf)

  test('is R12 in millimetres, ASCII only, with the style notes once outside the blocks', () => {
    const at = read.header.findIndex(([code, value]) => code === 9 && value === '$INSUNITS')
    expect(read.header[at + 1]).toEqual([70, '4'])
    expect(read.header.find(([code, value]) => code === 1 && value === 'AC1009')).toBeTruthy()
    expect(/^[\x20-\x7e\r\n]*$/.test(dxf)).toBe(true)
    const style = read.texts(read.entities)
    expect(style).toEqual([
      'Style Name: Cafe tee',
      'Sample Size: M',
      'Size List: XS S M L XL XXL',
      'Units: METRIC',
      "Annotation: Graded draft from FLV's own grade rules, not a size standard. Have a pattern maker check it before cutting.",
    ])
    expect(read.blocks.every((block) => !read.texts(block.entities).some((text) => text.startsWith('Sample Size:')))).toBe(true)
  })

  test('has one block per piece per size, named <piece>_<size>, each with its Size: note, each placed once', () => {
    const ids = graded[0]!.pieces.map((piece) => piece.id)
    expect(read.blocks.map((block) => block.name)).toEqual(FIT_SIZES.flatMap((size) => ids.map((id) => `${id}_${size}`)))

    for (const block of read.blocks) {
      const size = block.name.split('_').at(-1)
      const notes = read.texts(block.entities)
      expect(notes).toContain(`Size: ${size}`)
      expect(notes.filter((note) => note.startsWith('Size:'))).toHaveLength(1)
      expect(notes[0]).toMatch(/^Piece Name: /)
    }

    const inserts = read.entities.filter((entity) => entity.type === 'INSERT').map((entity) => read.value(entity.values, 2))
    expect(inserts.sort()).toEqual(read.blocks.map((block) => block.name).sort())
  })

  test('turn points on layer 2, curve points on layer 3 and notch lines on layer 4, in every block', () => {
    for (const [index, block] of read.blocks.entries()) {
      const piece = graded[Math.floor(index / graded[0]!.pieces.length)]!.pieces[index % graded[0]!.pieces.length]!
      const turns = layerOf(block, 'POINT', DXF_LAYERS.turn)
      const curves = layerOf(block, 'POINT', DXF_LAYERS.curve)
      expect(turns.length).toBeGreaterThan(0)
      expect(curves.length).toBeGreaterThan(0)
      expect(turns.length + curves.length).toBe(piece.vertices.length)
      const notches = layerOf(block, 'LINE', DXF_LAYERS.notch)
      expect(notches).toHaveLength(piece.notches.length)

      for (const notch of notches) {
        const [a, b] = notch.points as [Point2, Point2]
        expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(NOTCH_DEPTH_MM, 2)
        // Its outer end on the cut line (layer 1).
        expect(distanceToRing(a, cutOf(block))).toBeLessThan(0.01)
      }
    }

    // On the front: the neck's centre and the armhole's middle are smooth; the shoulder and the neck's ends turn.
    const front = read.blocks.find((block) => block.name === 'front_M')!
    const outline = tee.pieces.find((piece) => piece.id === 'front')!.outline!
    // Somewhere within `[low, high]` millimetres of an outline point: a smooth point's cut-line vertex is the allowance out, a corner's up to twice that.
    const near = (entities: Entity[], id: string, low: number, high: number) => {
      const point = outline.find((entry) => entry.id === id)!
      return entities.some((entity) => {
        const distance = Math.hypot(entity.points[0]![0] - point.x, entity.points[0]![1] - point.y)
        return distance >= low && distance <= high
      })
    }
    const curves = layerOf(front, 'POINT', DXF_LAYERS.curve)
    expect(curves).toHaveLength(3)

    // The neckline is cut with its own narrower allowance.
    expect(near(curves, 'neckC', NECK_ALLOWANCE_MM - 0.1, NECK_ALLOWANCE_MM + 0.5), 'neckC').toBe(true)

    for (const id of ['armRm', 'armLm']) {
      expect(near(curves, id, SEAM_ALLOWANCE_MM - 0.1, SEAM_ALLOWANCE_MM + 0.5), id).toBe(true)
    }

    expect(near(layerOf(front, 'POINT', DXF_LAYERS.turn), 'neckR', NECK_ALLOWANCE_MM - 0.1, 2 * SEAM_ALLOWANCE_MM)).toBe(true)
  })

  test('every turn and curve point is a vertex of the layer 1 cut line, in every block', () => {
    for (const block of read.blocks) {
      const cut = cutOf(block)
      const points = [...layerOf(block, 'POINT', DXF_LAYERS.turn), ...layerOf(block, 'POINT', DXF_LAYERS.curve)]
      expect(points.length).toBeGreaterThan(0)

      for (const point of points) {
        const [x, y] = point.points[0]!
        expect(Math.min(...cut.map(([cx, cy]) => Math.hypot(cx - x, cy - y))), block.name).toBeLessThan(0.01)
      }
    }

    // A corner cut square (the tee's hem corners, at 90°, are not; a sharper one is) gives two turn points, both on the cut line.
    const sharp = structuredClone(tee)
    const front = sharp.pieces.find((piece) => piece.id === 'front')!.outline!
    front.find((point) => point.id === 'hemR')!.x += 500
    const piece = exportPieces({ pattern: sharp }).find((entry) => entry.id === 'front')!
    expect(piece.vertices.length).toBeGreaterThan(front.length)
    expect(piece.vertices.every((vertex) => piece.cutLine.some((point) => Math.hypot(point[0] - vertex.at[0], point[1] - vertex.at[1]) < 0.01))).toBe(true)
  })

  test('read back, the sample size is exactly the ungraded export, and every other size differs', () => {
    const plain = exportPieces({ pattern: tee })
    const single = readDxf(patternDxf({ pieces: plain, title: 'Café tee' }))
    const strip = (block: Block) => block.entities.map(({ type, layer, points }) => ({ type, layer, points }))

    for (const piece of plain) {
      const sample = read.blocks.find((block) => block.name === `${piece.id}_M`)!
      const [cut, sew] = sample.entities.filter((entity) => entity.type === 'POLYLINE')
      expect(cut!.layer).toBe(DXF_LAYERS.cut)
      expect(cut!.points).toHaveLength(piece.cutLine.length)
      cut!.points.forEach(([x, y], index) => {
        expect(x).toBeCloseTo(piece.cutLine[index]![0], 3)
        expect(y).toBeCloseTo(piece.cutLine[index]![1], 3)
      })
      expect(sew!.layer).toBe(DXF_LAYERS.sew)
      expect(sew!.points).toEqual(piece.sewLine.map(([x, y]) => [expect.closeTo(x, 3), expect.closeTo(y, 3)]))
      // The whole block, entity for entity, as the one-size file draws it.
      expect(strip(sample)).toEqual(strip(single.blocks.find((block) => block.name === piece.id)!))

      for (const size of FIT_SIZES.filter((entry) => entry !== 'M')) {
        const other = read.blocks.find((block) => block.name === `${piece.id}_${size}`)!
        expect(strip(other)).not.toEqual(strip(sample))
      }
    }
  })

  test('a larger size is a larger piece', () => {
    const width = (size: string) => {
      const cut = read.blocks.find((block) => block.name === `front_${size}`)!.entities.find((entity) => entity.type === 'POLYLINE')!
      const xs = cut.points.map(([x]) => x)
      return Math.max(...xs) - Math.min(...xs)
    }
    const widths = FIT_SIZES.map(width)
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
    // 20 mm a side per break at the chest: 40 mm across, L over M.
    expect(width('L') - width('M')).toBeCloseTo(40, 0)
  })

  test('mirrored pieces and a hood grade too, and every size fits a block name', () => {
    const hooded = readDxf(patternDxf({ sizes: exportGradedPieces({ pattern: hoodie }), title: 'Hoodie' }))
    expect(hooded.blocks.map((block) => block.name)).toContain('sleeveL_XXL')
    expect(hooded.blocks.map((block) => block.name)).toContain('hoodR_XS')
    expect(dxfSizedBlockName({ id: 'a-very-long-piece-identifier-indeed', size: 'XXL' })).toBe('a-very-long-piece-identifie_XXL')
    expect(dxfSizedBlockName({ id: 'a-very-long-piece-identifier-indeed', size: 'XXL' }).length).toBeLessThanOrEqual(31)
  })

  test('one size still writes blocks by piece alone, now with its size and the sample size', () => {
    const plain = exportPieces({ pattern: tee })
    const single = readDxf(patternDxf({ pieces: plain, title: 'Tee' }))
    expect(single.blocks.map((block) => block.name)).toEqual(plain.map((piece) => piece.id))
    expect(single.blocks.every((block) => single.texts(block.entities).includes('Size: M'))).toBe(true)
    expect(single.texts(single.entities)).toEqual(['Style Name: Tee', 'Sample Size: M', 'Units: METRIC'])
  })
})

describe('SVG nest', () => {
  const graded = exportGradedPieces({ pattern: tee })
  const svg = patternNestSvg({ sizes: graded, title: 'Summer <Tee>' })

  test('is true size, and lists its sizes', () => {
    expect(svg).toMatch(/<svg [^>]*width="[\d.]+mm" height="[\d.]+mm" viewBox="0 0 [\d.]+ [\d.]+" data-sizes="XS S M L XL XXL"/)
    expect(svg).toContain('Summer &#60;Tee&#62;: graded draft, XS to XXL')
    expect(svg).toContain('not a size standard')
    expect(svg).not.toContain('<Tee>')
  })

  test("each piece once, with every size's cut line in its own stroke and labelled", () => {
    for (const piece of graded[0]!.pieces) {
      const group = new RegExp(`<g id="piece-${piece.id}"[^]*?</g>`).exec(svg)?.[0] ?? ''
      const cuts = [...group.matchAll(/<path class="cut (s\d)" data-size="([A-Z]+)"/g)].map((match) => [match[1], match[2]])
      expect(cuts).toEqual(FIT_SIZES.map((size, slot) => [`s${slot}`, size]))
      const labels = [...group.matchAll(/<text class="size-label s\d" data-size="([A-Z]+)"[^>]*>([A-Z]+)</g)].map((match) => match[1])
      expect(labels).toEqual([...FIT_SIZES])
      expect(group).toContain('class="sew"')
      expect(group).toContain('class="grain"')
    }

    expect(svg.match(/<g id="piece-/g)).toHaveLength(graded[0]!.pieces.length)
    const strokes = FIT_SIZES.map((_, slot) => new RegExp(`\\.cut\\.s${slot}\\{stroke:(#[0-9a-f]{6});stroke-width:[\\d.]+(;stroke-dasharray:[\\d. ]+)?\\}`).exec(svg)?.slice(1).join(''))
    expect(new Set(strokes).size).toBe(FIT_SIZES.length)
  })

  test('has a key naming each size, the sample marked', () => {
    const key = /<g class="key">([^]*?)<\/g>/.exec(svg)![1]!
    expect(key.match(/<line class="cut s\d"/g)).toHaveLength(FIT_SIZES.length)
    expect([...key.matchAll(/class="key-label"[^>]*>([^<]+)</g)].map((match) => match[1])).toEqual(['XS', 'S', 'M (sample)', 'L', 'XL', 'XXL'])
  })

  test('the sizes nest: each cut line sits outside the one before it', () => {
    const group = /<g id="piece-front"[^]*?<\/g>/.exec(svg)![0]
    const extent = (size: string) => {
      const d = new RegExp(`data-size="${size}" d="([^"]+)"`).exec(group)![1]!
      const xs = [...d.matchAll(/[ML](-?[\d.]+) /g)].map((match) => Number(match[1]))
      return Math.max(...xs) - Math.min(...xs)
    }
    const extents = FIT_SIZES.map(extent)
    expect(extents).toEqual([...extents].sort((a, b) => a - b))
    expect(new Set(extents).size).toBe(FIT_SIZES.length)
  })
})

describe('keyword text', () => {
  test("each block's AAMA keyword lines are on layer 1, its free-form notes on layer 15", () => {
    const read = readDxf(patternDxf({ sizes: exportGradedPieces({ pattern: tee }), title: 'Tee' }))
    const keyword = /^(Piece Name|Size|Quantity|Material|Category|Annotation):/

    for (const block of read.blocks) {
      const texts = block.entities.filter((entity) => entity.type === 'TEXT').map((entity) => ({ layer: entity.layer, text: read.value(entity.values, 1) }))
      const keywords = texts.filter(({ text }) => keyword.test(text))
      expect(keywords.map(({ text }) => text.split(':')[0])).toEqual(expect.arrayContaining(['Piece Name', 'Size', 'Quantity', 'Material']))
      expect(keywords.every(({ layer }) => layer === DXF_LAYERS.cut)).toBe(true)
      const notes = texts.filter(({ text }) => !keyword.test(text))
      expect(notes.some(({ text }) => text.startsWith('Seam allowance:'))).toBe(true)
      expect(notes.some(({ text }) => text.startsWith('Seam '))).toBe(true)
      expect(notes.every(({ layer }) => layer === DXF_LAYERS.note)).toBe(true)
    }

    // The style's lines stay outside the blocks, on layer 1.
    expect(read.entities.filter((entity) => entity.type === 'TEXT').every((entity) => entity.layer === DXF_LAYERS.cut)).toBe(true)
  })
})

describe('the graded check', () => {
  // A sample a pattern maker could make: the trousers' waist pulled in on the left only, front and back alike.
  // Copied through JSON: the preset's front and back share their outline, and each is moved once.
  const lopsided = JSON.parse(JSON.stringify(patternPresetFor({ templateId: 'trousers', templateVersion: 1, preset: 'shorts' })!.pattern)) as CanonicalPattern
  for (const piece of lopsided.pieces) {
    const waist = piece.outline?.find((point) => point.id === 'waistL')

    if (waist) {
      waist.x += 60
    }
  }

  test('a set that grades true says nothing', () => {
    const { sizes, check } = gradedExport({ pattern: tee })
    expect(check).toEqual({ seams: [], pieces: [] })
    expect(patternDxf({ sizes, title: 'Tee', check })).not.toContain('Seam check failed')
    expect(patternNestSvg({ sizes, title: 'Tee', check })).not.toContain('data-check')
  })

  test('a seam that drifts in some sizes is named, with those sizes, in the DXF style notes and the SVG key; every size is still drawn', () => {
    const { sizes, check } = gradedExport({ pattern: lopsided })
    const outseam = check.seams.find((seam) => seam.seamId === 'outseamL')!
    expect(outseam).toMatchObject({ label: 'A', between: 'Trousers front to Trousers back' })
    expect(outseam.sizes).toContain('XXL')
    expect(outseam.sizes).not.toContain('M')

    const read = readDxf(patternDxf({ sizes, title: 'Shorts', check }))
    const style = read.texts(read.entities)
    const line = style.find((text) => text.startsWith('Annotation: Seam check failed: '))!
    expect(line).toContain('A outseamL, Trousers front to Trousers back (')
    expect(line).toContain('XXL')
    expect(read.blocks).toHaveLength(FIT_SIZES.length * sizes[0]!.pieces.length)

    const key = /<g class="key">([^]*?)<\/g>/.exec(patternNestSvg({ sizes, title: 'Shorts', check }))![1]!
    expect(key).toMatch(/<text class="note check" data-check="failed"[^>]*>Seam check failed: A outseamL/)
  })

  test('a sample near a limit that a graded size breaks is still exported, the piece named', () => {
    const near = applyPatternOps({
      pattern: patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 6 })!.pattern,
      ops: [
        { op: 'cutout', piece: 'sleeveR', shape: 'teardrop', at: 'centre', dx: -14, dy: -60, wMm: 45, hMm: 96 },
        { op: 'lengthen', mm: 310 },
      ],
    })
    expect(near.ok).toBe(true)
    const pattern = near.ok ? near.pattern : tee
    expect(validateGeometry({ pattern })).toEqual([])
    const { sizes, check } = gradedExport({ pattern })
    expect(check.pieces).toEqual([{ name: 'Right sleeve', problem: 'has a cut-out too near an edge', sizes: ['XS'] }])
    const read = readDxf(patternDxf({ sizes, title: 'Tee', check }))
    expect(read.texts(read.entities)).toContain('Annotation: Check before cutting: Right sleeve has a cut-out too near an edge (XS)')
  })
})

describe('nest strokes', () => {
  test('the sample solid, every other size its own dash, none like the sew line', () => {
    const svg = patternNestSvg({ sizes: exportGradedPieces({ pattern: tee }), title: 'Tee' })
    const dashes = FIT_SIZES.map((_, slot) => /stroke-dasharray:([\d. ]+)/.exec(new RegExp(`\\.cut\\.s${slot}\\{[^}]*\\}`).exec(svg)![0])?.[1] ?? '')
    const sample = FIT_SIZES.indexOf('M')
    expect(dashes[sample]).toBe('')
    const others = dashes.filter((_, slot) => slot !== sample)
    expect(others.every((dash) => dash !== '')).toBe(true)
    expect(new Set(others).size).toBe(others.length)
    expect(others).not.toContain('3 2')
    expect(/\.sew\{[^}]*stroke-dasharray:3 2/.test(svg)).toBe(true)
    expect(NEST_STROKES.map((stroke): string => stroke.dash)).not.toContain('3 2')
  })
})
