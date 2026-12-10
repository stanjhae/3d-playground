import { describe, expect, test } from 'vitest'

import { FIT_SIZES, type FitSize } from '../fit-estimate'
import { runLength } from './families'
import { GRADE_RULES, SEAM_DRIFT, girthGrade, gradeAll, gradePattern, lengthGrade, seamCheck, seamLengths, sizeBreaks } from './grading'
import { type CanonicalPattern, type PatternPoint, checkPattern } from './pattern-document'
import { splitEdge } from './outline-edit'
import { fixtureTeePattern } from './pattern-fixtures'
import { applyPatternOps } from './pattern-ops'
import { PATTERN_TEMPLATE_KEYS, patternPresetFor, patternTemplateFor } from './templates'
import { validateGeometry } from './validate-geometry'

function template(key: string) {
  const [templateId, version] = key.split('@') as [string, string]
  return patternTemplateFor({ templateId, templateVersion: Number(version) })!.pattern
}

const outlineOf = (pattern: CanonicalPattern, piece: string) => pattern.pieces.find((entry) => entry.id === piece)!.outline!
const at = (outline: readonly PatternPoint[], id: string) => outline.find((point) => point.id === id)!

function schemaProblems(pattern: CanonicalPattern) {
  const problems: string[] = []
  checkPattern({
    value: pattern,
    path: 'pattern',
    panels: pattern.pieces.map((piece) => piece.panel),
    templateId: pattern.basis.templateId,
    report: (path, message) => problems.push(`${path}: ${message}`),
  })
  return problems
}

describe('grade increments', () => {
  test('size breaks count from the sample size', () => {
    expect(FIT_SIZES.map((size) => sizeBreaks({ size }))).toEqual([-2, -1, 0, 1, 2, 3])
    expect(sizeBreaks({ size: 'M', base: 'S' })).toBe(1)
  })

  test("width per half-piece side is a quarter of the size chart's change, cumulative from M", () => {
    expect(FIT_SIZES.map((size) => girthGrade({ zone: 'chest', size }))).toEqual([-35, -20, 0, 20, 40, 60])
    expect(FIT_SIZES.map((size) => girthGrade({ zone: 'waist', size }))).toEqual([-35, -20, 0, 20, 40, 60])
    expect(FIT_SIZES.map((size) => girthGrade({ zone: 'hips', size }))).toEqual([-30, -15, 0, 15, 30, 45])
    expect(girthGrade({ zone: 'chest', size: 'L', base: 'S' })).toBe(40)
  })

  test('a length rule is per break, and pro rata on a short stretch', () => {
    expect(lengthGrade({ rule: GRADE_RULES.armholeDepth, breaks: 3 })).toBe(15)
    expect(lengthGrade({ rule: GRADE_RULES.bodyLength, breaks: 1, lengthMm: 1200 })).toBe(6)
    expect(lengthGrade({ rule: GRADE_RULES.bodyLength, breaks: 1, lengthMm: 200 })).toBe(3)
    expect(lengthGrade({ rule: GRADE_RULES.sleeveLength, breaks: -2, lengthMm: 550 })).toBe(-20)
  })
})

describe('gradePattern', () => {
  const tee = template('tee-crew-short@7')

  test('the sample size comes back unchanged, as a copy', () => {
    const same = gradePattern({ pattern: tee, size: 'M' })
    expect(same).toEqual(tee)
    expect(same).not.toBe(tee)
    expect(gradePattern({ pattern: tee, size: 'S', base: 'S' })).toEqual(tee)
  })

  test('a tee one size up: chest, shoulder and neck by their rules, the hem and centre line fixed', () => {
    const base = outlineOf(tee, 'front')
    const large = outlineOf(gradePattern({ pattern: tee, size: 'L' }), 'front')
    const move = (id: string) => [at(large, id).x - at(base, id).x, at(large, id).y - at(base, id).y]
    // No waist: the hem grows as the chest does, so a straight body stays straight.
    expect(move('hemR')).toEqual([20, 0])
    expect(move('armR')).toEqual([20, 6])
    expect(move('shR')).toEqual([6, 11])
    expect(move('neckR')).toEqual([3, 11])
    expect(at(large, 'neckC').x).toBe(0)
    // Left and right stay mirror images.
    for (const point of large.filter((entry) => entry.id.endsWith('R'))) {
      const twin = large.find((entry) => entry.id === `${point.id.slice(0, -1)}L`)

      if (twin) {
        expect([twin.x, twin.y]).toEqual([-point.x, point.y])
      }
    }
  })

  test('a fitted body grades its waist and hip levels by their own rules', () => {
    const base = outlineOf(template('tailored@1'), 'front')
    const xxl = outlineOf(gradePattern({ pattern: template('tailored@1'), size: 'XXL' }), 'front')
    expect(at(xxl, 'hemR').x - at(base, 'hemR').x).toBe(45)
    expect(at(xxl, 'waistR').x - at(base, 'waistR').x).toBe(60)
    expect(at(xxl, 'armR').x - at(base, 'armR').x).toBe(60)
    expect(at(xxl, 'shR').x - at(base, 'shR').x).toBe(18)
    expect(at(xxl, 'neckR').x - at(base, 'neckR').x).toBe(9)
  })

  test('skirts and trousers: waist, hip, rise and leg by their rules', () => {
    const skirt = (size: FitSize) => outlineOf(gradePattern({ pattern: template('dress@1'), size }), 'skirtFront')
    expect(at(skirt('XL'), 'waistR').x - at(skirt('M'), 'waistR').x).toBe(40)
    expect(at(skirt('XL'), 'hipR').x - at(skirt('M'), 'hipR').x).toBe(30)
    expect(at(skirt('XL'), 'hemR').y).toBe(0)
    const legs = (size: FitSize) => outlineOf(gradePattern({ pattern: template('trousers@1'), size }), 'trouserFront')
    expect(at(legs('L'), 'waistR').x - at(legs('M'), 'waistR').x).toBe(20)
    expect(at(legs('L'), 'cuffRo').x - at(legs('M'), 'cuffRo').x).toBe(5)
    expect(at(legs('L'), 'crotch')).toMatchObject({ x: 0, y: at(legs('M'), 'crotch').y + 5 })
    expect(at(legs('L'), 'waistR').y - at(legs('M'), 'waistR').y).toBe(10)
  })

  test('each size is wider and longer than the one before', () => {
    const graded = gradeAll({ pattern: tee })
    expect(graded.map(({ size }) => size)).toEqual([...FIT_SIZES])

    for (let i = 1; i < graded.length; i += 1) {
      for (const [piece, id] of [
        ['front', 'hemR'],
        ['front', 'armR'],
        ['sleeveR', 'capR'],
      ] as const) {
        expect(at(outlineOf(graded[i]!.pattern, piece), id).x).toBeGreaterThan(at(outlineOf(graded[i - 1]!.pattern, piece), id).x)
      }

      expect(at(outlineOf(graded[i]!.pattern, 'front'), 'shR').y).toBeGreaterThan(at(outlineOf(graded[i - 1]!.pattern, 'front'), 'shR').y)
    }
  })

  test('every coordinate and handle stays a whole millimetre, and grading is deterministic', () => {
    for (const size of FIT_SIZES) {
      const graded = gradePattern({ pattern: template('hoodie@1'), size })
      const numbers = graded.pieces.flatMap((piece) => (piece.outline ?? []).flatMap((point) => [point.x, point.y, ...(point.hi ?? []), ...(point.ho ?? [])]))
      expect(numbers.every((value) => Number.isInteger(value) && !Object.is(value, -0))).toBe(true)
      expect(gradePattern({ pattern: template('hoodie@1'), size })).toEqual(graded)
    }
  })

  test('mirrors follow their source, and a bodice still hangs from its shoulder', () => {
    const graded = gradePattern({ pattern: tee, size: 'XL' })
    expect(graded.pieces.find((piece) => piece.id === 'sleeveL')).toMatchObject({ mirrorOf: 'sleeveR' })
    expect(graded.pieces.find((piece) => piece.id === 'sleeveL')!.outline).toBeUndefined()
    const front = graded.pieces.find((piece) => piece.id === 'front')!
    expect(front.place.offset[1]).toBe(-at(front.outline!, 'shR').y)
  })

  test("a sleeve's cap grows as much as its armhole, so its ease stays the sample's", () => {
    const base = seamLengths({ pattern: tee })

    for (const size of FIT_SIZES) {
      const graded = seamLengths({ pattern: gradePattern({ pattern: tee, size }) })

      for (const seam of graded.filter((entry) => entry.kind === 'ease')) {
        const sample = base.find((entry) => entry.seam === seam.seam)!
        expect(Math.abs(seam.diffMm - sample.diffMm)).toBeLessThan(1.5)
      }
    }
  })

  test("a hood's neck edge is stretched to the neckline's new length, and the hood grows taller", () => {
    const hoodie = template('hoodie@1')
    const xxl = gradePattern({ pattern: hoodie, size: 'XXL' })
    const hood = outlineOf(xxl, 'hoodL')
    expect(at(hood, 'hSide').x).toBeCloseTo(runLength(outlineOf(xxl, 'front'), 'neckR', 'neckC'), -0.5)
    expect(at(hood, 'hbB').x - at(hood, 'hSide').x).toBeCloseTo(runLength(outlineOf(xxl, 'back'), 'neckC', 'neckL'), -0.5)
    expect(at(hood, 'hfB')).toMatchObject({ x: 0, y: 0 })
    expect(at(hood, 'hTop').y - at(outlineOf(hoodie, 'hoodL'), 'hTop').y).toBe(15)
  })

  test('an edited outline grades smoothly: an extra point on the side seam stays on it', () => {
    const edited = template('tee-crew-short@7')

    for (const piece of edited.pieces.filter((entry) => entry.id === 'front' || entry.id === 'back')) {
      const outline = piece.outline!
      // Halfway up the right side, between the hem and the armpit.
      outline.splice(outline.findIndex((point) => point.id === 'hemR') + 1, 0, { id: 'sideMid', x: 255, y: 220 })
    }

    const graded = gradePattern({ pattern: edited, size: 'XXL' })
    const front = outlineOf(graded, 'front')
    expect(at(front, 'sideMid')).toEqual({ id: 'sideMid', x: 315, y: 229 })
    expect(schemaProblems(graded)).toEqual([])
    expect(seamCheck({ pattern: graded, base: edited }).every((entry) => entry.ok)).toBe(true)
  })

  test("a piece the rules don't recognise grows in proportion; trims move with the cloth", () => {
    const base = fixtureTeePattern()
    const pattern: CanonicalPattern = {
      ...base,
      pieces: [
        ...base.pieces,
        {
          id: 'patch',
          panel: 'front',
          label: 'Patch',
          panelOrigin: [0, 0],
          outline: [
            { id: 'p1', x: -100, y: 0 },
            { id: 'p2', x: 100, y: 0 },
            { id: 'p3', x: 100, y: 200 },
            { id: 'p4', x: -100, y: 200 },
          ],
          place: { anchor: 'front', wrap: 'plane', offset: [0, 0, 100], rot: 0 },
        },
      ],
      trims: { pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }], buttons: [{ id: 'button1', piece: 'front', x: 0, y: 300, size: 15 }] },
    }
    const graded = gradePattern({ pattern, size: 'L' })
    // Chest 98 → 106 cm: 8.2 % wider; 1.5 % taller.
    expect(at(outlineOf(graded, 'patch'), 'p3')).toMatchObject({ x: 108, y: 203 })
    const pocket = graded.trims!.pockets![0]!
    expect(pocket.x).toBeGreaterThan(112)
    expect(pocket.y).toBeGreaterThan(452)
    expect([pocket.w, pocket.h]).toEqual([120, 135])
    expect(graded.trims!.buttons![0]).toMatchObject({ x: 0, size: 15 })
    expect(validateGeometry({ pattern: graded }).filter((issue) => issue.code.startsWith('pocket') || issue.code.startsWith('button'))).toEqual([])
  })
})

describe('every garment, every size', () => {
  const keys = [...PATTERN_TEMPLATE_KEYS]
  const shorts = patternPresetFor({ templateId: 'trousers', templateVersion: 1, preset: 'shorts' })!.pattern
  const patterns: [string, CanonicalPattern][] = [...keys.map((key): [string, CanonicalPattern] => [key, template(key)]), ['trousers@1#shorts', shorts], ['fixture tee', fixtureTeePattern()]]

  test.each(patterns)('%s grades XS to XXL into valid, sewable patterns', (_key, base) => {
    expect(validateGeometry({ pattern: base })).toEqual([])

    for (const size of FIT_SIZES) {
      const graded = gradePattern({ pattern: base, size })
      expect(schemaProblems(graded), size).toEqual([])
      expect(validateGeometry({ pattern: graded }), size).toEqual([])
      const failing = seamCheck({ pattern: graded, base }).filter((entry) => !entry.ok)
      expect(failing, size).toEqual([])
    }
  })

  test('the worst sew-seam drift across them all is within the rounding of whole millimetres', () => {
    let worst = 0

    for (const [, base] of patterns) {
      for (const size of FIT_SIZES) {
        for (const entry of seamCheck({ pattern: gradePattern({ pattern: base, size }), base })) {
          if (entry.kind === 'sew') {
            worst = Math.max(worst, Math.abs(entry.diffMm) - Math.abs(entry.baseDiffMm))
          }
        }
      }
    }

    expect(worst).toBeLessThan(SEAM_DRIFT.mm)
    expect(worst).toBeLessThan(1.5)
  })
})

describe('seamCheck', () => {
  test('reports each seam, and fails a sew seam pulled out of true', () => {
    const tee = fixtureTeePattern()
    const graded = gradePattern({ pattern: tee, size: 'XL' })
    const report = seamCheck({ pattern: graded, base: tee })
    expect(report.map((entry) => entry.seam)).toEqual(tee.seams.map((seam) => seam.id))
    expect(report.every((entry) => entry.ok)).toBe(true)

    // Raise the front's armpit 30 mm, the back's left where it was.
    const broken = structuredClone(graded)
    at(outlineOf(broken, 'front'), 'armR').y += 30
    const side = seamCheck({ pattern: broken, base: tee }).find((entry) => entry.seam === 'sideL')!
    expect(side.ok).toBe(false)
    expect(side.diffMm).toBeGreaterThan(25)
    // 1 % of a side seam this long is more than 3 mm.
    expect(side.allowedMm).toBeCloseTo(Math.max(side.aMm, side.bMm) * SEAM_DRIFT.fraction, 6)
  })

  test('an ease seam is reported but may differ', () => {
    const tee = fixtureTeePattern()
    const broken = structuredClone(tee)
    at(outlineOf(broken, 'sleeveR'), 'capR').x += 60
    const cap = seamCheck({ pattern: broken, base: tee }).find((entry) => entry.seam === 'capFrontR')!
    expect(cap.kind).toBe('ease')
    expect(Math.abs(cap.diffMm - cap.baseDiffMm)).toBeGreaterThan(10)
    expect(cap.ok).toBe(true)
  })
})

describe("a hood's neck edge, however it's drawn", () => {
  const sew = (pattern: CanonicalPattern, base: CanonicalPattern) => seamCheck({ pattern, base }).filter((entry) => entry.kind === 'sew' && !entry.ok)

  /** The hoodie with its hood edited, every size graded and checked: every sew seam within the sample's own difference. */
  function gradesTrue(edit: (hood: PatternPoint[]) => void) {
    const base = template('hoodie@1')
    edit(outlineOf(base, 'hoodL'))
    expect(validateGeometry({ pattern: base })).toEqual([])

    for (const size of FIT_SIZES) {
      const graded = gradePattern({ pattern: base, size })
      expect(sew(graded, base), size).toEqual([])
      expect(schemaProblems(graded), size).toEqual([])

      // The hood's neck edges grow exactly as their necklines did, give or take whole-millimetre rounding.
      for (const id of ['hoodFrontL', 'hoodBackL', 'hoodFrontR', 'hoodBackR']) {
        const sample = seamLengths({ pattern: base }).find((entry) => entry.seam === id)!
        const now = seamLengths({ pattern: graded }).find((entry) => entry.seam === id)!
        expect(Math.abs(now.diffMm - sample.diffMm), `${id} ${size}`).toBeLessThan(1.5)
      }
    }
  }

  test('the back of the neck edge lifted 12 mm', () => {
    gradesTrue((hood) => {
      at(hood, 'hbB').y += 12
    })
  })

  test('a point on the neck edge lifted 6 mm', () => {
    gradesTrue((hood) => {
      const index = hood.findIndex((point) => point.id === 'hSide')
      hood.splice(index + 1, 0, { id: 'extra', x: hood[index]!.x + 50, y: 6 })
    })
  })

  test('the neck edge curved through the side', () => {
    gradesTrue((hood) => {
      Object.assign(at(hood, 'hSide'), { k: 's', ho: [30, -8], hi: [-30, 8] })
    })
  })

  test('a hood whose halves are drawn apart (one with a cut-out) fits each to its neckline', () => {
    const edited = applyPatternOps({
      pattern: template('hoodie@1'),
      ops: [{ op: 'cutout', piece: 'hoodR', shape: 'keyhole', at: 'centre', dx: 70, dy: -4, wMm: 29, hMm: 65 }],
    })
    expect(edited.ok).toBe(true)
    const base = edited.ok ? edited.pattern : template('hoodie@1')
    expect(base.pieces.find((piece) => piece.id === 'hoodR')!.outline).toBeTruthy()

    for (const size of FIT_SIZES) {
      expect(sew(gradePattern({ pattern: base, size }), base), size).toEqual([])
    }
  })
})

describe('seam partners grade alike', () => {
  test('a front that lost its template ids and roles grades as its back does', () => {
    const base = template('tee-crew-short@7')
    const front = base.pieces.find((piece) => piece.id === 'front')!
    const rename = (id: string) => `p${id}`
    front.outline = front.outline!.map((point) => ({ ...point, id: rename(point.id) }))
    delete front.roles
    base.seams = base.seams.map((seam) => {
      const side = (entry: typeof seam.a) => (entry.piece === 'front' ? { ...entry, from: rename(entry.from), to: rename(entry.to) } : entry)
      return { ...seam, a: side(seam.a), b: side(seam.b) }
    })
    expect(validateGeometry({ pattern: base })).toEqual([])

    for (const size of FIT_SIZES) {
      const graded = gradePattern({ pattern: base, size })
      expect(seamCheck({ pattern: graded, base }).filter((entry) => !entry.ok), size).toEqual([])
      // The front's side point lands where the back's does: one rule for both. (Its handle is its own: the front's armhole scoops deeper.)
      const [front, back] = [at(outlineOf(graded, 'front'), 'parmR')!, at(outlineOf(graded, 'back'), 'armR')!]
      expect([front.x, front.y]).toEqual([back.x, back.y])
    }
  })
})

describe('smooth points stay smooth', () => {
  test('a smooth point split onto a curve keeps its handles in one line in every size', () => {
    const base = template('mixed@1')

    for (const piece of base.pieces) {
      let outline = piece.outline

      if (!outline) {
        continue
      }

      for (let i = outline.length - 1; i >= 0; i -= 1) {
        if (outline[i]!.ho || outline[(i + 1) % outline.length]!.hi) {
          outline = splitEdge({ outline, index: i, t: 0.3, id: `split${i}` })
        }
      }

      piece.outline = outline
    }

    const kink = (point: PatternPoint) => {
      const turn = Math.abs(Math.atan2(-point.hi![1], -point.hi![0]) - Math.atan2(point.ho![1], point.ho![0])) * (180 / Math.PI)
      return Math.min(turn, 360 - turn)
    }
    const smooth = (pattern: CanonicalPattern) => pattern.pieces.flatMap((piece) => (piece.outline ?? []).filter((point) => point.k === 's' && point.hi && point.ho))
    const sample = Math.max(...smooth(base).map(kink))
    expect(smooth(base).length).toBeGreaterThan(4)

    for (const size of FIT_SIZES.filter((entry) => entry !== 'M')) {
      // Whole-millimetre handles can't be exactly in line; the longer one's line, the shorter laid back along it.
      expect(Math.max(...smooth(gradePattern({ pattern: base, size })).map(kink)), size).toBeLessThanOrEqual(Math.max(sample, 6))
    }
  })
})
