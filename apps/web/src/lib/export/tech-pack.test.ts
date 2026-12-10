import { describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { fixtureTeePattern } from '../pattern/pattern-fixtures'
import { artworkPlacements } from './artwork-placement'
import { BAKE_BORDER, bakedPrintUv } from './garment-glb'
import { exportPieces } from './pattern-pieces'
import { A4_LANDSCAPE, PT_PER_MM, PdfDocument, fitText, jpegBytesOf, jpegSize, rgb, textWidth, winAnsiBytes } from './pdf-writer'
import { localDay, techPackPdf } from './tech-pack'
import { PATTERN_SCALES, PIECE_CAPTION_PT, choosePatternScale, packPieces, wrapText } from './tech-pack-layout'
import { designColors, placementSection, shapeRows, techPackSpec } from './tech-pack-spec'

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')

/** Checks the cross-reference table: every offset lands on its object. */
function expectValidPdf(bytes: Uint8Array) {
  const text = latin1(bytes)
  expect(text.startsWith('%PDF-1.4\n')).toBe(true)
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1])
  expect(text.slice(startxref, startxref + 4)).toBe('xref')
  const [, count] = /xref\n0 (\d+)\n/.exec(text.slice(startxref))!
  const entries = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n \n/g)].map((match) => Number(match[1]))
  expect(entries).toHaveLength(Number(count) - 1)
  entries.forEach((offset, index) => expect(text.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`))

  // Each stream is as long as it says.
  for (const match of text.matchAll(/\/Length (\d+)[^]*?>>\nstream\n/g)) {
    const start = match.index! + match[0].length
    expect(text.slice(start + Number(match[1]), start + Number(match[1]) + 10)).toBe('\nendstream')
  }

  return text
}

describe('pdf writer', () => {
  test('writes pages, text, shapes and a JPEG that a reader can index', () => {
    const pdf = new PdfDocument({ title: 'Test (one)', date: new Date('2026-11-30T12:00:00Z') })
    const page = pdf.addPage()
    page.text(36, 50, 'Hello (world) \\ Café — 1×2', { size: 12, bold: true })
    page.rect(36, 60, 20, 20, { fill: '#e0141f', stroke: { color: '#000000' } })
    page.path(
      [
        [0, 0],
        [10, 10],
      ],
      { stroke: { dash: [3, 2] } },
    )
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    page.image(pdf.addJpeg({ bytes: jpeg, width: 2, height: 1 }), 36, 100, 200, 100)
    pdf.addPage()
    const text = expectValidPdf(pdf.toBytes())
    expect(text).toContain('/Count 2')
    expect(text).toContain('/Filter /DCTDecode')
    expect(text).toContain('/MediaBox [0 0 841.89 595.28]')
    // Brackets and backslashes escaped; é, — and × in WinAnsi.
    expect(text).toContain('(Hello \\(world\\) \\\\ Caf\\351 \\227 1\\3272) Tj')
    // y from the top: a baseline 50 pt down sits at height − 50.
    expect(text).toContain(`36 ${Math.round((A4_LANDSCAPE.height - 50) * 100) / 100} Td`)
    expect(text).toContain('[3 2] 0 d')
    expect(text).toContain('/Title (Test \\(one\\))')
  })

  test('WinAnsi keeps Latin-1, folds accents it lacks, and marks the rest', () => {
    expect(winAnsiBytes('Aé€')).toEqual([65, 0xe9, 0x80])
    expect(winAnsiBytes('Ł')).toEqual([0x3f])
    expect(winAnsiBytes('ő')).toEqual([0x6f])
    expect(winAnsiBytes('雪')).toEqual([0x3f])
  })

  test('measures Helvetica as Adobe does, and cuts to fit', () => {
    expect(textWidth({ text: 'Hi', size: 10 })).toBeCloseTo((722 + 222) / 100, 6)
    expect(textWidth({ text: 'Hi', size: 10, bold: true })).toBeGreaterThan(textWidth({ text: 'Hi', size: 10 }))
    const cut = fitText({ text: 'A very long design name indeed', size: 10, width: 60 })
    expect(cut.endsWith('…')).toBe(true)
    expect(textWidth({ text: cut, size: 10 })).toBeLessThanOrEqual(60)
    expect(fitText({ text: 'Short', size: 10, width: 60 })).toBe('Short')
  })

  test('reads colours and JPEG data URLs', () => {
    expect(rgb('#ff8000')).toEqual([1, 128 / 255, 0])
    expect(rgb('nope')).toEqual([0, 0, 0])
    expect(jpegBytesOf('data:image/jpeg;base64,/9j/2Q==')).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))
    expect(jpegBytesOf('data:image/png;base64,AAAA')).toBeNull()
  })

  test('one millimetre is 72 / 25.4 points', () => {
    expect(PT_PER_MM * 25.4).toBeCloseTo(72, 9)
  })
})

describe('tech pack layout', () => {
  const pieces = exportPieces({ pattern: fixtureTeePattern() })
  const area = { x: 36, y: 84, width: 769.89, height: 427.28 }

  test('draws pieces at the largest standard scale that fits each on a page', () => {
    const denominator = choosePatternScale({ pieces, area })
    expect(PATTERN_SCALES).toContain(denominator)
    const tallest = Math.max(...pieces.map((piece) => piece.heightMm))
    // The front is 717 mm with its 25 mm hem allowance: at 1:5, 406 pt and its 26 pt caption overrun A4's content; at 1:8 it fits.
    expect(denominator).toBe(8)
    expect((tallest * PT_PER_MM) / denominator).toBeLessThan(area.height)
    expect((tallest * PT_PER_MM) / 5 + PIECE_CAPTION_PT).toBeGreaterThan(area.height)
  })

  test('packs pieces at scale inside the area without overlaps, onto more pages when needed', () => {
    const many = [...pieces, ...pieces, ...pieces]
    const placed = packPieces({ pieces: many, area, denominator: 5 })
    expect(placed).toHaveLength(many.length)

    for (const { index, box } of placed) {
      expect(box.width).toBeCloseTo((many[index]!.widthMm * PT_PER_MM) / 5, 6)
      expect(box.x).toBeGreaterThanOrEqual(area.x)
      expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width + 1e-6)
      expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height)
    }

    for (const a of placed) {
      for (const b of placed) {
        if (a !== b && a.page === b.page) {
          const apart =
            a.box.x + a.box.width <= b.box.x || b.box.x + b.box.width <= a.box.x || a.box.y + a.box.height <= b.box.y || b.box.y + b.box.height <= a.box.y
          expect(apart).toBe(true)
        }
      }
    }

    expect(Math.max(...placed.map((item) => item.page))).toBeGreaterThan(0)
  })

  test('wraps words to a width', () => {
    const lines = wrapText({ text: 'one two three four five six seven eight', size: 10, width: 60 })
    expect(lines.length).toBeGreaterThan(1)
    lines.forEach((line) => expect(textWidth({ text: line, size: 10 })).toBeLessThanOrEqual(60))
    expect(lines.join(' ')).toBe('one two three four five six seven eight')
    expect(wrapText({ text: '', size: 10, width: 60 })).toEqual([''])
  })
})

describe('tech pack spec', () => {
  test('lists fabric, colours, every layer by side, fonts and images', () => {
    const sections = techPackSpec({
      document: { ...GOLDEN_DOCUMENT, base: { ...GOLDEN_DOCUMENT.base, fabric: 'cotton' } },
      overrides: [{ meshName: 'collar', color: '#ABCDEF' }],
      garmentLabel: 'T-shirt',
    })
    const titles = sections.map((section) => section.title)
    // No pattern: the sampling draft's materials and approvals, and a note in place of the measures (`sampling-draft.test.ts`).
    expect(titles).toEqual([
      'Garment',
      'Colours',
      'Prints by side',
      'Text and fonts',
      'Images and graphics',
      'Shape',
      'Bill of materials',
      'Colourways',
      'Measurements and construction',
      'Approvals',
    ])
    const flat = sections.flatMap((section) => section.rows.map((row) => `${row.label}: ${row.value}`)).join('\n')
    expect(flat).toContain('T-shirt (template tee-crew-short v1)')
    expect(flat).toContain('Fabric: Cotton')
    expect(flat).toContain('Stripes: #111318 / #f4ead4, every 8% of the side (about 5.6 cm), at 45°')
    expect(flat).toContain('Front · Paint: 2 strokes, #1a1c22')
    expect(flat).toContain('Front · Image: Crest: Uploaded image asset_3f9a1c22b7')
    expect(flat).toMatch(/Back · Text: "Café 26", Serif \(Cormorant Garamond 600\), #c4a15a/)
    expect(flat).toContain('Serif: Cormorant Garamond 600, @fontsource/cormorant-garamond, OFL-1.1')
    // One row per colour, each with its swatch and a Pantone TCX reference to write in.
    expect(sections[1]!.rows.map((row) => row.swatches)).toEqual([['#111318'], ['#f4ead4'], ['#abcdef'], ['#1a1c22'], ['#c4a15a']])
    expect(sections[1]!.rows[0]).toMatchObject({ label: 'Colour 1', value: expect.stringMatching(/^#111318 · Pantone TCX: _+$/) })
  })

  test('a stripe’s repeat in cm where the model measures it, beside the share of the side', () => {
    const document = { ...GOLDEN_DOCUMENT, template: { id: 'tee-crew-short', version: 7 } }
    const flat = techPackSpec({ document, garmentLabel: 'T-shirt' }).flatMap((section) => section.rows.map((row) => `${row.label}: ${row.value}`)).join('\n')
    expect(flat).toContain('Stripes: #111318 / #f4ead4, every 9.3 cm (8% of the side), at 45°')
  })

  test('no fabric chosen: a Pattern-mode sheet says the cloth it is draped and cut in (expert audit P1-3)', () => {
    const sections = techPackSpec({ document: { ...GOLDEN_DOCUMENT, pattern: fixtureTeePattern() }, garmentLabel: 'T-shirt' })
    const rows = sections.flatMap((section) => section.rows)
    expect(rows.find((row) => row.label === 'Fabric')!.value).toMatch(/^Not chosen \(draped and cut as [a-z, ]+\)$/)
    expect(rows.find((row) => row.label === 'Main fabric')!.value).toMatch(/^Not chosen \(draped and cut as /)
    // Without a pattern nothing is draped: just not chosen.
    expect(techPackSpec({ document: GOLDEN_DOCUMENT, garmentLabel: 'T-shirt' })[0]!.rows.find((row) => row.label === 'Fabric')!.value).toBe('Not chosen')
  })

  test('artwork placement: each image and word by side, in cm, with its turn and an upload’s ppi', () => {
    const section = placementSection({
      document: GOLDEN_DOCUMENT,
      placements: [
        { layerId: 'image-front', placement: { widthCm: 28, heightCm: 21, belowTopCm: 7.5, fromCentreCm: 0, measured: true }, rotationDeg: 0, ppi: { dpi: 241, quality: 'sharp' }, vector: false },
        { layerId: 'text-back', placement: { widthCm: 20.04, heightCm: 6, belowTopCm: 10, fromCentreCm: -3.2, measured: false }, rotationDeg: -15, ppi: null, vector: true },
        { layerId: 'not-in-the-document', placement: { widthCm: 1, heightCm: 1, belowTopCm: 0, fromCentreCm: 0, measured: true }, rotationDeg: 0, ppi: null, vector: true },
      ],
    })
    expect(section.title).toBe('Artwork placement')
    expect(section.table!.rows).toEqual([
      ['Front', 'Crest: Uploaded image asset_3f9a1c22b7', '28.0 × 21.0 cm (11.0 × 8.3 in)', '7.5 cm', 'Centred', '0°', '241 ppi'],
      ['Back', expect.stringMatching(/^Text "Café 26"/), '~20.0 × 6.0 cm (7.9 × 2.4 in)', '~10.0 cm', '~3.2 cm left', '-15°', 'Vector: any size'],
    ])
    expect(placementSection({ document: GOLDEN_DOCUMENT, placements: [] }).rows[0]!.value).toBe('No images or words placed')
    // Only with placements given: an old caller's sheet is unchanged.
    expect(techPackSpec({ document: GOLDEN_DOCUMENT, garmentLabel: 'T-shirt' }).map((entry) => entry.title)).not.toContain('Artwork placement')
  })

  test('names library graphics with their credit', () => {
    const document = structuredClone(GOLDEN_DOCUMENT)
    const image = document.panels.front!.layers[1]!
    Object.assign(image, { assetId: 'asset_lib_not-a-real-graphic' })
    const flat = JSON.stringify(techPackSpec({ document, garmentLabel: 'T-shirt' }))
    expect(flat).toContain('Graphic not-a-real-graphic')
  })

  test('colours are lower-case and listed once', () => {
    expect(designColors({ document: { ...GOLDEN_DOCUMENT, base: { kind: 'solid', color: '#FFFFFF' } }, overrides: [{ meshName: 'body', color: '#ffffff' }] })).toEqual([
      '#ffffff',
      '#1a1c22',
      '#c4a15a',
    ])
  })

  test('shape sliders: each with its value and range; neutral reads "As made"', () => {
    const rows = shapeRows({ document: { ...GOLDEN_DOCUMENT, template: { id: 'tee-crew-short', version: 4 }, shape: { bodyLength: 0.12, necklineDepth: 0.5 } } })
    const byLabel = new Map(rows.map((row) => [row.label, row.value]))
    expect(byLabel.get('Length')).toMatch(/^\+12% \(range /)
    expect(byLabel.get('Width')).toMatch(/^As made/)
    expect(byLabel.get('Neckline depth')).toMatch(/^50% of the deepest/)
    expect(shapeRows({ document: { ...GOLDEN_DOCUMENT, pattern: fixtureTeePattern() } })[0]!.value).toMatch(/pattern pieces/)
  })

  test('a Pattern-mode design lists each piece with its size and seams', () => {
    const pieces = exportPieces({ pattern: fixtureTeePattern() })
    const sections = techPackSpec({ document: { ...GOLDEN_DOCUMENT, pattern: fixtureTeePattern() }, garmentLabel: 'T-shirt', pieces })
    const rows = sections.find((section) => section.title === 'Pattern pieces')!.rows
    expect(rows.map((row) => row.label)).toEqual(['Front', 'Back', 'Right sleeve', 'Left sleeve (mirrored)'])
    expect(rows[0]!.value).toMatch(/^Cut 1, \d+(\.\d)? mm × \d+(\.\d)? mm cut, .*A 440 mm to Back/)
    expect(rows[2]!.value).toMatch(/^Cut 1, pairs with Left sleeve, /)
  })
})

describe('tech pack PDF', () => {
  test('has the views, the sides, the specification and the pieces at scale', () => {
    const pieces = exportPieces({ pattern: fixtureTeePattern() })
    const jpeg = { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 4, height: 3 }
    const bytes = techPackPdf({
      title: 'Summer tee',
      date: new Date('2026-11-30T00:00:00Z'),
      views: [
        { ...jpeg, caption: 'Front' },
        { ...jpeg, caption: 'Back' },
      ],
      sides: jpeg,
      sections: techPackSpec({ document: { ...GOLDEN_DOCUMENT, pattern: fixtureTeePattern() }, garmentLabel: 'T-shirt', pieces }),
      pieces,
    })
    const text = expectValidPdf(bytes)
    expect(text).toContain('(3D views) Tj')
    expect(text).toContain('(Flat sides) Tj')
    expect(text).toContain('(Specification) Tj')
    expect(text).toContain('(Pattern pieces \\267 scale 1:5) Tj')
    expect((text.match(/\/Subtype \/Image/g) ?? []).length).toBe(3)
    // The footer's day is the maker's own (local), as in the file's name.
    expect(text).toContain(`sampling draft \\267 ${localDay(new Date('2026-11-30T00:00:00Z'))}`)
    // The 100 mm scale bar is 100 mm / 5 long.
    const bar = Math.round(((100 * PT_PER_MM) / 5 + 36) * 100) / 100
    expect(text).toContain(`${bar} `)
  })
})

test('measures each placed upload, graphic and word on its side, an upload with its ppi', () => {
  const template = { id: 'tee-crew-short', version: 7 }
  const base = { panel: 'front', x: 0.5, y: 0.7, scale: 0.4, opacity: 1, visible: true }
  const placements = artworkPlacements({
    document: {
      layers: [
        { ...base, id: 'upload', kind: 'graphic', src: 'blob:u', rotation: Math.PI / 12 },
        { ...base, id: 'library', kind: 'graphic', src: '/graphics/star.svg', rotation: -Math.PI },
        { ...base, id: 'word', kind: 'text', content: 'HELLO', face: 'sans', color: '#000000', rotation: 0 },
        { id: 'fill', kind: 'fill', panel: 'front', source: { kind: 'pattern', patternId: 'stripe', colors: ['#000000', '#ffffff'] }, tile: 0.1, rotation: 0, opacity: 1, visible: true },
      ],
    },
    template,
    uploads: new Map([['upload', { width: 2400, height: 2400 }]]),
  })
  expect(placements.map((entry) => entry.layerId)).toEqual(['upload', 'library', 'word'])
  const [upload, library, word] = placements
  // The tee's front is measured at 56.4 cm across.
  expect(upload!.placement).toMatchObject({ measured: true })
  expect(upload!.placement.widthCm).toBeCloseTo(0.4 * 56.4, 0)
  expect(upload!.rotationDeg).toBe(15)
  expect(upload!.ppi!.dpi).toBe(Math.round(Math.min(2400 / (upload!.placement.widthCm / 2.54), 2400 / (upload!.placement.heightCm / 2.54))))
  expect(upload!.vector).toBe(false)
  expect(library).toMatchObject({ vector: true, ppi: null, rotationDeg: 180 })
  expect(word).toMatchObject({ vector: true, ppi: null })
})

test('the footer day is local, not UTC (expert audit P1-3)', () => {
  // 23:30 on 9 Dec local is the 9th, whatever UTC says.
  expect(localDay(new Date(2026, 11, 9, 23, 30))).toBe('2026-12-09')
  expect(localDay(new Date(2026, 11, 10, 0, 30))).toBe('2026-12-10')
})

test('reads a JPEG’s size from its frame header', () => {
  // SOI, an APP0 segment, then SOF0 of a 1200 × 1500 frame.
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0xdc, 0x04, 0xb0, 0x03, 0x01, 0x22, 0x00])
  expect(jpegSize(bytes)).toEqual({ width: 1200, height: 1500 })
  expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull()
})

describe('GLB print UVs', () => {
  test('move inside the border, and send unprinted points to the border', () => {
    const size = 1024
    const total = size + 2 * BAKE_BORDER
    const out = bakedPrintUv({ uv: [0, 0, 1, 1, 0.5, 0.25, -1, -1], size })
    expect(out[0]).toBeCloseTo(BAKE_BORDER / total, 6)
    expect(out[2]).toBeCloseTo((BAKE_BORDER + size) / total, 6)
    expect(out[4]).toBeCloseTo((BAKE_BORDER + 512) / total, 6)
    expect(out[5]).toBeCloseTo((BAKE_BORDER + 256) / total, 6)
    // Inside the first texel: the cloth's own colour.
    expect(out[6]! * total).toBeLessThan(BAKE_BORDER)
    expect(out[7]! * total).toBeLessThan(BAKE_BORDER)
  })
})
