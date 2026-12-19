import { checkPattern, seamSides, type CanonicalPattern, type PatternFabric, type PatternPiece, type PatternPoint, type PatternSeam } from '../pattern/pattern-document.ts'
import { bodice, skirt, sleeves, trousers } from '../pattern/families.ts'
import { mirrorOutline } from '../pattern/mirror.ts'
import { patternTemplateFor, templateHasPattern } from '../pattern/templates.ts'
import { type GeometryIssue, describeGeometryIssue, validateGeometry } from '../pattern/validate-geometry.ts'
import { currentTemplateFor, garmentOfTemplate } from '../template-manifest.ts'
import { FIGURE, minHalfWidthAt, regionAt } from './figure.ts'
import { type Pt, type SketchPoint, allCrossings, flattenPath, pathHandles, polylineLength, turnDegrees } from './path.ts'
import { type RefusalMark, type Sketch, type SketchRefusal, refusal, sketchHalves } from './sketch.ts'

/**
 * Sketch to pattern: reads a garment's front outline (`sketch.ts`) as a
 * top, a dress or a skirt, and cuts it into the same pieces, seams and
 * roles the pattern families make (`families.ts`), so the result is an
 * ordinary pattern: the studio drapes it, the pattern editor edits it and
 * the shape ops act on it like any template's.
 *
 * Reading an outline, half by half (the right half, and the left mirrored
 * onto it):
 * - the neck point is its highest point, the neckline everything before it;
 * - the shoulder runs out from there while the outline stays shallow, to
 *   the shoulder point;
 * - a sleeve is an excursion that comes back up: out along the arm, across
 *   the cuff and back up the underarm; the underarm is the top of that climb;
 * - without one, the side seam climbs from the hem while it stays steep and
 *   below the underarm line, and the armhole is what's left above it;
 * - the hem's outer end is the lowest, outermost corner.
 * Where the outline sits on the figure decides the family: up to the
 * shoulders is a top (a dress once the hem is past mid-thigh); starting
 * around the waist is a skirt, or trousers (shorts above the knee) when
 * each half ends at a crotch, well above the hem: out and down the side,
 * across the hem, up the inside leg.
 *
 * Then it makes the outline wearable, saying what it changed: pieces at
 * least a quarter of the body round plus ease, an armhole the arm (or a
 * sleeve cap) fits, a neckline the neck clears, cuffs the arm goes
 * through. The back is the front with a raised neckline; sleeves are the
 * families' set-in sleeve, the cap height from the armhole's depth and the
 * cap width from its length. Pure and deterministic.
 */

export type SketchFamily = 'top-sleeved' | 'top-sleeveless' | 'dress-sleeved' | 'dress-sleeveless' | 'skirt' | 'trousers' | 'shorts'

export const FAMILY_LABELS: Record<SketchFamily, string> = {
  'top-sleeved': 'A top with sleeves',
  'top-sleeveless': 'A sleeveless top',
  'dress-sleeved': 'A dress with sleeves',
  'dress-sleeveless': 'A sleeveless dress',
  skirt: 'A skirt',
  trousers: 'Trousers',
  shorts: 'Shorts',
}

export type SketchPart = 'neckline' | 'shoulder' | 'armhole' | 'sleeve' | 'side seam' | 'hem' | 'waistband' | 'inside leg'

/** A part of the outline and where to label it, in sketch millimetres (right half). */
export type PartLabel = { part: SketchPart; at: Pt }

export type InterpretRefusal = {
  ok: false
  code: SketchRefusal['code'] | 'strapless' | 'too-low' | 'sleeve-unclear' | 'side-unclear' | 'too-narrow' | 'sleeve-too-big' | 'unsewable'
  message: string
  /** Where the problem is, in sketch millimetres on the side of the figure it is on. */
  at?: Pt
  /** What to highlight there (`sketch.ts`). */
  mark?: RefusalMark
}

export type Interpretation =
  | {
      ok: true
      family: SketchFamily
      /** The garment and template it opens on. */
      garmentId: string
      template: { id: string; version: number }
      pattern: CanonicalPattern
      /** What was changed to make it wearable, in plain words. */
      warnings: string[]
      summary: string
      labels: PartLabel[]
    }
  | InterpretRefusal

/**
 * A flat front piece is wider than the garment looks from the front: it
 * wraps round the sides. The drape body's trunk is an ellipse whose quarter
 * girth is about 1.1 times its half width (`figure.ts`), so a drawn half
 * width becomes a piece's half width at that ratio.
 */
export const WRAP = 1.1
/** Ease beyond a quarter of the body's girth, each piece's half. */
const EASE_MM = 12
/** A skirt's waistband sits a little snug, so it stays up. */
const WAIST_EASE_MM = -8
/** The arm's armhole, sleeveless: from the shoulder point down to the underarm. */
const MIN_ARMHOLE_SLEEVELESS = 175
const MIN_ARMHOLE_SLEEVED = 120
/** Half a sleeve's width at the cap: the arm (8.4 cm across) plus ease. */
const MIN_BICEP_HALF = 155
/** Half a cuff's width: round the arm, which is as wide at the wrist as above. */
const MIN_CUFF_HALF = 150
const MAX_SLEEVE_MM = 700
const MIN_NECK_HALF = 72
const BACK_NECK_DIP = 25
const MIN_HEM_Y = 60
/** A hem narrower than this each side of the centre is a line, not a garment. */
const MIN_HEM_HALF = 60
/** A shoulder may reach this far out before the rest is sleeve (a dropped shoulder). */
const SHOULDER_MAX_X = 270
/**
 * A sleeve's underarm sits at least this far above the cuff before it: a
 * short sleeve's notch, which tracing a photo rounds off a little.
 */
const MIN_UNDERARM_RISE = 20
/** Interior points kept per part of a half (neckline, shoulder, armhole, side, hem). */
const RUN_POINTS = 4

const UPPER_TOP_MM = 1340
const LOWER_TOP_MM = 1150
const DRESS_HEM_MM = 700
const CROP_HEM_MM = 980
/** A leg's piece goes half round it: at least half the drape body's leg (5.6 cm radius) round, plus ease. */
const MIN_LEG_WIDTH = Math.ceil(Math.PI * 56) + 12
/** The body's legs part about here: a crotch drawn higher comes down to it. */
const MAX_CROTCH_MM = 760
/** A crotch at least this far above the hem: less, and it's a skirt's hem dipping. */
const MIN_INSEAM_MM = 80
/** A hem above this is shorts. */
const SHORTS_HEM_MM = FIGURE.kneeY + 40

type Half = SketchPoint[]

type UpperMarks = {
  kind: 'upper'
  points: Half
  neckR: number
  shoulder: number
  underarm: number
  hemR: number
  sleeve: { cuffOuter: number; cuffInner: number } | null
}

type LowerMarks = { kind: 'lower'; points: Half; waistR: number; hemR: number }

/** Trousers' half: the waist, the outer and inner corners of the hem, and the crotch (its last point). */
type LegMarks = { kind: 'legs'; points: Half; waistR: number; cuffOuter: number; cuffInner: number }

type Fail = { fail: InterpretRefusal }

function refuse(code: InterpretRefusal['code'], message: string, at?: SketchPoint | Pt, mark?: RefusalMark): Fail {
  const where: Pt | undefined = at ? (Array.isArray(at) ? at : [at.x, at.y]) : undefined
  return { fail: refusal(code, message, where, mark) }
}

/** A half's run of outline from control point `from` to `to`, as drawn (curves flattened). */
function runOf(points: readonly SketchPoint[], from: number, to: number): Pt[] {
  const { points: flat, anchors } = flattenPath({ points, closed: false })
  const a = anchors[Math.max(0, Math.min(from, to))] ?? 0
  const b = anchors[Math.min(points.length - 1, Math.max(from, to))] ?? flat.length - 1
  return flat.slice(a, b + 1)
}

/** Halfway along a run, for its marker and label. */
function middleOf(run: readonly Pt[]): Pt {
  if (run.length < 2) {
    return run[0] ?? [0, 0]
  }

  const total = polylineLength(run)
  let left = total / 2

  for (let i = 1; i < run.length; i += 1) {
    const [x0, y0] = run[i - 1]!
    const [x1, y1] = run[i]!
    const step = Math.hypot(x1 - x0, y1 - y0)

    if (step >= left && step > 0) {
      const t = left / step
      return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]
    }

    left -= step
  }

  return run[run.length - 1]!
}

/** A refusal about a run of a half: marked along it, labelled with the part. */
function refuseRun(code: InterpretRefusal['code'], message: string, run: Pt[], label: string, extra: Omit<RefusalMark, 'span' | 'label'> = {}): Fail {
  return refuse(code, message, middleOf(run), { span: run, label, ...extra })
}

/**
 * The left half is read mirrored onto +x, like the right. A refusal about
 * it goes back to −x, so it marks the side that was drawn (client feedback,
 * 11 Dec: the marker sat on the right when the left had been changed).
 */
function onLeft(fail: InterpretRefusal): InterpretRefusal {
  return mapFail(fail, ([x, y]) => [-x, y])
}

function mapFail(fail: InterpretRefusal, move: (point: Pt) => Pt): InterpretRefusal {
  const { mark } = fail
  return {
    ...fail,
    ...(fail.at ? { at: move(fail.at) } : {}),
    ...(mark
      ? {
          mark: {
            ...mark,
            ...(mark.span ? { span: mark.span.map(move) } : {}),
            ...(mark.crossings ? { crossings: mark.crossings.map(move) } : {}),
            ...(mark.ghost ? { ghost: [move(mark.ghost[0]), move(mark.ghost[1])] as [Pt, Pt] } : {}),
          },
        }
      : {}),
  }
}

const ARM_DROP = 0.42 - 0.08
/** Up the arm, toward the shoulder, on the right half. */
const UP_THE_ARM: Pt = [-Math.sin(ARM_DROP), Math.cos(ARM_DROP)]

function argmax(from: number, to: number, score: (i: number) => number) {
  let best = -1
  let bestScore = -Infinity

  for (let i = from; i <= to; i += 1) {
    const value = score(i)

    if (value > bestScore + 1e-9) {
      best = i
      bestScore = value
    }
  }

  return best
}

function insertAt(points: Half, index: number, point: SketchPoint) {
  points.splice(index, 0, { x: Math.round(point.x), y: Math.round(point.y) })
}

// --- Reading a half ------------------------------------------------------------

function findSleeve(points: Half, neckR: number): { underarm: number; cuffInner: number; cuffOuter: number } | null | Fail {
  const n = points.length
  let underarm = -1
  let bestRise = 0

  for (let i = neckR + 2; i <= n - 2; i += 1) {
    let low = Infinity

    for (let j = neckR + 1; j < i; j += 1) {
      low = Math.min(low, points[j]!.y)
    }

    let below = Infinity

    for (let k = i + 1; k < n; k += 1) {
      below = Math.min(below, points[k]!.y)
    }

    const rise = points[i]!.y - low
    const descent = points[i]!.y - below

    if (rise >= MIN_UNDERARM_RISE && descent >= 100 && points[i]!.y < points[neckR]!.y - 60 && rise > bestRise) {
      underarm = i
      bestRise = rise
    }
  }

  if (underarm < 0) {
    return null
  }

  // Back down the underarm seam while it heads up the arm.
  let cuffInner = underarm

  while (cuffInner - 1 > neckR + 1) {
    const a = points[cuffInner - 1]!
    const b = points[cuffInner]!
    const length = Math.hypot(b.x - a.x, b.y - a.y)

    if (length === 0 || ((b.x - a.x) * UP_THE_ARM[0] + (b.y - a.y) * UP_THE_ARM[1]) / length < Math.cos((50 * Math.PI) / 180)) {
      break
    }

    cuffInner -= 1
  }

  if (cuffInner === underarm) {
    cuffInner = underarm - 1
  }

  // The cuff's outer corner: the sharpest outward turn before it.
  const at = (i: number): Pt => [points[i]!.x, points[i]!.y]
  const sharpest = argmax(neckR + 1, cuffInner - 1, (i) => -turnDegrees(at(i - 1), at(i), at(i + 1)))
  const turn = sharpest > neckR ? -turnDegrees(at(sharpest - 1), at(sharpest), at(sharpest + 1)) : 0
  const cuffOuter = turn >= 25 ? sharpest : cuffInner - 1

  if (cuffOuter <= neckR) {
    return refuseRun(
      'sleeve-unclear',
      'We couldn’t tell where the sleeve ends (marked). Draw the cuff as a straight line across the arm, then back up to the underarm.',
      runOf(points, neckR, underarm),
      'Sleeve',
    )
  }

  return { underarm, cuffInner, cuffOuter }
}

/**
 * The hem from its outer corner to the centre, marked, and the least width
 * it is made into drawn as a dashed line to drag the corner out to: a
 * quarter of the body round there, as a front piece's half (`widen`).
 */
function narrowHem(points: Half, corner: number): Fail {
  const hemY = points[corner]!.y
  const reach = Math.max(MIN_HEM_HALF + 10, Math.ceil(minHalfWidthAt(hemY, EASE_MM) / WRAP))
  return refuseRun(
    'too-narrow',
    'The hem is too narrow to wear (marked). Drag its outer corner out to the dashed line: the body’s width at that height.',
    runOf(points, corner, points.length - 1),
    'Hem',
    { ghost: [[0, hemY], [reach, hemY]] },
  )
}

function readUpper(source: Half): UpperMarks | Fail {
  const points = source.map((point) => ({ ...point }))
  const n = points.length

  if (n < 4) {
    return refuse('too-few-points', 'Add a few more points: neckline, shoulder, armhole, side and hem.', points[n - 1])
  }

  const top = Math.max(...points.slice(1, -1).map((point) => point.y))
  const neckR = points.findIndex((point, index) => index >= 1 && index <= n - 2 && point.y >= top - 2)
  const found = findSleeve(points, neckR)

  if (found && 'fail' in found) {
    return found
  }

  let sleeve = found ? { cuffOuter: found.cuffOuter, cuffInner: found.cuffInner } : null
  let underarm = found ? found.underarm : -1
  const shift = (from: number) => {
    if (sleeve) {
      sleeve = { cuffOuter: sleeve.cuffOuter + (sleeve.cuffOuter >= from ? 1 : 0), cuffInner: sleeve.cuffInner + (sleeve.cuffInner >= from ? 1 : 0) }
    }

    if (underarm >= from) {
      underarm += 1
    }
  }

  // The shoulder: out from the neck point while the outline stays shallow.
  const limit = sleeve ? sleeve.cuffOuter : points.length - 1
  const shallow = (a: SketchPoint, b: SketchPoint) => b.x - a.x > 0 && Math.abs(b.y - a.y) <= Math.tan((40 * Math.PI) / 180) * (b.x - a.x)
  let shoulder = neckR

  while (shoulder + 1 < limit && shallow(points[shoulder]!, points[shoulder + 1]!) && points[shoulder + 1]!.x <= SHOULDER_MAX_X) {
    shoulder += 1
  }

  const next = points[shoulder + 1]!
  const here = points[shoulder]!

  if (shoulder + 1 < points.length && shallow(here, next) && next.x > SHOULDER_MAX_X && here.x < SHOULDER_MAX_X) {
    // A kimono line: the shoulder ends where the sleeve starts, at the arm.
    const t = (SHOULDER_MAX_X - here.x) / (next.x - here.x)
    insertAt(points, shoulder + 1, { x: SHOULDER_MAX_X, y: here.y + (next.y - here.y) * t })
    shift(shoulder + 1)
    shoulder += 1
  } else if (shoulder === neckR) {
    // Straight down from the neck point: a narrow strap.
    const length = Math.hypot(next.x - here.x, next.y - here.y)
    const t = Math.min(0.35, 30 / Math.max(1, length))
    insertAt(points, neckR + 1, { x: here.x + Math.max(25, (next.x - here.x) * t), y: here.y + (next.y - here.y) * t })
    shift(neckR + 1)
    shoulder = neckR + 1
  }

  const last = points.length - 2
  const hemR = argmax((sleeve ? underarm : shoulder) + 1, last, (i) => points[i]!.x - points[i]!.y)

  if (hemR < 0 || points[hemR]!.x < MIN_HEM_HALF) {
    // The hem runs from its outer corner to the centre line: mark that, not the corner (the side's end too).
    const corner = hemR < 0 ? last : hemR
    return narrowHem(points, corner)
  }

  if (!sleeve) {
    // The side seam: up from the hem while it stays steep, to below the underarm line.
    underarm = hemR

    while (underarm - 1 > shoulder) {
      const a = points[underarm - 1]!
      const b = points[underarm]!
      const rise = a.y - b.y

      // Below the waist a side may flare out (a peplum, an A-line); above it, it climbs steeply to the underarm.
      const slope = b.y < FIGURE.waistY + 50 ? 1.5 : 0.7

      if (rise <= 0 || Math.abs(a.x - b.x) > slope * rise || a.y >= FIGURE.underarmY + 60) {
        break
      }

      underarm -= 1
    }

    if (underarm === hemR || points[underarm]!.y - points[hemR]!.y < 40) {
      return refuseRun(
        'side-unclear',
        'We couldn’t find the side seam (marked). Draw the side going nearly straight down from the underarm to the hem.',
        runOf(points, shoulder, hemR),
        'Side seam',
      )
    }
  }

  return { kind: 'upper', points, neckR, shoulder, underarm, hemR, sleeve }
}

function readLower(source: Half): LowerMarks | Fail {
  const points = source.map((point) => ({ ...point }))
  const n = points.length

  if (n < 4) {
    return refuse('too-few-points', 'Add a few more points: waistband, side and hem.', points[n - 1])
  }

  const top = Math.max(...points.map((point) => point.y))
  const waistR = argmax(1, n - 3, (i) => (points[i]!.y >= top - 150 ? points[i]!.x + points[i]!.y : -Infinity))
  const hemR = waistR < 0 ? -1 : argmax(waistR + 1, n - 2, (i) => points[i]!.x - points[i]!.y)

  if (waistR < 0 || hemR < 0) {
    return refuseRun(
      'side-unclear',
      'We couldn’t find the skirt’s side (marked). Draw from the middle of the waist, out to the side, down to the hem and back to the middle.',
      runOf(points, 0, n - 1),
      'Side',
    )
  }

  return { kind: 'lower', points, waistR, hemR }
}

/** Whether a half from the waist ends at a crotch, well above its hem: a leg. */
function isLeg(half: Half) {
  const lowest = Math.min(...half.map((point) => point.y))
  return half[half.length - 1]!.y - lowest >= MIN_INSEAM_MM
}

function readLegs(source: Half): LegMarks | Fail {
  const points = source.map((point) => ({ ...point }))
  const n = points.length

  if (n < 5) {
    return refuse('too-few-points', 'Add a few more points: waistband, side, hem, and up the inside leg to the crotch.', points[n - 1])
  }

  const top = Math.max(...points.map((point) => point.y))
  const waistR = argmax(1, n - 4, (i) => (points[i]!.y >= top - 150 ? points[i]!.x + points[i]!.y : -Infinity))
  const cuffOuter = waistR < 0 ? -1 : argmax(waistR + 1, n - 3, (i) => points[i]!.x - points[i]!.y)
  const cuffInner = cuffOuter < 0 ? -1 : argmax(cuffOuter + 1, n - 2, (i) => -points[i]!.x - points[i]!.y)

  if (waistR < 0 || cuffOuter < 0 || cuffInner < 0) {
    return refuseRun(
      'side-unclear',
      'We couldn’t find the legs (marked). Draw from the middle of the waist, out and down the side, across the hem, then up the inside leg to the crotch.',
      runOf(points, 0, n - 1),
      'Legs',
    )
  }

  return { kind: 'legs', points, waistR, cuffOuter, cuffInner }
}

// --- Making it wearable ------------------------------------------------------

type Notes = {
  widened: Map<string, number>
  armhole: number
  neck: number
  cuff: number
  sleeveLonger: number
  sleeveShorter: number
  hem: number
  legs: number
  crotch: number
}

function newNotes(): Notes {
  return { widened: new Map(), armhole: 0, neck: 0, cuff: 0, sleeveLonger: 0, sleeveShorter: 0, hem: 0, legs: 0, crotch: 0 }
}

function widen(notes: Notes, point: SketchPoint, ease: number) {
  const min = minHalfWidthAt(point.y, ease)

  if (point.x < min) {
    const region = regionAt(point.y)
    notes.widened.set(region, Math.max(notes.widened.get(region) ?? 0, Math.ceil(min - point.x)))
    point.x = Math.ceil(min)
  }
}

/** Drops interior points, the least telling first, until `max` remain. */
function thin(run: SketchPoint[], before: SketchPoint, after: SketchPoint, max: number) {
  const out = [...run]

  while (out.length > max) {
    let worst = 0
    let worstArea = Infinity

    out.forEach((point, index) => {
      const a = out[index - 1] ?? before
      const b = out[index + 1] ?? after
      const area = Math.abs((b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y))

      if (area < worstArea) {
        worst = index
        worstArea = area
      }
    })

    out.splice(worst, 1)
  }

  return out
}

type Named = SketchPoint & { id: string }

/** A half as named points, top to bottom: what a bodice or skirt half is made of. */
type HalfPlan = { points: Named[]; sleeve: { length: number; cuffHalf: number } | null; shoulderY: number; underarmY: number }

function name(run: SketchPoint[], id: (index: number) => string): Named[] {
  return run.map((point, index) => ({ ...point, id: id(index) }))
}

function corner({ x, y }: SketchPoint, id: string): Named {
  return { x, y, id }
}

function upperPlan({ marks, side, notes, lowerUnderarm }: { marks: UpperMarks; side: 'R' | 'L'; notes: Notes; lowerUnderarm: number }): HalfPlan {
  const p = marks.points.map((point) => ({ ...point, x: point.x * WRAP }))
  const neckC = p[0]!
  const neckR = p[marks.neckR]!
  const shoulder = p[marks.shoulder]!
  const underarm = { ...p[marks.underarm]! }
  const hemR = p[marks.hemR]!
  const hemC = p[p.length - 1]!

  if (neckR.x < MIN_NECK_HALF) {
    notes.neck = Math.max(notes.neck, Math.ceil(MIN_NECK_HALF - neckR.x))
    neckR.x = MIN_NECK_HALF
  }

  if (shoulder.x < neckR.x + 25) {
    shoulder.x = neckR.x + 25
  }

  const minDepth = marks.sleeve ? MIN_ARMHOLE_SLEEVED : MIN_ARMHOLE_SLEEVELESS
  const target = Math.min(underarm.y, shoulder.y - minDepth) - lowerUnderarm
  const lowered = Math.max(0, Math.round(underarm.y - target))

  if (lowered > 0) {
    underarm.y -= lowered
    notes.armhole = Math.max(notes.armhole, lowered)
  }

  let side_ = p.slice(marks.underarm + 1, marks.hemR).filter((point) => point.y < underarm.y - 15 && point.y > hemR.y + 5)

  for (const point of [underarm, ...side_, hemR]) {
    widen(notes, point, EASE_MM)
  }

  side_ = thin(side_, underarm, hemR, RUN_POINTS)
  const neck = thin(p.slice(1, marks.neckR), neckC, neckR, RUN_POINTS)
  const shoulderRun = thin(p.slice(marks.neckR + 1, marks.shoulder), neckR, shoulder, RUN_POINTS)
  const hem = thin(p.slice(marks.hemR + 1, -1), hemR, hemC, RUN_POINTS)
  let armhole: SketchPoint[]
  let sleeve: HalfPlan['sleeve'] = null

  if (marks.sleeve) {
    const depth = shoulder.y - underarm.y
    const inset = Math.min(25, Math.max(8, depth * 0.09))
    armhole = [{ x: (shoulder.x + underarm.x) / 2 - inset, y: (shoulder.y + underarm.y) / 2, smooth: true }]
    // Along the drawn sleeve's top, shoulder point to cuff; across the cuff.
    const top = marks.points.slice(marks.shoulder, marks.sleeve.cuffOuter + 1)
    const drawnLength = polylineLength(flattenPath({ points: top, closed: false }).points)
    const outer = marks.points[marks.sleeve.cuffOuter]!
    const inner = marks.points[marks.sleeve.cuffInner]!
    const across = Math.hypot(outer.x - inner.x, outer.y - inner.y)
    // A worn sleeve looks as wide as it is across: round it, π times that.
    const drawnCuff = (Math.PI * across) / 2
    const cuffHalf = Math.max(MIN_CUFF_HALF, drawnCuff)
    notes.cuff = Math.max(notes.cuff, Math.ceil(cuffHalf - drawnCuff))
    const minLength = capHeightFor(depth) + 50
    const length = Math.min(MAX_SLEEVE_MM, Math.max(minLength, drawnLength))
    notes.sleeveLonger = Math.max(notes.sleeveLonger, Math.ceil(length - drawnLength))
    notes.sleeveShorter = Math.max(notes.sleeveShorter, Math.ceil(drawnLength - length))
    sleeve = { length: Math.round(length), cuffHalf: Math.round(cuffHalf) }
  } else {
    armhole = thin(
      p.slice(marks.shoulder + 1, marks.underarm).filter((point) => point.y > underarm.y + 10),
      shoulder,
      underarm,
      RUN_POINTS,
    )
  }

  for (const point of [hemR, ...hem]) {
    if (point.y < MIN_HEM_Y) {
      notes.hem = Math.max(notes.hem, Math.ceil(MIN_HEM_Y - point.y))
      point.y = MIN_HEM_Y
    }
  }

  hemC.y = Math.max(MIN_HEM_Y, hemC.y)

  return {
    points: [
      { ...neckC, x: 0, id: 'neckC' },
      ...name(neck, (i) => `neck${side}${i + 1}`),
      corner(neckR, `neck${side}`),
      ...name(shoulderRun, (i) => `sh${side}m${i + 1}`),
      corner(shoulder, `sh${side}`),
      ...name(armhole, (i) => (i === 0 ? `arm${side}m` : `arm${side}m${i + 1}`)),
      corner(underarm, `arm${side}`),
      ...name(side_, (i) => `side${side}${i + 1}`),
      corner(hemR, `hem${side}`),
      ...name(hem, (i) => `hem${side}${i + 1}`),
      { ...hemC, x: 0, id: 'hemC' },
    ],
    sleeve,
    shoulderY: shoulder.y,
    underarmY: underarm.y,
  }
}

function lowerPlan({ marks, side, notes }: { marks: LowerMarks; side: 'R' | 'L'; notes: Notes }): HalfPlan {
  const p = marks.points.map((point) => ({ ...point, x: point.x * WRAP }))
  const waistR = p[marks.waistR]!
  const hemR = p[marks.hemR]!
  const hemC = p[p.length - 1]!
  let side_ = p.slice(marks.waistR + 1, marks.hemR).filter((point) => point.y < waistR.y - 15 && point.y > hemR.y + 5)
  widen(notes, waistR, WAIST_EASE_MM)

  for (const point of [...side_, hemR]) {
    widen(notes, point, EASE_MM)
  }

  side_ = thin(side_, waistR, hemR, RUN_POINTS)
  const hem = thin(p.slice(marks.hemR + 1, -1), hemR, hemC, RUN_POINTS)

  for (const point of [hemR, ...hem]) {
    if (point.y < MIN_HEM_Y) {
      notes.hem = Math.max(notes.hem, Math.ceil(MIN_HEM_Y - point.y))
      point.y = MIN_HEM_Y
    }
  }

  hemC.y = Math.max(MIN_HEM_Y, hemC.y)

  return {
    points: [
      corner(waistR, `waist${side}`),
      ...name(side_, (i) => `side${side}${i + 1}`),
      corner(hemR, `hem${side}`),
      ...name(hem, (i) => `hem${side}${i + 1}`),
      { ...hemC, x: 0, id: 'hemC' },
    ],
    sleeve: null,
    shoulderY: waistR.y,
    underarmY: waistR.y,
  }
}

/**
 * A trousers half as named points, top to bottom: the waist, down the
 * outside leg, across the hem, up the inside leg to the crotch. A leg is
 * round, so its piece is half round what's drawn across it (π/2 times),
 * and at least half round the body's leg; the outside leg widens toward the
 * hem to make that room.
 */
function legsPlan({ marks, side, notes }: { marks: LegMarks; side: 'R' | 'L'; notes: Notes }): HalfPlan {
  const p = marks.points.map((point) => ({ ...point, x: point.x * WRAP }))
  const last = p.length - 1
  const waistR = p[marks.waistR]!
  const cuffO = p[marks.cuffOuter]!
  const cuffI = p[marks.cuffInner]!
  const crotch = { ...p[last]!, x: 0 }

  if (crotch.y > MAX_CROTCH_MM) {
    notes.crotch = Math.max(notes.crotch, Math.ceil(crotch.y - MAX_CROTCH_MM))
    crotch.y = MAX_CROTCH_MM
  }

  let out = p.slice(marks.waistR + 1, marks.cuffOuter).filter((point) => point.y < waistR.y - 15 && point.y > cuffO.y + 5)
  let hem = p.slice(marks.cuffOuter + 1, marks.cuffInner)
  let inside = p.slice(marks.cuffInner + 1, last).filter((point) => point.y > cuffI.y + 5 && point.y < crotch.y - 5)
  widen(notes, waistR, WAIST_EASE_MM)

  for (const point of out) {
    if (point.y >= crotch.y) {
      widen(notes, point, EASE_MM)
    }
  }

  const drawn = marks.points[marks.cuffOuter]!.x - marks.points[marks.cuffInner]!.x
  const round = (drawn * Math.PI) / 2
  const want = Math.max(MIN_LEG_WIDTH, round)
  notes.legs = Math.max(notes.legs, Math.ceil(MIN_LEG_WIDTH - round))
  const had = cuffO.x - cuffI.x
  const extra = want - had

  if (extra > 0) {
    // Full at the hem, nothing at the crotch, so the hip line stays as drawn.
    const reach = Math.max(1, crotch.y - cuffO.y)

    for (const point of out) {
      point.x += extra * Math.min(1, Math.max(0, (crotch.y - point.y) / reach))
    }

    for (const point of hem) {
      point.x = cuffI.x + ((point.x - cuffI.x) * want) / Math.max(1, had)
    }

    cuffO.x += extra
  }

  for (const point of [cuffO, cuffI, ...hem]) {
    if (point.y < MIN_HEM_Y) {
      notes.hem = Math.max(notes.hem, Math.ceil(MIN_HEM_Y - point.y))
      point.y = MIN_HEM_Y
    }
  }

  out = thin(out, waistR, cuffO, RUN_POINTS)
  hem = thin(hem, cuffO, cuffI, RUN_POINTS)
  inside = thin(inside, cuffI, crotch, RUN_POINTS)

  return {
    points: [
      corner(waistR, `waist${side}`),
      ...name(out, (i) => `out${side}${i + 1}`),
      corner(cuffO, `cuff${side}o`),
      ...name(hem, (i) => `cuff${side}m${i + 1}`),
      corner(cuffI, `cuff${side}i`),
      ...name(inside, (i) => `in${side}${i + 1}`),
      { ...crotch, smooth: false, id: 'crotch' },
    ],
    sleeve: null,
    shoulderY: waistR.y,
    underarmY: crotch.y,
  }
}

function capHeightFor(armholeDepth: number) {
  return Math.round(Math.min(120, Math.max(45, armholeDepth * 0.35)))
}

// --- Pieces ------------------------------------------------------------------

/** Whole millimetres; handles from the points' smoothness, Catmull-Rom. */
function toOutline(points: Named[], baseY: number): PatternPoint[] {
  const handles = pathHandles({ points, closed: true })

  return points.map((point, index) => {
    const out: PatternPoint = { id: point.id, x: Math.round(point.x), y: Math.round(point.y - baseY) }

    if (point.smooth) {
      out.k = 's'
      const { hi, ho } = handles[index]!
      const round = ([x, y]: Pt): [number, number] => [Math.round(x), Math.round(y)]

      if (hi[0] !== 0 || hi[1] !== 0) {
        out.hi = round(hi)
      }

      if (ho[0] !== 0 || ho[1] !== 0) {
        out.ho = round(ho)
      }
    }

    return out
  })
}

/**
 * A piece's outline, counter-clockwise from the hem's middle: up its +x
 * half, over the top and down its −x half. A straight hem loses its middle
 * point, as the families draw it.
 */
function joinHalves(plus: Named[], minus: Named[]): Named[] {
  const right = [...plus].reverse()
  // A bodice's halves share their neckline's middle; a skirt's waist runs straight across.
  const shared = plus[0]!.id === 'neckC' ? 1 : 0
  const left = minus.slice(shared, -1).map((point) => ({ ...point, x: -point.x }))
  const joined = [...right, ...left]
  const hemR = plus.find((point) => point.id === 'hemR')!
  const hemL = minus.find((point) => point.id === 'hemL')!
  const middle = joined[0]!
  const straight =
    plus[plus.length - 2]!.id === 'hemR' &&
    minus[minus.length - 2]!.id === 'hemL' &&
    Math.abs(middle.y - (hemR.y + hemL.y) / 2) <= 3 &&
    !middle.smooth

  return straight ? joined.slice(1) : joined
}

/** The front's neckline raised to a round back neck, between the same two neck points. */
function backNeck(plan: Named[], frontNeckC: Named, otherNeckY: number): Named[] {
  const neckIndex = plan.findIndex((point) => /^neck[RL]$/.test(point.id))
  const neckPoint = plan[neckIndex]!
  const y = Math.max(frontNeckC.y, Math.min(neckPoint.y, otherNeckY) - BACK_NECK_DIP)
  return [{ x: 0, y, id: 'neckC', smooth: true }, ...plan.slice(neckIndex)]
}

function swapSide(id: string) {
  return id.replace(/^(neck|sh|arm|side|hem|waist)([RL])/, (_, part: string, side: string) => `${part}${side === 'R' ? 'L' : 'R'}`)
}

/** The piece seen from its other side, ids following their side: the other armhole, measured as this one. */
function swapped(piece: PatternPiece): PatternPiece {
  return { ...piece, outline: mirrorOutline(piece.outline!).map((point) => ({ ...point, id: swapSide(point.id) })) } as PatternPiece
}

function roleIds(outline: PatternPoint[], test: (id: string) => boolean) {
  return outline.filter((point) => test(point.id)).map((point) => point.id)
}

function hemRole(outline: PatternPoint[]) {
  const hem = roleIds(outline, (id) => /^hem([RL]\d+|C)$/.test(id))
  // The two ends first and last: `flare` moves those.
  const ordered = [...hem].sort((a, b) => outline.find((p) => p.id === a)!.x - outline.find((p) => p.id === b)!.x)
  return ['hemL', ...ordered, 'hemR']
}

function upperRoles(outline: PatternPoint[]): PatternPiece['roles'] {
  return {
    hem: hemRole(outline),
    side: ['hemL', 'hemR', ...roleIds(outline, (id) => /^side[RL]\d+$/.test(id))],
    armhole: ['armR', 'armL'],
    shoulder: ['shR', 'shL'],
    neck: roleIds(outline, (id) => id.startsWith('neck')),
  }
}

function lowerRoles(outline: PatternPoint[]): PatternPiece['roles'] {
  return {
    hem: hemRole(outline),
    side: ['hemL', 'hemR', ...roleIds(outline, (id) => /^side[RL]\d+$/.test(id))],
    waist: ['waistR', 'waistL'],
  }
}

type Host = { garmentId: string; id: string; version: number }

/** Templates a sketch may be redrawn on in place: they have the panels its pieces print on. */
function canCarry(templateId: string, family: SketchFamily) {
  if (family === 'trousers' || family === 'shorts') {
    return templateId === 'trousers'
  }

  if (family.startsWith('dress') || family === 'skirt') {
    return templateId === 'dress'
  }

  // The vest has no sleeve panels.
  return templateId === 'tee-crew-short' || templateId === 'crop' || (templateId === 'vest' && family === 'top-sleeveless')
}

/**
 * The garment a sketch opens on: a T-shirt, crop top or vest for a top, the
 * dress for a dress or skirt. Redrawing a design keeps its own garment when
 * that can carry the sketch, so the design changes in place.
 */
function hostFor(family: SketchFamily, hemY: number, current?: { id: string; version: number }): Host {
  const dressy = family.startsWith('dress') || family === 'skirt'

  if (current && canCarry(current.id, family) && templateHasPattern({ templateId: current.id, templateVersion: current.version })) {
    return { garmentId: garmentOfTemplate({ id: current.id, version: current.version }), id: current.id, version: current.version }
  }

  const legs = family === 'trousers' || family === 'shorts'
  const garment = legs ? 'trousers' : dressy ? 'dress' : family === 'top-sleeveless' ? 'vest' : hemY > CROP_HEM_MM ? 'crop' : 'tee'
  const templateId = garment === 'tee' ? 'tee-crew-short' : garment
  const manifest = currentTemplateFor({ templateId })
  return { garmentId: manifest.garmentId, id: manifest.id, version: manifest.version }
}

/**
 * Lays each piece in its panel's print frame where the template's matching
 * piece lies, top-aligned, as a length preset is (`patternPresetFor`). A
 * piece the template has no match for (a dress's sleeves) sits in its
 * frame's lower corner.
 */
function layInFrames({ pieces, host }: { pieces: PatternPiece[]; host: Host }) {
  const template = patternTemplateFor({ templateId: host.id, templateVersion: host.version })!
  const outlines = new Map(pieces.filter((piece) => piece.outline).map((piece) => [piece.id, piece.outline!]))
  const top = (outline: readonly PatternPoint[]) => Math.max(...outline.map((point) => point.y))

  for (const piece of pieces) {
    const outline = piece.outline ?? mirrorOutline(outlines.get(piece.mirrorOf!) ?? [])
    const match =
      template.pattern.pieces.find((candidate) => candidate.id === piece.id && candidate.panel === piece.panel) ??
      template.pattern.pieces.find((candidate) => candidate.panel === piece.panel && candidate.place.anchor === piece.place.anchor)
    const matchOutline = match ? (match.outline ?? mirrorOutline(template.pattern.pieces.find((candidate) => candidate.id === match.mirrorOf)?.outline ?? [])) : null

    if (match && matchOutline) {
      piece.panelOrigin = [match.panelOrigin[0], Math.round(match.panelOrigin[1] + top(matchOutline) - top(outline))]
      continue
    }

    const frame = template.frames[piece.panel]!
    const half = Math.max(...outline.map((point) => Math.abs(point.x)))
    piece.panelOrigin = [Math.round(frame.width - half - 10), 10]
  }

  return template
}

/** One cm figure for people: "62 cm". */
function cm(mm: number) {
  return `${Math.round(mm / 10)} cm`
}

// --- Putting it together -----------------------------------------------------

/**
 * Garments a redrawn outline keeps the kind of, whatever its length: a top
 * drawn long is a long top, not a dress (client, 18 Dec: a T-shirt drawn
 * to mid-thigh opened as a new dress design and lost its prints); a dress
 * drawn short is a short dress. Only a sketch with no garment yet is told
 * apart by where its hem falls (`DRESS_HEM_MM`).
 */
/** `coat` is the zip jacket. */
const TOP_TEMPLATES: ReadonlySet<string> = new Set(['tee-crew-short', 'crop', 'vest', 'hoodie', 'mixed', 'bomber', 'trucker', 'coat', 'suit', 'tailored'])
const DRESS_TEMPLATES: ReadonlySet<string> = new Set(['dress', 'slip', 'gown'])

/** What the design being redrawn is, for the family: a top, a dress, or neither (none, or a garment the hem doesn't decide). */
export function currentKind(current?: { id: string }): 'top' | 'dress' | null {
  return !current ? null : TOP_TEMPLATES.has(current.id) ? 'top' : DRESS_TEMPLATES.has(current.id) ? 'dress' : null
}

function familyOf({ top, hemY, sleeved, kind = null }: { top: number; hemY: number; sleeved: boolean; kind?: 'top' | 'dress' | null }): SketchFamily | Fail {
  if (top < LOWER_TOP_MM + 1) {
    return top < 820
      ? refuse('too-low', 'This outline starts below the hips (marked). A skirt starts at the waist: draw its waistband up at the dashed waist line.')
      : 'skirt'
  }

  if (top < UPPER_TOP_MM) {
    return refuse(
      'strapless',
      'This outline stops below the shoulders (marked). Strapless garments aren’t supported yet: draw up over the shoulders to the dashed line for a top or dress, or start at the waist for a skirt.',
    )
  }

  const dress = kind ? kind === 'dress' : hemY < DRESS_HEM_MM
  return dress ? (sleeved ? 'dress-sleeved' : 'dress-sleeveless') : sleeved ? 'top-sleeved' : 'top-sleeveless'
}

function labelsFor(marks: UpperMarks | LowerMarks | LegMarks): PartLabel[] {
  const p = marks.points
  const mid = (a: number, b: number): Pt => {
    const from = p[a]!
    const to = p[b]!
    return [Math.round((from.x + to.x) / 2), Math.round((from.y + to.y) / 2)]
  }
  const last = p.length - 1

  if (marks.kind === 'legs') {
    return [
      { part: 'waistband', at: mid(0, marks.waistR) },
      { part: 'side seam', at: mid(marks.waistR, marks.cuffOuter) },
      { part: 'hem', at: mid(marks.cuffOuter, marks.cuffInner) },
      { part: 'inside leg', at: mid(marks.cuffInner, last) },
    ]
  }

  if (marks.kind === 'lower') {
    return [
      { part: 'waistband', at: mid(0, marks.waistR) },
      { part: 'side seam', at: mid(marks.waistR, marks.hemR) },
      { part: 'hem', at: mid(marks.hemR, last) },
    ]
  }

  return [
    { part: 'neckline', at: mid(0, marks.neckR) },
    { part: 'shoulder', at: mid(marks.neckR, marks.shoulder) },
    marks.sleeve
      ? { part: 'sleeve', at: mid(marks.sleeve.cuffOuter, marks.sleeve.cuffInner) }
      : { part: 'armhole', at: mid(marks.shoulder, marks.underarm) },
    { part: 'side seam', at: mid(marks.underarm, marks.hemR) },
    { part: 'hem', at: mid(marks.hemR, last) },
  ]
}

function warningsFrom(notes: Notes, sleeved: boolean): string[] {
  const out: string[] = []
  const regions: Record<string, string> = { chest: 'the chest', waist: 'the waist', hips: 'the hips', legs: 'the hem' }

  for (const region of ['chest', 'waist', 'hips', 'legs']) {
    const mm = notes.widened.get(region)

    if (mm) {
      out.push(`We widened ${regions[region]} by ${mm} mm so it goes round the body.`)
    }
  }

  if (notes.armhole > 0) {
    out.push(
      sleeved
        ? `The armhole was too small for the sleeve, so we deepened it by ${notes.armhole} mm.`
        : `The armhole was too tight for the arm, so we lowered it by ${notes.armhole} mm.`,
    )
  }

  if (notes.neck > 0) {
    out.push(`We widened the neckline by ${notes.neck * 2} mm so it clears the neck.`)
  }

  if (notes.cuff > 0) {
    out.push(`The sleeve was narrower than the arm, so we widened the cuff by ${notes.cuff * 2} mm round.`)
  }

  if (notes.sleeveLonger > 0) {
    out.push(`We lengthened the sleeve by ${notes.sleeveLonger} mm so it has room for its cap.`)
  }

  if (notes.sleeveShorter > 0) {
    out.push(`We shortened the sleeve by ${notes.sleeveShorter} mm: it can reach the wrist at most.`)
  }

  if (notes.hem > 0) {
    out.push(`We raised the hem by ${notes.hem} mm so it clears the floor.`)
  }

  if (notes.legs > 0) {
    out.push(`The legs were narrower than the body’s, so we widened each by ${notes.legs} mm at the hem.`)
  }

  if (notes.crotch > 0) {
    out.push(`We lowered the crotch by ${notes.crotch} mm so it sits below the body.`)
  }

  return out
}

/**
 * A sketch as a pattern on the garment it most resembles, with what was
 * changed to make it wearable; or why it can't be one, in plain words.
 */
export function interpretSketch({
  sketch,
  current,
}: {
  sketch: Sketch
  /** The design's own template, when redrawing one: kept if it can carry the sketch. */
  current?: { id: string; version: number }
}): Interpretation {
  const halves = sketchHalves({ sketch })

  if (!halves.ok) {
    return halves
  }

  const top = Math.max(...[...halves.right, ...halves.left].map((point) => point.y))

  if (top < LOWER_TOP_MM + 1) {
    return lowerPattern({ right: halves.right, left: halves.left, top, mirrored: sketch.mirror, current })
  }

  return upperPattern({ right: halves.right, left: halves.left, top, mirrored: sketch.mirror, current })
}

type Read = { right: Half; left: Half; top: number; mirrored: boolean; current?: { id: string; version: number } }

/**
 * Marks a refusal about where the outline starts (`familyOf`): the top
 * edge on the right half, and the line it should reach as a ghost, the
 * waist for a skirt, the shoulders for a top.
 */
function markTop(fail: InterpretRefusal, right: Half): InterpretRefusal {
  if (fail.code !== 'too-low' && fail.code !== 'strapless') {
    return fail
  }

  const top = right.reduce((best, point, index) => (point.y > right[best]!.y ? index : best), 0)
  const run = runOf(right, 0, Math.min(right.length - 1, Math.max(1, top + 1)))
  const reachY = fail.code === 'too-low' ? FIGURE.waistY : FIGURE.shoulderY
  const reachX = fail.code === 'too-low' ? Math.max(200, ...right.map((point) => point.x)) : FIGURE.shoulderX
  const mark: RefusalMark = { span: run, label: fail.code === 'too-low' ? 'Waistband' : 'Top edge', ghost: [[0, reachY], [reachX, reachY]] }
  return { ...fail, at: [Math.round(middleOf(run)[0]), Math.round(middleOf(run)[1])], mark: refusal(fail.code, fail.message, undefined, mark).mark! }
}

function upperPattern({ right, left, top, mirrored, current }: Read): Interpretation {
  const early = familyOf({ top, hemY: 0, sleeved: false })

  if (typeof early !== 'string') {
    return markTop(early.fail, right)
  }

  const readRight = readUpper(right)

  if ('fail' in readRight) {
    return readRight.fail
  }

  const readLeft = mirrored ? readRight : readUpper(left)

  if ('fail' in readLeft) {
    return onLeft(readLeft.fail)
  }

  // Garments hang from the shoulders: the higher shoulder point goes to the figure's.
  const lift = FIGURE.shoulderY - Math.max(readRight.points[readRight.shoulder]!.y, readLeft.points[readLeft.shoulder]!.y)
  const lifted = (marks: UpperMarks): UpperMarks => ({ ...marks, points: marks.points.map((point) => ({ ...point, y: point.y + lift })) })
  const marksR = lifted(readRight)
  const marksL = mirrored ? marksR : lifted(readLeft)
  const hemY = Math.min(...[...marksR.points, ...marksL.points].map((point) => point.y))
  const family = familyOf({ top: top + lift, hemY, sleeved: Boolean(marksR.sleeve || marksL.sleeve), kind: currentKind(current) })

  if (typeof family !== 'string') {
    return markTop(family.fail, right)
  }

  const host = hostFor(family, hemY, current)
  const fabric: PatternFabric = family.startsWith('dress') ? 'woven' : 'jersey'
  /** A run of a lifted half, back where it was drawn, on its side. */
  const drawn = (marks: UpperMarks, side: 'R' | 'L', from: number, to: number): Pt[] =>
    runOf(marks.points, from, to).map(([x, y]) => [side === 'L' && !mirrored ? -x : x, y - lift] as Pt)
  // Deepen an armhole until its sleeve's cap fits round the arm.
  let deeper = { R: 0, L: 0 }

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const notes = newNotes()
    const planR = upperPlan({ marks: marksR, side: 'R', notes, lowerUnderarm: deeper.R })
    const planL = upperPlan({ marks: marksL, side: 'L', notes, lowerUnderarm: deeper.L })

    for (const [plan, marks, side] of [
      [planR, marksR, 'R'],
      [planL, marksL, 'L'],
    ] as const) {
      const hem = plan.points.find((point) => /^hem[RL]$/.test(point.id))!

      if (plan.underarmY < hem.y + 60) {
        return refuseRun(
          'sleeve-too-big',
          'The armhole would reach the hem (marked): the garment is too short below the underarm. Draw the underarm higher, or the hem lower.',
          drawn(marks, side, marks.underarm, marks.hemR),
          'Underarm',
        ).fail
      }
    }

    const built = buildUpper({ planR, planL, mirrored, host, fabric })
    const short = (['R', 'L'] as const).map((side) => built.capHalf[side] !== null && built.capHalf[side]! < MIN_BICEP_HALF)

    if (short[0] || short[1]) {
      deeper = {
        R: deeper.R + (short[0] ? Math.ceil(MIN_BICEP_HALF - built.capHalf.R!) + 4 : 0),
        L: deeper.L + (short[1] ? Math.ceil(MIN_BICEP_HALF - built.capHalf.L!) + 4 : 0),
      }
      continue
    }

    notes.armhole = Math.max(notes.armhole, deeper.R, deeper.L)
    const sleeved = family.endsWith('sleeved') && !family.endsWith('sleeveless')
    const length = FIGURE.shoulderY - hemY
    const sleeve = planR.sleeve ?? planL.sleeve
    const garment = host.garmentId === 'tee' ? 'T-shirt' : host.garmentId === 'crop' ? 'crop top' : host.garmentId
    const summary = `${FAMILY_LABELS[family]}, ${cm(length)} from shoulder to hem${sleeved && sleeve ? `, with ${cm(sleeve.length)} sleeves` : ''}. It opens as a ${garment} you can design like any other.`
    return finish({
      pattern: built.pattern,
      host,
      family,
      warnings: warningsFrom(notes, sleeved),
      summary,
      labels: labelsFor(readRight),
      locate: partLocator({ right: labelsFor(readRight), left: labelsFor(readLeft), mirrored }),
    })
  }

  return refuseRun(
    'sleeve-too-big',
    'We couldn’t fit a sleeve into this armhole (marked). Make the body wider at the underarm, or the armhole deeper, or the sleeve shorter.',
    drawn(marksR, 'R', marksR.shoulder, marksR.underarm),
    'Armhole',
  ).fail
}

function buildUpper({ planR, planL, mirrored, host, fabric }: { planR: HalfPlan; planL: HalfPlan; mirrored: boolean; host: Host; fabric: PatternFabric }) {
  const all = [...planR.points, ...planL.points]
  const baseY = Math.floor(Math.min(...all.map((point) => point.y)))
  const front = joinHalves(planR.points, planL.points)
  const frontNeckC = planR.points[0]!
  const neckY = (plan: HalfPlan) => plan.points.find((point) => /^neck[RL]$/.test(point.id))!.y
  // The back seen from outside: its +x half is the wearer's right, the sketch's left.
  const back = joinHalves(
    backNeck(rename(planL.points, 'R'), frontNeckC, neckY(planR)),
    backNeck(rename(planR.points, 'L'), frontNeckC, neckY(planL)),
  )
  const frontOutline = toOutline(front, baseY)
  const backOutline = toOutline(back, baseY)
  const at = (id: string) => frontOutline.find((point) => point.id === id)!
  // The family's bodice for its pieces, seams and labels; the sketch's outlines in place of its own.
  const body = bodice({
    spec: {
      hemHalf: at('hemR').x,
      armpitHalf: at('armR').x,
      armpitY: at('armR').y,
      shoulderHalf: at('shR').x,
      shoulderY: at('shR').y,
      neckHalf: at('neckR').x,
      neckY: at('neckR').y,
      frontNeckDip: at('neckR').y - at('neckC').y,
      backNeckDip: BACK_NECK_DIP,
      neck: 'round',
      armholeIn: 15,
    },
    fabric,
  })
  const [frontPiece, backPiece] = body.pieces as [PatternPiece, PatternPiece]
  // The shoulder line (lifted onto the figure's) sits on the drape body's shoulders.
  const offset: [number, number, number] = [0, Math.round(baseY - FIGURE.shoulderY), 100]

  for (const [piece, outline] of [
    [frontPiece, frontOutline],
    [backPiece, backOutline],
  ] as const) {
    Object.assign(piece, { outline, roles: upperRoles(outline), place: { ...piece.place, offset } })
  }

  const pieces: PatternPiece[] = [frontPiece, backPiece]
  const seams: PatternSeam[] = [...body.seams]
  const capHalf: { R: number | null; L: number | null } = { R: null, L: null }
  const capSpec = (plan: HalfPlan) => ({ length: plan.sleeve!.length, cuffHalf: plan.sleeve!.cuffHalf, capHeight: capHeightFor(plan.shoulderY - plan.underarmY) })

  if (planR.sleeve || planL.sleeve) {
    // The sketch's right half is the front's +x: the wearer's left arm.
    const forLeftArm = planR.sleeve ? sleeves({ spec: capSpec(planR), front: frontPiece, back: backPiece, fabric }) : null
    const forRightArm = planL.sleeve ? sleeves({ spec: capSpec(planL), front: swapped(frontPiece), back: swapped(backPiece), fabric }) : null
    const symmetric = mirrored && forLeftArm && forRightArm
    const template = (forLeftArm ?? forRightArm)!
    const [right, left] = template.pieces as [PatternPiece, PatternPiece]
    const sleevePanels = host.garmentId === 'dress' ? { right: 'front', left: 'front' } : { right: right.panel, left: left.panel }

    if (symmetric) {
      pieces.push({ ...right, panel: sleevePanels.right }, { ...left, panel: sleevePanels.left })
      seams.push(...template.seams)
      capHalf.R = capHalf.L = capOf(right.outline!)
    } else {
      const keep = new Set<string>()

      if (forRightArm) {
        const outline = forRightArm.pieces[0]!.outline!
        pieces.push({ ...right, panel: sleevePanels.right, outline } as PatternPiece)
        keep.add('sleeveR')
        capHalf.L = capOf(outline)
      }

      if (forLeftArm) {
        const { mirrorOf: _mirror, ...rest } = left
        const outline = mirrorOutline(forLeftArm.pieces[0]!.outline!)
        pieces.push({ ...rest, panel: sleevePanels.left, outline } as PatternPiece)
        keep.add('sleeveL')
        capHalf.R = capOf(outline)
      }

      seams.push(...template.seams.filter((seam) => keep.has(seam.a.piece) || keep.has(seam.b.piece)))
    }
  }

  return { pattern: { pieces, seams }, capHalf }
}

function capOf(outline: readonly PatternPoint[]) {
  return Math.abs(outline.find((point) => point.id === 'capR')!.x)
}

/** A half's point ids for the other side of the piece (the back's halves swap). */
function rename(points: Named[], side: 'R' | 'L'): Named[] {
  return points.map((point) => ({ ...point, id: point.id.replace(/^(neck|sh|arm|side|hem|waist)([RL])/, `$1${side}`) }))
}

function lowerPattern({ right, left, top, mirrored, current }: Read): Interpretation {
  const family = familyOf({ top, hemY: 0, sleeved: false })

  if (typeof family !== 'string') {
    return markTop(family.fail, right)
  }

  const legged = [isLeg(right), isLeg(left)]

  if (legged[0] || legged[1]) {
    if (!(legged[0] && legged[1])) {
      // Mark the side drawn as a leg: its inside leg, up to the crotch.
      const leg = legged[0] ? right : left
      const low = leg.reduce((best, point, index) => (point.y < leg[best]!.y ? index : best), 0)
      const fail = refuseRun(
        'side-unclear',
        'This side reads as a leg (marked) and the other as a skirt. Draw both sides up the inside leg to the crotch for trousers, or neither for a skirt.',
        runOf(leg, low, leg.length - 1),
        'Inside leg',
      ).fail
      return legged[0] ? fail : onLeft(fail)
    }

    return legsPattern({ right, left, mirrored, current })
  }

  const readRight = readLower(right)

  if ('fail' in readRight) {
    return readRight.fail
  }

  const readLeft = mirrored ? readRight : readLower(left)

  if ('fail' in readLeft) {
    return onLeft(readLeft.fail)
  }

  const notes = newNotes()
  const planR = lowerPlan({ marks: readRight, side: 'R', notes })
  const planL = lowerPlan({ marks: readLeft, side: 'L', notes })
  const all = [...planR.points, ...planL.points]
  const baseY = Math.floor(Math.min(...all.map((point) => point.y)))
  const waistY = Math.max(planR.shoulderY, planL.shoulderY)
  const front = toOutline(joinHalves(planR.points, planL.points), baseY)
  const back = toOutline(joinHalves(rename(planL.points, 'R'), rename(planR.points, 'L')), baseY)
  const at = (id: string) => front.find((point) => point.id === id)!
  const host = hostFor('skirt', baseY, current)
  const parts = skirt({
    spec: {
      length: waistY - baseY,
      waistHalf: at('waistR').x,
      hipHalf: at('hemR').x,
      hipY: Math.round((waistY - baseY) / 2),
      hemHalf: at('hemR').x,
      waistAt: waistY / 1000,
    },
    fabric: 'woven',
  })
  const offset: [number, number, number] = [0, Math.round(baseY - 920), 110]
  const [frontPiece, backPiece] = parts.pieces as [PatternPiece, PatternPiece]

  for (const [piece, outline] of [
    [frontPiece, front],
    [backPiece, back],
  ] as const) {
    Object.assign(piece, { outline, roles: lowerRoles(outline), place: { ...piece.place, offset } })
  }

  return finish({
    pattern: { pieces: [frontPiece, backPiece], seams: parts.seams },
    host,
    family,
    warnings: warningsFrom(notes, false),
    summary: `${FAMILY_LABELS.skirt}, ${cm(waistY - baseY)} from waist to hem. It opens on the dress, so you can design it like any other garment.`,
    labels: labelsFor(readRight),
    locate: partLocator({ right: labelsFor(readRight), left: labelsFor(readLeft), mirrored }),
  })
}

/** A legs half's ids for the other side of the piece. */
function renameLegs(points: Named[], side: 'R' | 'L'): Named[] {
  return points.map((point) => ({ ...point, id: point.id.replace(/^(waist|out|cuff|in)([RL])/, `$1${side}`) }))
}

/** Front and back, each across both legs, counter-clockwise from the crotch: down the +x inside leg, up its outside, over the waist and down the −x side. */
function joinLegs(plus: Named[], minus: Named[]): Named[] {
  return [...[...plus].reverse(), ...minus.slice(0, -1).map((point) => ({ ...point, x: -point.x }))]
}

function legRoles(outline: PatternPoint[]): PatternPiece['roles'] {
  const ids = (side: 'R' | 'L') => {
    const mids = roleIds(outline, (id) => new RegExp(`^cuff${side}m\\d+$`).test(id))
    // In outline order, so the hem's two ends are the outer corners (`flare` moves those).
    return side === 'L' ? ['cuffLo', ...mids, 'cuffLi'] : ['cuffRi', ...mids, 'cuffRo']
  }

  return { hem: [...ids('L'), ...ids('R')], waist: ['waistR', 'waistL'] }
}

function legsPattern({ right, left, mirrored, current }: Omit<Read, 'top'>): Interpretation {
  const readRight = readLegs(right)

  if ('fail' in readRight) {
    return readRight.fail
  }

  const readLeft = mirrored ? readRight : readLegs(left)

  if ('fail' in readLeft) {
    return onLeft(readLeft.fail)
  }

  const notes = newNotes()
  const planR = legsPlan({ marks: readRight, side: 'R', notes })
  const planL = legsPlan({ marks: readLeft, side: 'L', notes })
  const all = [...planR.points, ...planL.points]
  const baseY = Math.floor(Math.min(...all.map((point) => point.y)))
  const waistY = Math.max(planR.shoulderY, planL.shoulderY)
  const crotchY = Math.min(planR.underarmY, planL.underarmY)

  if (crotchY - baseY < MIN_INSEAM_MM) {
    // The shorter leg: its inside leg, from the hem up to the crotch.
    const [marks, flip] = planR.underarmY - baseY <= planL.underarmY - baseY || mirrored ? [readRight, false] : [readLeft, true]
    const run = runOf(marks.points, marks.cuffInner, marks.points.length - 1)
    const fail = refuseRun(
      'too-narrow',
      `The legs are too short to wear (marked): the inside leg needs at least ${cm(MIN_INSEAM_MM)} below the crotch. Draw the hem further down.`,
      run,
      'Inside leg',
    ).fail
    return flip ? onLeft(fail) : fail
  }

  const front = toOutline(joinLegs(planR.points, planL.points), baseY)
  const back = toOutline(joinLegs(renameLegs(planL.points, 'R'), renameLegs(planR.points, 'L')), baseY)
  const at = (id: string) => front.find((point) => point.id === id)!
  const family: SketchFamily = baseY > SHORTS_HEM_MM ? 'shorts' : 'trousers'
  const host = hostFor(family, baseY, current)
  const parts = trousers({
    spec: {
      length: waistY - baseY,
      waistHalf: at('waistR').x,
      hipHalf: Math.max(...front.map((point) => point.x)),
      hipY: Math.round((waistY + crotchY) / 2 - baseY),
      crotchY: crotchY - baseY,
      cuffOuter: at('cuffRo').x,
      cuffInner: at('cuffRi').x,
      waistAt: waistY / 1000,
    },
    fabric: 'woven',
  })
  const offset: [number, number, number] = [0, Math.round(baseY - 920), 110]
  const [frontPiece, backPiece] = parts.pieces as [PatternPiece, PatternPiece]

  for (const [piece, outline] of [
    [frontPiece, front],
    [backPiece, back],
  ] as const) {
    Object.assign(piece, { outline, roles: legRoles(outline), place: { ...piece.place, offset } })
  }

  const garment = family === 'shorts' ? 'shorts' : 'trousers'
  return finish({
    pattern: { pieces: [frontPiece, backPiece], seams: parts.seams },
    host,
    family,
    warnings: warningsFrom(notes, false),
    summary: `${FAMILY_LABELS[family]}, ${cm(waistY - baseY)} from waist to hem. ${garment === 'shorts' ? 'They open as shorts' : 'They open as trousers'} you can design like any other garment.`,
    labels: labelsFor(readRight),
    locate: partLocator({ right: labelsFor(readRight), left: labelsFor(readLeft), mirrored }),
  })
}

/** The outline point a pattern problem is at: a sharp corner's own, or the one nearest where a piece crosses itself. */
function issuePoint(issue: GeometryIssue, pieces: readonly PatternPiece[]): string | undefined {
  if (issue.code === 'sharp-corner') {
    return issue.point
  }

  if (issue.code !== 'crosses-itself') {
    return undefined
  }

  const piece = pieces.find((entry) => entry.id === issue.piece)
  const outline = piece?.outline ?? (piece?.mirrorOf ? mirrorOutline(pieces.find((entry) => entry.id === piece.mirrorOf)?.outline ?? []) : [])
  const corners = outline.map((point) => [point.x, point.y] as Pt)
  const hit = allCrossings(corners)[0]

  if (hit) {
    return outline.reduce((best, point) =>
      Math.hypot(point.x - hit.at[0], point.y - hit.at[1]) < Math.hypot(best.x - hit.at[0], best.y - hit.at[1]) ? point : best,
    ).id
  }

  // The crossing is in a curve between points: the tightest turn is where it folds over.
  const n = corners.length
  const turn = (i: number) => Math.abs(turnDegrees(corners[(i - 1 + n) % n]!, corners[i]!, corners[(i + 1) % n]!))
  return outline[argmax(0, n - 1, turn)]?.id
}

/** Where a pattern problem is on the drawing: the part's label place, on its side, and the piece named as the drawing shows it. */
type Located = { part: { label: string; at: Pt }; pieceName?: string }
type Locator = (piece: string, point?: string) => Located | null

const PART_OF_ID: Record<string, SketchPart> = {
  neck: 'neckline',
  sh: 'shoulder',
  arm: 'armhole',
  side: 'side seam',
  hem: 'hem',
  waist: 'waistband',
  out: 'side seam',
  cuff: 'hem',
  in: 'inside leg',
}

/**
 * Finds a pattern problem on the drawing. A front's R points come from the
 * sketch's right half; a back's from its left (seen from outside, the back
 * is turned round); a sleeve for the wearer's left arm ('sleeveL') is the
 * one drawn on the right. Mirrored, every part is the drawn right half's.
 */
function partLocator({ right, left, mirrored }: { right: PartLabel[]; left: PartLabel[]; mirrored: boolean }): Locator {
  const leftDrawn = left.map((label) => ({ ...label, at: [-label.at[0], label.at[1]] as Pt }))
  const find = (part: SketchPart | 'sleeve-or-armhole', onRight: boolean) => {
    const labels = mirrored || onRight ? right : leftDrawn
    const wanted = part === 'sleeve-or-armhole' ? ['sleeve', 'armhole'] : part === 'armhole' ? ['armhole', 'sleeve'] : [part]
    return wanted.map((name) => labels.find((label) => label.part === name)).find(Boolean) ?? null
  }
  const sideName = (onRight: boolean) => (mirrored ? '' : onRight ? ' on the right of the drawing' : ' on the left of the drawing')
  const named = (found: PartLabel | null) => (found ? { label: found.part.charAt(0).toUpperCase() + found.part.slice(1), at: found.at } : null)

  return (piece, pointId) => {
    if (piece === 'sleeveL' || piece === 'sleeveR') {
      const onRight = piece === 'sleeveL'
      const part = named(find('sleeve-or-armhole', onRight))
      return part ? { part, pieceName: `The sleeve${sideName(onRight)}` } : null
    }

    if (pointId === 'crotch') {
      const found = named(find('inside leg', true))
      return found ? { part: found } : null
    }

    // neckR, sideR2, hemRm1, cuffRo, inL3, hemC…
    const point = pointId ? /^([a-z]+?)([RLC])(?:[a-z]?\d*)$/.exec(pointId) : null
    const isBack = /back/i.test(piece)
    const part = point ? PART_OF_ID[point[1]!] : undefined

    if (!part) {
      return null
    }

    // A back's R is the sketch's left; a centre point is on the right half's run.
    const onRight = point![2] === 'C' || (point![2] === 'R') !== isBack
    const found = named(find(part, onRight))
    return found ? { part: found } : null
  }
}

/** A hem end within this many degrees of square to its seam is left as drawn. */
const HEM_SQUARE_TOLERANCE_DEGREES = 3

/**
 * How much of the turn a hem is trued by (`trueHems`). A panel's seams don't
 * hang quite upright on the body: they keep some of their flare. Measured on
 * the starters, the drop at the seam went by 0.4–0.7 of the full turn
 * (skirt, dress, either drape body); 0.6 leaves every starter's hem within
 * 1 cm of level at its seams.
 */
const HEM_TRUE_SHARE = 0.6

/**
 * Trues each hem to the seams it runs between, as a pattern cutter does a
 * flared one. A panel hangs with its seams near upright, so it turns: a
 * flared skirt's or dress's about the point its two seams meet carried on
 * up, a splayed shorts leg about its own axis. A hem drawn level across it
 * then slopes down to the seam, and two panels sewn there drop to a point,
 * a V well below the rest of the hem (14 Dec: 4–5 cm on the flared skirt,
 * 6 cm at the shorts' outseam). Trued, the hem turns back by
 * `HEM_TRUE_SHARE` of that: on a flare towards an arc about the apex, each
 * point as far from it as it's drawn below it; on a leg square to the
 * leg's axis, its low end brought up. Its ends move along their seams,
 * only ever up (both sides of a seam alike, so it still sews). A hem within
 * `HEM_SQUARE_TOLERANCE_DEGREES` of square to its seams (a boxy tee's) is
 * left as drawn; so are sleeve cuffs, which come from the drafted sleeve.
 * Point ids stay, so seams, frames and labels hold.
 */
export function trueHems({ pieces, seams }: { pieces: readonly PatternPiece[]; seams: readonly PatternSeam[] }): PatternPiece[] {
  // Every seam end on each piece: the points a seam runs from or to.
  const seamEnds = new Map<string, Set<string>>()

  for (const seam of seams) {
    for (const { side } of seamSides(seam)) {
      const ends = seamEnds.get(side.piece) ?? new Set<string>()
      ends.add(side.from).add(side.to)
      seamEnds.set(side.piece, ends)
    }
  }

  return pieces.map((piece) => {
    const hem = new Set(piece.roles?.hem ?? [])
    const ends = seamEnds.get(piece.id)

    if (!piece.outline || hem.size === 0 || !ends) {
      return piece
    }

    const drawn = piece.outline
    const outline = drawn.map((point) => ({ ...point }))
    const n = drawn.length
    const at = (index: number) => (index + n) % n
    const isEnd = (index: number) => hem.has(drawn[index]!.id) && ends.has(drawn[index]!.id)

    for (let first = 0; first < n; first += 1) {
      // A hem run: from a seam end along hem points to the next seam end.
      if (!isEnd(first) || !hem.has(drawn[at(first + 1)]!.id)) {
        continue
      }

      const run = [first]

      while (run.length < n && !isEnd(at(run.at(-1)! + 1)) && hem.has(drawn[at(run.at(-1)! + 1)]!.id)) {
        run.push(at(run.at(-1)! + 1))
      }

      const last = at(run.at(-1)! + 1)

      if (!isEnd(last)) {
        continue
      }

      run.push(last)
      const trued = trueRun({ drawn, run, before: drawn[at(first - 1)]!, after: drawn[at(last + 1)]! })

      for (const [index, point] of trued) {
        outline[index] = point
      }
    }

    return { ...piece, outline } as PatternPiece
  })
}

/**
 * The hems as they were drawn, from trued ones (`trueHems`): what reading a
 * pattern back into a sketch starts from, so drawing it again trues it once,
 * not twice. Truing moves each hem point a little along a fixed line, so a
 * few rounds of correcting a guess by what truing makes of it find it.
 */
export function untrueHems({ pieces, seams }: { pieces: readonly PatternPiece[]; seams: readonly PatternSeam[] }): PatternPiece[] {
  let guess = pieces.map((piece) => (piece.outline ? ({ ...piece, outline: piece.outline.map((point) => ({ ...point })) } as PatternPiece) : piece))

  for (let round = 0; round < 12; round += 1) {
    const trued = trueHems({ pieces: guess, seams })
    let moved = false
    guess = guess.map((piece, i) => {
      const want = pieces[i]!.outline
      const got = trued[i]!.outline

      if (!piece.outline || !want || !got) {
        return piece
      }

      const outline = piece.outline.map((point, j) => {
        const [dx, dy] = [want[j]!.x - got[j]!.x, want[j]!.y - got[j]!.y]
        moved ||= dx !== 0 || dy !== 0
        return dx === 0 && dy === 0 ? point : { ...point, x: point.x + dx, y: point.y + dy }
      })
      return { ...piece, outline } as PatternPiece
    })

    if (!moved) {
      break
    }
  }

  return guess
}

/** One hem run trued (`trueHems`): each changed point by its index, or nothing when the run is square enough. */
function trueRun({ drawn, run, before, after }: { drawn: readonly PatternPoint[]; run: number[]; before: PatternPoint; after: PatternPoint }): [number, PatternPoint][] {
  const start = drawn[run[0]!]!
  const end = drawn[run.at(-1)!]!
  // Each seam's direction up from the hem: its handle at the hem, else its chord.
  const up = (corner: PatternPoint, handle: readonly [number, number] | undefined, toward: PatternPoint) => {
    const [x, y] = handle ?? [toward.x - corner.x, toward.y - corner.y]
    const length = Math.hypot(x, y) || 1
    return [x / length, y / length] as const
  }
  const [ax, ay] = up(start, start.hi, before)
  const [bx, by] = up(end, end.ho, after)
  const square = (corner: PatternPoint, [ux, uy]: readonly [number, number], next: PatternPoint) => {
    const hx = next.x - corner.x
    const hy = next.y - corner.y
    const cos = (ux * hx + uy * hy) / (Math.hypot(hx, hy) || 1)
    return Math.abs((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI - 90) <= HEM_SQUARE_TOLERANCE_DEGREES
  }

  if (square(start, [ax, ay], drawn[run[1]!]!) && square(end, [bx, by], drawn[run.at(-2)!]!)) {
    return []
  }

  const points = run.map((index) => drawn[index]!)
  // Where the two seams meet carried on up: start + t·a = end + s·b.
  const det = ax * -by - ay * -bx
  const dx = end.x - start.x
  const dy = end.y - start.y
  const t = Math.abs(det) < 1e-6 ? -1 : (dx * -by - dy * -bx) / det
  const s = Math.abs(det) < 1e-6 ? -1 : (ax * dy - ay * dx) / det
  const apex = { x: start.x + ax * t, y: start.y + ay * t }
  let target: { x: number; y: number }[]

  if (t > 0 && s > 0 && points.every((point) => point.y < apex.y)) {
    // A flare: each point as far from the apex as it's drawn below it, on its own line from it.
    target = points.map((point) => {
      const k = (apex.y - point.y) / (Math.hypot(point.x - apex.x, point.y - apex.y) || 1)
      return { x: apex.x + (point.x - apex.x) * k, y: apex.y + (point.y - apex.y) * k }
    })
  } else {
    // A leg: square across its axis (between its seams' directions).
    const axisLength = Math.hypot(ax + bx, ay + by)

    if (axisLength < 1e-6) {
      return []
    }

    const [ux, uy] = [(ax + bx) / axisLength, (ay + by) / axisLength]
    const along = dx * ux + dy * uy
    // How far each end moves up its own seam so the two sit level across the axis.
    const level = [along / 2 / (ax * ux + ay * uy), -along / 2 / (bx * ux + by * uy)] as const
    // Only up: the end that hangs low comes up its seam, the other stays, so
    // no seam gets longer (lengthening the inseam twisted a shorts leg round).
    const lift = [level[0] - Math.min(...level), level[1] - Math.min(...level)]
    const across = (point: PatternPoint) => {
      const width = dx * -uy + dy * ux
      return width === 0 ? 0 : ((point.x - start.x) * -uy + (point.y - start.y) * ux) / width
    }
    target = points.map((point) => {
      const k = Math.max(0, Math.min(1, across(point)))
      return { x: point.x + (1 - k) * ax * lift[0]! + k * bx * lift[1]!, y: point.y + (1 - k) * ay * lift[0]! + k * by * lift[1]! }
    })
  }

  return points.map((point, k) => [
    run[k]!,
    { ...point, x: Math.round(point.x + (target[k]!.x - point.x) * HEM_TRUE_SHARE), y: Math.round(point.y + (target[k]!.y - point.y) * HEM_TRUE_SHARE) },
  ])
}

function finish({
  pattern: { pieces: drawn, seams },
  host,
  family,
  warnings,
  summary,
  labels,
  locate,
}: {
  pattern: { pieces: PatternPiece[]; seams: PatternSeam[] }
  host: Host
  family: SketchFamily
  warnings: string[]
  summary: string
  labels: PartLabel[]
  locate: Locator
}): Interpretation {
  // Trued only where that leaves a sewable outline (a hem traced from a
  // photo can zigzag): otherwise as drawn, so the drawing's own faults are
  // the ones reported.
  const trued = trueHems({ pieces: drawn, seams })
  const pieces = trued === drawn || validateGeometry({ pattern: { v: 1, basis: { templateId: host.id, templateVersion: host.version, patternVersion: 1 }, pieces: trued, seams } }).length === 0 ? trued : drawn
  const template = layInFrames({ pieces, host })
  const pattern: CanonicalPattern = {
    v: 1,
    basis: { templateId: host.id, templateVersion: host.version, patternVersion: template.pattern.basis.patternVersion },
    pieces,
    seams,
  }
  const panels = Object.keys(currentTemplateFor({ templateId: host.id }).regions)
  const shapeIssues: string[] = []
  checkPattern({ value: pattern, path: '$.pattern', panels, templateId: host.id, report: (path, message) => shapeIssues.push(`${path}: ${message}`) })

  if (shapeIssues.length > 0) {
    // A bug here, not the person's drawing: say so plainly.
    return { ok: false, code: 'unsewable', message: `This sketch couldn’t be made into a pattern (${shapeIssues[0]}). Try one of the examples.` }
  }

  const issues = validateGeometry({ pattern })

  if (issues.length > 0) {
    const issue = issues[0]!
    const where = 'piece' in issue ? locate(issue.piece, issuePoint(issue, pieces)) : null
    // Named as the drawing shows it: "the sleeve on the right", not the wearer's "Left sleeve".
    const labelOf = (id: string) => (where?.pieceName && 'piece' in issue && issue.piece === id ? where.pieceName : (pieces.find((piece) => piece.id === id)?.label ?? id))
    const hint =
      issue.code === 'sharp-corner'
        ? ` Round off the corner${where ? ` on the ${where.part.label.toLowerCase()} (marked)` : ''}: tap its point twice to make it smooth, or drag it to open the angle.`
        : issue.code === 'crosses-itself'
          ? ` Simplify the outline${where ? ` along the ${where.part.label.toLowerCase()} (marked)` : ''}: fewer points, no tight zigzags.`
          : ''
    const message = `${describeGeometryIssue({ issue, labelOf })}${hint}`
    return where ? refuse('unsewable', message, where.part.at, { label: where.part.label }).fail : { ok: false, code: 'unsewable', message }
  }

  const outside = validateGeometry({ pattern, frames: template.frames }).some((issue) => issue.code === 'outside-frame')
  const notes = outside ? [...warnings, 'It’s bigger than this garment’s print area, so a print stops short of its edges.'] : warnings
  return { ok: true, family, garmentId: host.garmentId, template: { id: host.id, version: host.version }, pattern, warnings: notes, summary, labels }
}
