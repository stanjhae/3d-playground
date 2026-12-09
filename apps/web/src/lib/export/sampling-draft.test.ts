import { describe, expect, test } from 'vitest'

import { type CanonicalDocument, createEmptyCanonicalDocument } from '../canonical-document'
import { DEFAULT_FIT_SIZE, FIT_SIZES, SIZE_CHART } from '../fit-estimate'
import { GRADE_RULES } from '../pattern/grading'
import type { CanonicalPattern, PatternFabric } from '../pattern/pattern-document'
import { PATTERN_TEMPLATE_KEYS, patternPresetFor, patternTemplateFor } from '../pattern/templates'
import { exportPieces } from './pattern-pieces'
import {
  APPROVAL_STAGES,
  BELOW_ARMHOLE_MM,
  SAMPLING_STATUS,
  SEAM_SUGGESTIONS,
  SUGGESTED,
  constructionRows,
  gradedPoms,
  gradedSeamCheck,
  measurePattern,
  seamRole,
  toleranceFor,
} from './sampling-draft'
import { techPackPdf } from './tech-pack'
import { techPackSpec } from './tech-pack-spec'

const template = (key: string) => {
  const [templateId, version] = key.split('@')
  return patternTemplateFor({ templateId: templateId!, templateVersion: Number(version) })!.pattern
}
const tee = () => template('tee-crew-short@7')
const hoodie = () => template('hoodie@1')
const byId = (pattern: CanonicalPattern) => new Map(measurePattern({ pattern }).map((measure) => [measure.id, measure.mm]))

/** Every piece cut from one cloth. */
const cutIn = (pattern: CanonicalPattern, fabric: PatternFabric): CanonicalPattern => ({ ...pattern, pieces: pattern.pieces.map((piece) => ({ ...piece, fabric })) })

describe('points of measure', () => {
  test('a tee: measured flat on the sew lines, front and back added and halved', () => {
    const measures = byId(tee())
    expect([...measures.keys()]).toEqual([
      'body-length',
      'chest',
      'hem',
      'shoulder',
      'across-shoulder',
      'neck-width',
      'front-neck-drop',
      'back-neck-drop',
      'armhole',
      'sleeve-length',
      'bicep',
      'sleeve-opening',
    ])
    // The tee's recipe (templates.ts): neck point 680 mm up, half-widths 255 at the armpit and hem, sleeve 245 long and 175 across the cuff's half.
    expect(measures.get('body-length')).toBeCloseTo(680, 6)
    expect(measures.get('chest')).toBeCloseTo(510, 6)
    expect(measures.get('hem')).toBeCloseTo(510, 6)
    expect(measures.get('across-shoulder')).toBe(350)
    expect(measures.get('neck-width')).toBe(156)
    expect(measures.get('front-neck-drop')).toBeCloseTo(90, 6)
    expect(measures.get('back-neck-drop')).toBeCloseTo(25, 6)
    expect(measures.get('sleeve-length')).toBeCloseTo(245, 6)
    expect(measures.get('sleeve-opening')).toBe(175)
    // The armhole is both halves of the curve; the bicep half the sleeve's width under the cap.
    expect(measures.get('armhole')!).toBeGreaterThan(2 * 200)
    expect(measures.get('bicep')!).toBeGreaterThan(measures.get('sleeve-opening')!)
  })

  test('a hoodie adds its hood; trousers and a skirt have their own', () => {
    const hood = byId(hoodie())
    expect(hood.get('hood-height')).toBeCloseTo(360, 6)
    expect(hood.get('hood-width')).toBeGreaterThan(250)
    // A hood replaces the neckline finish but not the neck measures.
    expect(hood.has('neck-width')).toBe(true)

    const trousers = byId(template('trousers@1'))
    expect([...trousers.keys()]).toEqual(['trouser-waist', 'trouser-hip', 'front-rise', 'back-rise', 'inseam', 'outseam', 'leg-opening'])
    expect(trousers.get('trouser-waist')).toBe(330)
    expect(trousers.get('front-rise')).toBeCloseTo(240, 6)
    expect(trousers.get('leg-opening')).toBe(190)
    expect(trousers.get('inseam')!).toBeGreaterThan(660)

    const shorts = byId(patternPresetFor({ templateId: 'trousers', templateVersion: 1, preset: 'shorts' })!.pattern)
    expect(shorts.get('inseam')!).toBeLessThan(200)

    // The dress's skirt is sewn to the bodice at the waist: one waist, at the seam.
    const dress = byId(template('dress@1'))
    expect(dress.get('body-length')).toBeCloseTo(520, 6)
    expect(dress.get('waist')).toBe(350)
    expect(dress.has('skirt-waist')).toBe(false)
    expect(dress.has('hem')).toBe(false)
    expect(dress.get('skirt-length')).toBeCloseTo(600, 6)
  })

  test('every template gives its measures, each positive', () => {
    for (const key of PATTERN_TEMPLATE_KEYS) {
      const measures = measurePattern({ pattern: template(key) })
      expect(measures.length, key).toBeGreaterThanOrEqual(7)
      measures.forEach((measure) => expect(measure.mm, `${key} ${measure.id}`).toBeGreaterThan(0))
    }
  })

  test('a measure whose points an edit removed is left out, not guessed', () => {
    const noBack: CanonicalPattern = { ...tee(), pieces: tee().pieces.filter((piece) => piece.id !== 'back'), seams: [] }
    const measures = byId(noBack)
    // Front and back together: the girths and the back's own.
    for (const id of ['chest', 'hem', 'armhole', 'across-shoulder', 'back-neck-drop']) {
      expect(measures.has(id), id).toBe(false)
    }

    expect(measures.has('body-length')).toBe(true)

    // A sleeve whose cap point was renamed has no sleeve measures.
    const renamed = tee()
    const sleeve = renamed.pieces.find((piece) => piece.id === 'sleeveR')!
    sleeve.outline = sleeve.outline!.map((point) => (point.id === 'capMid' ? { ...point, id: 'p7' } : point))
    expect([...byId(renamed).keys()].filter((id) => id.includes('sleeve') || id === 'bicep')).toEqual([])
  })

  test('a pocket and a collar are small parts, their size kept in every size', () => {
    const trimmed: CanonicalPattern = {
      ...tee(),
      trims: { pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, sewn: ['right', 'bottom', 'left'] }], collar: { style: 'rib', height: 20 } },
    }
    const poms = gradedPoms({ pattern: trimmed })
    const pocket = poms.find((pom) => pom.id === 'pocket1-width')!
    expect(pocket).toMatchObject({ name: 'Pocket 1 width', kind: 'small', toleranceMm: 2 })
    pocket.sizes.forEach(({ mm }) => expect(mm).toBe(120))
    expect(poms.find((pom) => pom.id === 'collar-height')?.sizes.map(({ mm }) => mm)).toEqual(FIT_SIZES.map(() => 20))
  })
})

describe('graded points of measure', () => {
  const poms = gradedPoms({ pattern: tee() })
  const row = (id: string) => poms.find((pom) => pom.id === id)!
  const at = (id: string, size: (typeof FIT_SIZES)[number]) => row(id).sizes.find((entry) => entry.size === size)!.mm!

  test('coded P1, P2, … in order (seams keep the letters), with every size, the sample size as measured', () => {
    expect(poms.map((pom) => pom.code)).toEqual(Array.from({ length: 12 }, (_, index) => `P${index + 1}`))
    poms.forEach((pom) => {
      expect(pom.sizes.map(({ size }) => size)).toEqual([...FIT_SIZES])
      expect(pom.sizes.find(({ size }) => size === DEFAULT_FIT_SIZE)!.mm).toBe(pom.mm)
    })
  })

  test('follow the grade rules: ½ chest by half the chart, body length by body and armhole steps', () => {
    for (const size of FIT_SIZES) {
      const chartChange = (SIZE_CHART[size].chest - SIZE_CHART[DEFAULT_FIT_SIZE].chest) * 10
      expect(at('chest', size) - row('chest').mm, size).toBeCloseTo(chartChange / 2, 0)
    }

    expect(at('body-length', 'L') - row('body-length').mm).toBeCloseTo(GRADE_RULES.bodyLength.perBreakMm + GRADE_RULES.armholeDepth.perBreakMm, 6)
    expect(at('neck-width', 'XL') - row('neck-width').mm).toBe(2 * 2 * GRADE_RULES.neck.perBreakMm)
    // Each size's values rise with the size.
    for (const pom of poms.filter((entry) => entry.kind !== 'small' && entry.id !== 'back-neck-drop')) {
      const values = pom.sizes.map(({ mm }) => mm!)
      values.slice(1).forEach((value, index) => expect(value, pom.id).toBeGreaterThan(values[index]!))
    }
  })

  test('take the chest and bicep below the armhole', () => {
    expect(BELOW_ARMHOLE_MM).toBe(25)
    expect(row('chest').how).toContain('25 mm below the armhole')
  })
})

describe('tolerances', () => {
  test('the draft table: girths over 300 mm ±6, lengths ±3–5, neck ±3, small parts ±2', () => {
    expect(toleranceFor({ kind: 'girth', mm: 510 })).toBe(6)
    expect(toleranceFor({ kind: 'girth', mm: 175 })).toBe(4)
    expect(toleranceFor({ kind: 'length', mm: 680 })).toBe(5)
    expect(toleranceFor({ kind: 'length', mm: 350 })).toBe(4)
    expect(toleranceFor({ kind: 'length', mm: 105 })).toBe(3)
    expect(toleranceFor({ kind: 'neck', mm: 260 })).toBe(3)
    expect(toleranceFor({ kind: 'small', mm: 135 })).toBe(2)
  })
})

describe('seams and stitches', () => {
  const roles = (pattern: CanonicalPattern) => Object.fromEntries(pattern.seams.map((seam) => [seam.id, seamRole({ seam, pattern })]))

  test('each seam is named by what it does', () => {
    expect(roles(hoodie())).toEqual({
      sideL: 'side',
      sideR: 'side',
      shoulderL: 'shoulder',
      shoulderR: 'shoulder',
      capFrontL: 'armhole',
      capBackL: 'armhole',
      capFrontR: 'armhole',
      capBackR: 'armhole',
      underR: 'underarm',
      underL: 'underarm',
      crown: 'crown',
      hoodFrontL: 'hood',
      hoodBackL: 'hood',
      hoodFrontR: 'hood',
      hoodBackR: 'hood',
    })
    expect(roles(template('trousers@1'))).toEqual({ outseamL: 'outseam', outseamR: 'outseam', inseamL: 'inseam', inseamR: 'inseam' })
    expect(roles(template('dress@1'))).toMatchObject({ skirtSideL: 'side', skirtSideR: 'side', waistFront: 'waist', waistBack: 'waist' })
  })

  test('a knit tee: overlocked seams, coverstitched hems, a bound neckline; all suggested', () => {
    const rows = constructionRows({ pattern: tee() })
    expect(rows.filter((row) => row.label).map((row) => row.label)).toEqual('ABCDEFGHIJ'.split(''))
    expect(rows.find((row) => row.label === 'A')).toMatchObject({ what: 'Side seam', joins: 'Front to Back', length: '440 mm', seamClass: '1.01 superimposed', stitches: '514 four-thread overlock' })
    expect(rows.find((row) => row.label === 'C')!.note).toContain('Tape the seam')
    expect(rows.find((row) => row.label === 'E')!.length).toMatch(/^\d+(\.\d)? mm to \d+(\.\d)? mm$/)
    expect(rows.find((row) => row.what === 'Body hem')).toMatchObject({ seamClass: '6.02 turned edge', stitches: '406 two-needle coverstitch' })
    expect(rows.find((row) => row.what === 'Neckline edge')!.seamClass).toBe('Class 3 bound edge')
    rows.forEach((row) => expect(row.note.startsWith(SUGGESTED)).toBe(true))
  })

  test('woven: lockstitch with neatened edges; a knit sewn to a woven takes the woven rule', () => {
    const coat = constructionRows({ pattern: template('coat@1') })
    expect(coat.find((row) => row.label === 'A')!.stitches).toBe(SEAM_SUGGESTIONS.join.woven.stitches)
    expect(coat.find((row) => row.what === 'Body hem')!.stitches).toBe(SEAM_SUGGESTIONS.hem.woven.stitches)

    // A woven body under the fleece hood.
    const mixed = cutIn(hoodie(), 'woven')
    mixed.pieces.filter((piece) => piece.id.startsWith('hood')).forEach((piece) => Object.assign(piece, { fabric: 'fleece' }))
    const rows = constructionRows({ pattern: mixed })
    expect(rows.find((row) => row.what === 'Hood centre seam')!.stitches).toBe(SEAM_SUGGESTIONS.join.knit.stitches)
    expect(rows.find((row) => row.what === 'Hood to neckline')!.stitches).toBe(SEAM_SUGGESTIONS.join.woven.stitches)
  })

  test('a piece with no cloth of its own takes the design’s', () => {
    const bare: CanonicalPattern = { ...tee(), pieces: tee().pieces.map(({ fabric, ...piece }) => (void fabric, piece) as CanonicalPattern['pieces'][number]) }
    expect(constructionRows({ pattern: bare, fallbackFabric: 'denim' })[0]!.stitches).toBe(SEAM_SUGGESTIONS.join.woven.stitches)
    expect(constructionRows({ pattern: bare, fallbackFabric: 'jersey' })[0]!.stitches).toBe(SEAM_SUGGESTIONS.join.knit.stitches)
  })

  test('sleeveless and lower-body garments get their own edges', () => {
    expect(constructionRows({ pattern: template('vest@1') }).map((row) => row.what)).toContain('Armhole edge')
    const trousers = constructionRows({ pattern: template('trousers@1') })
    expect(trousers.map((row) => row.what)).toEqual(expect.arrayContaining(['Leg hem', 'Waist edge']))
    expect(trousers.find((row) => row.what === 'Waist edge')!.note).toContain('specify a waistband')
  })
})

describe('graded seam check', () => {
  test('every seam of every template holds in every size; sleeve caps are eased', () => {
    for (const key of PATTERN_TEMPLATE_KEYS) {
      const pattern = template(key)
      const seams = gradedSeamCheck({ pattern })
      expect(seams.map((seam) => seam.label), key).toHaveLength(pattern.seams.length)

      for (const seam of seams) {
        expect(seam.ok, `${key} ${seam.label}`).toBe(true)
        expect(seam.worstMm).toBeGreaterThanOrEqual(seam.sampleMm)

        // Whole-millimetre points at both ends of each side: about 1 mm of
        // rounding, well inside seamCheck's own 3 mm or 1%.
        if (seam.kind === 'sew') {
          expect(seam.worstMm, `${key} ${seam.label}`).toBeLessThan(1.5)
        }
      }
    }
  })
})

describe('the spec sheet as a sampling draft', () => {
  const document: CanonicalDocument = {
    ...createEmptyCanonicalDocument(),
    template: { id: 'hoodie', version: 1 },
    base: { kind: 'solid', color: '#2B4A6F', fabric: 'jersey' },
    pattern: hoodie(),
  }
  const pieces = exportPieces({ pattern: hoodie() })
  const sections = techPackSpec({ document, garmentLabel: 'Hoodie', pieces, pattern: hoodie() })
  const find = (title: string) => sections.find((section) => section.title.startsWith(title))

  test('with a pattern: graded measures, seams and stitches, the seam check, the materials and the approvals', () => {
    expect(sections.map((section) => section.title).slice(-7)).toEqual([
      'Pattern pieces',
      'Bill of materials',
      'Colourways',
      'Points of measure, graded (6 sizes)',
      'Seams and stitches',
      'Graded seam check',
      'Approvals',
    ])
    const pom = find('Points of measure')!
    expect(pom.note).toContain('draft tolerances, to agree with the factory')
    expect(pom.table!.columns.map((column) => column.title)).toEqual(['Code', 'Point of measure', 'How to measure', 'Tol. ±', 'XS', 'S', 'M (sample)', 'L', 'XL', 'XXL'])
    expect(pom.table!.rows.find((row) => row[1] === 'Hood height')).toEqual(['P13', 'Hood height', expect.any(String), '4', '350', '355', '360', '365', '370', '375'])
    find('Seams and stitches')!.table!.rows.forEach((row) => expect(row[6]!.startsWith(SUGGESTED)).toBe(true))
    expect(find('Graded seam check')!.table!.rows.every((row) => row[6] === 'Yes' || row[6] === 'Eased on purpose')).toBe(true)
  })

  test('the bill of materials: fabric, cloth per piece, thread matched to the main colour, label placeholders', () => {
    const rows = find('Bill of materials')!.rows
    const value = (label: string) => rows.find((row) => row.label === label)?.value
    expect(value('Main fabric')).toBe('Jersey (the studio’s fabric). Composition and weight: to fill in')
    expect(value('Cut in Fleece (knit)')).toBe('Front, Back, Right sleeve, Left sleeve, Hood, left side, Hood, right side')
    expect(value('Thread')).toContain('matched to the main colour #2b4a6f')
    expect(rows.find((row) => row.label === 'Thread')!.swatches).toEqual(['#2b4a6f'])
    expect(value('Main label')).toContain('centre back, sewn into the neck seam')
    expect(value('Care label')).toContain('Care symbols: to be chosen (ISO 3758)')
  })

  test('approvals: five physical sign-offs, all empty, under the status', () => {
    const approvals = find('Approvals')!
    expect(approvals.note).toBe(SAMPLING_STATUS)
    expect(approvals.table!.columns.map((column) => column.title)).toEqual(['Stage', 'What is checked', 'Approved by', 'Date'])
    expect(approvals.table!.rows.map((row) => row[0])).toEqual(['Proto', 'Fit', 'Size set', 'PP sample', 'TOP'])
    expect(approvals.table!.rows.map((row) => row[0])).toEqual(APPROVAL_STAGES.map(({ stage }) => stage))
    approvals.table!.rows.forEach((row) => expect(row.slice(2)).toEqual(['', '']))
  })

  test('never claims more than a draft', () => {
    const text = JSON.stringify(sections)
    expect(text).not.toMatch(/production[- ]ready|ready to manufacture|tech pack/i)
    // "Approved" only as the empty sign-off's column, and in the status that says it isn't.
    expect(text.replaceAll(SAMPLING_STATUS, '').replaceAll('"Approved by"', '')).not.toMatch(/approved/i)
  })

  test('without a pattern: today’s sheet, the measures and construction left out with a note', () => {
    const plain = techPackSpec({ document: { ...document, pattern: undefined }, garmentLabel: 'Hoodie' })
    const titles = plain.map((section) => section.title)
    expect(titles).not.toContain('Seams and stitches')
    expect(titles.some((title) => title.startsWith('Points of measure'))).toBe(false)
    expect(titles).not.toContain('Graded seam check')
    expect(titles.slice(-4)).toEqual(['Bill of materials', 'Colourways', 'Measurements and construction', 'Approvals'])
    expect(plain.find((section) => section.title === 'Measurements and construction')!.rows[0]!.value).toContain('has no pattern')
  })

  test('trims anywhere are listed in the bill, with their colours in the colourway', () => {
    const plain = techPackSpec({
      document: { ...document, pattern: undefined },
      garmentLabel: 'Hoodie',
      garmentTrims: {
        trims: { buttons: [{ id: 'b1', panel: 'front', x: 0.5, y: 0.5, size: 15, color: '#B3261E' }] },
        panelLabel: () => 'Front',
        scaleOf: () => ({ mmX: 500, mmY: 700 }),
      },
    })
    const bill = plain.find((section) => section.title === 'Bill of materials')!.rows
    expect(bill.find((row) => row.label === 'Button 1')!.value).toBe('15 mm four-hole on Front, centre on the middle line, half way up')
    expect(plain.find((section) => section.title === 'Colourways')!.rows[0]!.value).toContain('trims #b3261e')
  })

  test('the PDF carries the status on every page, and its tables', () => {
    const bytes = techPackPdf({ title: 'Hoodie', date: new Date('2026-12-09T00:00:00Z'), views: [], sides: null, sections, pieces })
    const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
    const pages = Number(/\/Count (\d+)/.exec(text)![1])
    expect(pages).toBeGreaterThan(4)
    expect(text.split(`(${SAMPLING_STATUS}) Tj`).length - 1).toBe(pages + 1)
    expect(text).toContain('(Points of measure, graded \\(6 sizes\\)) Tj')
    expect(text).toContain('(Seams and stitches) Tj')
    expect(text).toContain('(Approved by) Tj')
    expect(text).not.toMatch(/production[- ]ready|ready to manufacture/i)
  })
})
