import { DEFAULT_FIT_SIZE, FIT_SIZES, type FitSize, type FitZone, SIZE_CHART } from '../fit-estimate.ts'
import { joinCutPieces, runLength } from './families.ts'
import { mirrorOutline } from './mirror.ts'
import { type CanonicalPattern, type PatternPiece, type PatternPoint, type PatternSeam, type PatternSeamSide, seamSides } from './pattern-document.ts'

/**
 * Size grading: a pattern drafted at one size (the sample size, M) redrawn
 * for another, for the graded pattern download. Pure and deterministic.
 *
 * These are FLV's own draft grade rules, derived from the studio's own size
 * chart (`SIZE_CHART` in `fit-estimate.ts`). They are not a size standard
 * (no ASTM or ISO table), and a pattern maker should check a graded set
 * before it is cut. `docs/grading.md` says the same, with this table.
 *
 * Increments are cumulative from the sample size; "n" is the number of size
 * breaks away from it (XS is −2, XXL is +3). Width is per half-piece side
 * (each side seam of a front or back moves by this much), so a girth grows
 * by four times it.
 *
 * | Where                         | Rule                                                     | M → L    |
 * | ----------------------------- | -------------------------------------------------------- | -------- |
 * | Chest (armpit level)          | Δchest / 4                                               | +20 mm   |
 * | Waist level                   | Δwaist / 4                                               | +20 mm   |
 * | Hip level, and a hem below it | Δhips / 4                                                | +15 mm   |
 * | Hem of a body with no waist   | as the chest (a straight body stays straight)            | +20 mm   |
 * | Shoulder point                | 6 mm × n                                                 | +6 mm    |
 * | Neck point (neck width)       | 3 mm × n                                                 | +3 mm    |
 * | Body length, hem to armpit    | 6 mm × n (less on a body under 400 mm: pro rata)         | +6 mm    |
 * | Armhole depth                 | 5 mm × n                                                 | +5 mm    |
 * | Sleeve length                 | 10 mm × n (pro rata under 550 mm)                        | +4–10 mm |
 * | Sleeve width (bicep)          | the cap widened until it grows as much as its armhole    | ≈ +11 mm |
 * | Sleeve with no armhole seam   | Δupper arm / 2                                           | +10 mm   |
 * | Skirt: hem to hip             | 5 mm × n (pro rata under 500 mm)                         | +5 mm    |
 * | Skirt and trousers: hip depth | 3 mm × n (skirt), rise 5 mm × n (trousers)               | +3/+5 mm |
 * | Trousers: inseam              | 5 mm × n (pro rata under 600 mm)                         | +5 mm    |
 * | Trousers: leg opening         | 5 mm × n at the hem's outer side                         | +5 mm    |
 * | Hood                          | its neck edge grows as the neckline does; height 5 mm × n | +5 mm   |
 * | Anything else                 | in proportion: width × Δchest / chest, length 1.5 % × n  | +8 % / +1.5 % |
 *
 * How it moves a piece: each recognised piece (a bodice, skirt, trousers or
 * sleeve, found by its template point ids, or failing those its roles) gets
 * a smooth deformation; a body piece with neither left grades as the body
 * piece it shares the most sew seams with. Between its levels (hem, waist,
 * armpit, shoulder, neck) the width increment W(y) and the reference
 * half-width H(y) are interpolated by height, and a point moves across by
 * W(y) · x / H(y), so the centre line (x = 0) stays put and a point on the side moves by the
 * full increment. Height moves by a piecewise-linear lift, the hem fixed.
 * That works for user-edited outlines with extra points as well as for the
 * template's own. Handles go through the deformation's local linear part at
 * their point, so curves keep their shape and a smooth point stays smooth.
 * Mirrored pieces follow their source. Every coordinate stays a whole
 * millimetre.
 *
 * Seams stay sewable: front and back of a bodice (or skirt, or trousers)
 * get the same rules, so side and shoulder seams grow alike; a sleeve's cap
 * is widened until it grows exactly as its armhole did; a hood's or band's
 * seam edge, level or not, straight or curved, is stretched across until
 * it is as long as its neckline's new length (less the sample's own
 * difference). `seamCheck` measures the result.
 */

export type GradeRule = { perBreakMm: number; fullFromMm?: number }

export const GRADE_RULES = {
  shoulder: { perBreakMm: 6 },
  neck: { perBreakMm: 3 },
  bodyLength: { perBreakMm: 6, fullFromMm: 400 },
  armholeDepth: { perBreakMm: 5 },
  sleeveLength: { perBreakMm: 10, fullFromMm: 550 },
  skirtLength: { perBreakMm: 5, fullFromMm: 500 },
  hipDepth: { perBreakMm: 3 },
  inseam: { perBreakMm: 5, fullFromMm: 600 },
  rise: { perBreakMm: 5 },
  legOpening: { perBreakMm: 5 },
  hoodHeight: { perBreakMm: 5 },
} as const satisfies Record<string, GradeRule>

/** A piece the rules don't recognise grows by this share of its height per break. */
const OTHER_LENGTH_SHARE = 0.015

/** How far a graded seam may drift from its sample-size difference: 3 mm or 1 %, whichever is more. */
export const SEAM_DRIFT = { mm: 3, fraction: 0.01 } as const

/** Size breaks from `base` to `size`: XS is −2 from M. */
export function sizeBreaks({ size, base = DEFAULT_FIT_SIZE }: { size: FitSize; base?: FitSize }) {
  return FIT_SIZES.indexOf(size) - FIT_SIZES.indexOf(base)
}

/** The width increment per half-piece side at a girth, in millimetres: a quarter of the chart's change. */
export function girthGrade({ zone, size, base = DEFAULT_FIT_SIZE }: { zone: FitZone; size: FitSize; base?: FitSize }) {
  return ((SIZE_CHART[size][zone] - SIZE_CHART[base][zone]) * 10) / 4
}

/** A length rule's increment, millimetres, for a stretch `lengthMm` long at the sample size. */
export function lengthGrade({ rule, breaks, lengthMm }: { rule: GradeRule; breaks: number; lengthMm?: number }) {
  const share = rule.fullFromMm && lengthMm !== undefined ? Math.min(1, Math.max(0, lengthMm) / rule.fullFromMm) : 1
  return rule.perBreakMm * breaks * share
}

type Grade = {
  breaks: number
  chest: number
  waist: number
  hips: number
  upperArm: number
  /** Δchest / chest: the share a piece the rules don't know grows across. */
  chestShare: number
}

function gradeOf({ size, base }: { size: FitSize; base: FitSize }): Grade {
  return {
    breaks: sizeBreaks({ size, base }),
    chest: girthGrade({ zone: 'chest', size, base }),
    waist: girthGrade({ zone: 'waist', size, base }),
    hips: girthGrade({ zone: 'hips', size, base }),
    // A sleeve wraps the whole arm, so each half of it takes half the girth's change.
    upperArm: ((SIZE_CHART[size].sleeves - SIZE_CHART[base].sleeves) * 10) / 2,
    chestShare: (SIZE_CHART[size].chest - SIZE_CHART[base].chest) / SIZE_CHART[base].chest,
  }
}

// --- Deformations ------------------------------------------------------------

type Map2 = (x: number, y: number) => [number, number]

type Stop = { y: number; v: number }

/** Piecewise linear through `stops` (sorted by y), constant past either end. */
function lerpAt(stops: readonly Stop[], y: number) {
  const first = stops[0]

  if (!first) {
    return 0
  }

  if (y <= first.y) {
    return first.v
  }

  for (let i = 1; i < stops.length; i += 1) {
    const low = stops[i - 1]!
    const high = stops[i]!

    if (y <= high.y) {
      const span = high.y - low.y
      return span > 0 ? low.v + ((high.v - low.v) * (y - low.y)) / span : high.v
    }
  }

  return stops[stops.length - 1]!.v
}

/** Stops in height order, a later one at a height already taken dropped (an edited outline may fold levels together). */
function sorted(stops: Stop[]): Stop[] {
  const out: Stop[] = []

  for (const stop of [...stops].sort((a, b) => a.y - b.y)) {
    if (!out.length || stop.y > out[out.length - 1]!.y) {
      out.push(stop)
    }
  }

  return out
}

type Level = { at: PatternPoint; w: number }

/**
 * The level deformation: across by W(y) · x / H(y), up by the lift.
 * `levels` give W (the increment) and H (the sample's half-width) at each
 * landmark's height; `lift` the vertical stops.
 */
function levelMap({ levels, lift }: { levels: Level[]; lift: Stop[] }): Map2 {
  const widths = sorted(levels.map(({ at, w }) => ({ y: at.y, v: w })))
  const halves = sorted(levels.map(({ at }) => ({ y: at.y, v: Math.abs(at.x) })))
  const lifts = sorted(lift)
  return (x, y) => [x + (lerpAt(widths, y) * x) / Math.max(1, lerpAt(halves, y)), y + lerpAt(lifts, y)]
}

/** Whole millimetres, halves away from zero so a piece's left and right stay mirror images; never −0. */
const whole = (value: number) => Math.sign(value) * Math.round(Math.abs(value)) || 0

/** Half the step, millimetres, of the central difference that reads a deformation's slope at a point. */
const JACOBIAN_STEP_MM = 0.5

/** The deformation's local linear part at (x, y): columns d/dx and d/dy. */
function jacobian(map: Map2, x: number, y: number): [[number, number], [number, number]] {
  const h = JACOBIAN_STEP_MM
  const [rx, ry] = map(x + h, y)
  const [lx, ly] = map(x - h, y)
  const [ux, uy] = map(x, y + h)
  const [dx, dy] = map(x, y - h)
  return [
    [(rx - lx) / (2 * h), (ry - ly) / (2 * h)],
    [(ux - dx) / (2 * h), (uy - dy) / (2 * h)],
  ]
}

/**
 * A point through a deformation. Its handles go through the deformation's
 * local linear part at the point, so a smooth point's two handles stay in
 * one line; after rounding to whole millimetres, a smooth point's shorter
 * handle is laid back along its longer one (as the editor does), so
 * `k: 's'` stays smooth.
 */
function mapPoint(point: PatternPoint, map: Map2): PatternPoint {
  const [x, y] = map(point.x, point.y)
  const next: PatternPoint = { id: point.id, x: whole(x), y: whole(y) }

  if (point.k) {
    next.k = point.k
  }

  const [ddx, ddy] = point.hi || point.ho ? jacobian(map, point.x, point.y) : [[1, 0] as const, [0, 1] as const]

  for (const key of ['hi', 'ho'] as const) {
    const handle = point[key]

    if (handle) {
      next[key] = [whole(ddx[0] * handle[0] + ddy[0] * handle[1]), whole(ddx[1] * handle[0] + ddy[1] * handle[1])]
    }
  }

  if (point.k === 's' && next.hi && next.ho) {
    const [long, short] = Math.hypot(...next.hi) >= Math.hypot(...next.ho) ? (['hi', 'ho'] as const) : (['ho', 'hi'] as const)
    const [lx, ly] = next[long]!
    const scale = Math.hypot(...next[short]!) / (Math.hypot(lx, ly) || 1)
    next[short] = [whole(-lx * scale), whole(-ly * scale)]
  }

  return next
}

function mapOutline(outline: readonly PatternPoint[], map: Map2) {
  return outline.map((point) => mapPoint(point, map))
}

/** The same deformation seen in a mirror (x flipped both ways). */
function mirrorMap(map: Map2): Map2 {
  return (x, y) => {
    const [mx, my] = map(-x, y)
    return [-mx, my]
  }
}

// --- Recognising a piece -----------------------------------------------------

type Kind = 'bodice' | 'skirt' | 'trousers' | 'sleeve' | 'other'

type Drawn = PatternPiece & { outline: PatternPoint[] }

/** A landmark by its template id, or else the right-most point its role names. */
function landmark(piece: Drawn, id: string, role?: keyof NonNullable<PatternPiece['roles']>) {
  const byId = piece.outline.find((point) => point.id === id)

  if (byId || !role) {
    return byId
  }

  const named = new Set(piece.roles?.[role] ?? [])
  return piece.outline.filter((point) => named.has(point.id)).sort((a, b) => b.x - a.x)[0]
}

function kindOf(piece: Drawn): Kind {
  const has = (id: string) => piece.outline.some((point) => point.id === id)

  if (has('capMid') || (has('capR') && has('cuffR'))) {
    return 'sleeve'
  }

  if (has('crotch')) {
    return 'trousers'
  }

  if (landmark(piece, 'armR', 'armhole') && landmark(piece, 'shR', 'shoulder')) {
    return 'bodice'
  }

  if (landmark(piece, 'waistR', 'waist') && landmark(piece, 'hemR', 'hem')) {
    return 'skirt'
  }

  return piece.roles?.cuff ? 'sleeve' : 'other'
}

const lowest = (outline: readonly PatternPoint[]) => Math.min(...outline.map((point) => point.y))
const highest = (outline: readonly PatternPoint[]) => Math.max(...outline.map((point) => point.y))

type Graded = { map: Map2; /** How far the piece's top rose: its placement drops by as much, so it hangs as before. */ top: number }

function bodiceMap(piece: Drawn, grade: Grade): Graded {
  const bottom = landmark(piece, 'hemR', 'hem') ?? piece.outline.reduce((low, point) => (point.y < low.y || (point.y === low.y && point.x > low.x) ? point : low))
  // A bodice ending at a waist seam (the dress) names its hem the waist.
  const bottomIsWaist = Boolean(piece.roles?.waist?.includes(bottom.id))
  const waist = bottomIsWaist ? undefined : landmark(piece, 'waistR', 'waist')
  const arm = landmark(piece, 'armR', 'armhole')!
  const shoulder = landmark(piece, 'shR', 'shoulder')!
  const neck = landmark(piece, 'neckR', 'neck')
  const n = grade.breaks
  const bottomW = bottomIsWaist ? grade.waist : waist ? grade.hips : grade.chest
  const body = lengthGrade({ rule: GRADE_RULES.bodyLength, breaks: n, lengthMm: arm.y - bottom.y })
  const armhole = lengthGrade({ rule: GRADE_RULES.armholeDepth, breaks: n })
  const map = levelMap({
    levels: [
      { at: bottom, w: bottomW },
      ...(waist ? [{ at: waist, w: grade.waist }] : []),
      { at: arm, w: grade.chest },
      { at: shoulder, w: lengthGrade({ rule: GRADE_RULES.shoulder, breaks: n }) },
      ...(neck ? [{ at: neck, w: lengthGrade({ rule: GRADE_RULES.neck, breaks: n }) }] : []),
    ],
    lift: [
      { y: bottom.y, v: 0 },
      { y: arm.y, v: body },
      { y: shoulder.y, v: body + armhole },
    ],
  })
  return { map, top: body + armhole }
}

function skirtMap(piece: Drawn, grade: Grade): Graded {
  const hem = landmark(piece, 'hemR', 'hem')!
  const top = landmark(piece, 'waistR', 'waist')!
  const hip = landmark(piece, 'hipR')
  const n = grade.breaks
  const toHip = lengthGrade({ rule: GRADE_RULES.skirtLength, breaks: n, lengthMm: (hip ?? top).y - hem.y })
  const rise = toHip + lengthGrade({ rule: GRADE_RULES.hipDepth, breaks: n })
  const map = levelMap({
    // The hem flares from the hip, so it grows as the hip does.
    levels: [{ at: hem, w: grade.hips }, ...(hip ? [{ at: hip, w: grade.hips }] : []), { at: top, w: grade.waist }],
    lift: [{ y: hem.y, v: 0 }, ...(hip ? [{ y: hip.y, v: toHip }] : []), { y: top.y, v: rise }],
  })
  return { map, top: rise }
}

function trousersMap(piece: Drawn, grade: Grade): Graded {
  const hem = landmark(piece, 'cuffRo', 'hem')!
  const crotch = landmark(piece, 'crotch')!
  const hip = landmark(piece, 'hipR')
  const top = landmark(piece, 'waistR', 'waist')!
  const n = grade.breaks
  const inseam = lengthGrade({ rule: GRADE_RULES.inseam, breaks: n, lengthMm: crotch.y - hem.y })
  const rise = inseam + lengthGrade({ rule: GRADE_RULES.rise, breaks: n })
  const map = levelMap({
    levels: [{ at: hem, w: lengthGrade({ rule: GRADE_RULES.legOpening, breaks: n }) }, ...(hip ? [{ at: hip, w: grade.hips }] : []), { at: top, w: grade.waist }],
    lift: [
      { y: hem.y, v: 0 },
      { y: crotch.y, v: inseam },
      { y: top.y, v: rise },
    ],
  })
  return { map, top: rise }
}

/** A sleeve widened by `share` of its width; longer below the cap, the cap's height kept. */
function sleeveMap(piece: Drawn, grade: Grade, share: number): Map2 {
  const cuff = landmark(piece, 'cuffR', 'cuff') ?? piece.outline[0]!
  const cap = landmark(piece, 'capR', 'armhole') ?? cuff
  const length = lengthGrade({ rule: GRADE_RULES.sleeveLength, breaks: grade.breaks, lengthMm: highest(piece.outline) - cuff.y })
  const lift = sorted([
    { y: cuff.y, v: 0 },
    { y: cap.y, v: length },
  ])
  return (x, y) => [x * (1 + share), y + lerpAt(lift, y)]
}

/** In proportion: the fallback for a piece the rules don't recognise. */
function proportionalMap(piece: Drawn, grade: Grade): Map2 {
  const base = lowest(piece.outline)
  const tall = 1 + OTHER_LENGTH_SHARE * grade.breaks
  return (x, y) => [x * (1 + grade.chestShare), base + (y - base) * tall]
}

/**
 * Pieces cut from one (`cutPiece`): two or more drawn pieces on one panel
 * with the same placement, joined by the cut points they share, that join
 * back into one outline (`joinCutPieces`). Each may look like a body piece
 * alone (a field jacket's front above its waist seam) or not (a yoke).
 */
function cutGroups({ drawn }: { drawn: readonly Drawn[] }): Drawn[][] {
  const byPlace = new Map<string, Drawn[]>()

  for (const piece of drawn) {
    const { anchor, wrap, offset } = piece.place
    const key = JSON.stringify([piece.panel, anchor, wrap, offset])
    byPlace.set(key, [...(byPlace.get(key) ?? []), piece])
  }

  const out: Drawn[][] = []

  for (const pieces of byPlace.values()) {
    // Linked by shared point ids: a band sewn below (its own ids) stays apart.
    const left = [...pieces]

    while (left.length > 0) {
      const group = [left.shift()!]

      for (let grown = true; grown; ) {
        grown = false
        const ids = new Set(group.flatMap((piece) => piece.outline.map((point) => point.id)))

        for (let k = left.length - 1; k >= 0; k -= 1) {
          if (left[k]!.outline.filter((point) => ids.has(point.id)).length >= 2) {
            group.push(...left.splice(k, 1))
            grown = true
          }
        }
      }

      if (group.length > 1 && joinCutPieces(group)) {
        out.push(group)
      }
    }
  }

  return out
}

/** Body kinds: drawn about a centre line at x = 0, hem at y = 0. */
const BODY_KINDS: ReadonlySet<Kind> = new Set(['bodice', 'skirt', 'trousers'])

/**
 * The body piece a piece the rules can't place should grade as: one with
 * no template ids and no roles left, drawn about its centre line as a
 * body piece is (not a hood or a band), takes the deformation of the body
 * piece it shares the most sew seams with (a front its back). Null for
 * any other piece.
 */
function bodyPartner({ piece, seams, kinds, sourceOf }: { piece: Drawn; seams: readonly PatternSeam[]; kinds: ReadonlyMap<string, Kind>; sourceOf: ReadonlyMap<string, string> }) {
  if (kinds.get(piece.id) !== 'other' || Object.values(piece.roles ?? {}).some((ids) => ids && ids.length > 0)) {
    return null
  }

  const xs = piece.outline.map((point) => point.x)
  const [left, right] = [Math.min(...xs), Math.max(...xs)]

  if (left >= 0 || right <= 0 || Math.abs(left + right) > 0.1 * (right - left)) {
    return null
  }

  const shared = new Map<string, number>()

  for (const seam of seams.filter((entry) => entry.kind === 'sew')) {
    const sources = new Set(seamSides(seam).map(({ side }) => sourceOf.get(side.piece) ?? side.piece))

    if (!sources.has(piece.id)) {
      continue
    }

    for (const other of sources) {
      const kind = kinds.get(other)

      if (other !== piece.id && kind && BODY_KINDS.has(kind)) {
        shared.set(other, (shared.get(other) ?? 0) + 1)
      }
    }
  }

  return [...shared].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

// --- Seams -------------------------------------------------------------------

type Outlines = ReadonlyMap<string, readonly PatternPoint[]>

/** A side's length with the drawn outlines given (a mirror reads its source's, flipped). */
function sideLength({ side, outlines, sourceOf }: { side: PatternSeamSide; outlines: Outlines; sourceOf: ReadonlyMap<string, string> }) {
  const source = sourceOf.get(side.piece)
  const outline = source === undefined ? undefined : outlines.get(source)

  if (!outline) {
    return 0
  }

  return runLength(source === side.piece ? [...outline] : mirrorOutline(outline), side.from, side.to)
}

/**
 * A drawn piece's seams to other pieces: its own sides (or its mirrors')
 * against the rest. A seam a piece sews to itself or its mirror (an
 * underarm, a hood's crown) grows alike on both sides and needs nothing.
 */
function seamsAcross({ seams, group }: { seams: readonly PatternSeam[]; group: ReadonlySet<string> }) {
  return seams.flatMap((seam) => {
    const sides = seamSides(seam).map(({ side }) => side)
    const mine = sides.filter((side) => group.has(side.piece))
    const others = sides.filter((side) => !group.has(side.piece))
    return mine.length > 0 && others.length > 0 ? [{ seam, mine, others }] : []
  })
}

type Across = ReturnType<typeof seamsAcross>[number]

function totalLength(sides: readonly PatternSeamSide[], outlines: Outlines, sourceOf: ReadonlyMap<string, string>) {
  return sides.reduce((sum, side) => sum + sideLength({ side, outlines, sourceOf }), 0)
}

/** Bisection steps for a fitted width: far finer than a whole millimetre. */
const FIT_STEPS = 40

/**
 * The sleeve's width share whose cap grows exactly as much as its armhole
 * did (the family draws the sleeve to its armhole the same way), so the
 * cap's ease stays the sample's. Bisection: a wider sleeve has a longer cap.
 */
function fitSleeve({
  piece,
  grade,
  across,
  baseOutlines,
  outlines,
  sourceOf,
}: {
  piece: Drawn
  grade: Grade
  across: Across[]
  baseOutlines: Outlines
  outlines: Map<string, readonly PatternPoint[]>
  sourceOf: ReadonlyMap<string, string>
}) {
  const cap = landmark(piece, 'capR', 'armhole')

  if (across.length === 0 || !cap) {
    // Nothing to match: the chart's upper arm.
    return sleeveMap(piece, grade, grade.upperArm / Math.max(1, Math.abs(cap?.x ?? piece.outline[0]!.x)))
  }

  const targets = across.map(({ mine, others }) => ({
    mine,
    want: totalLength(mine, baseOutlines, sourceOf) + totalLength(others, outlines, sourceOf) - totalLength(others, baseOutlines, sourceOf),
  }))
  const miss = (share: number) => {
    const trial = new Map(outlines)
    trial.set(piece.id, mapOutline(piece.outline, sleeveMap(piece, grade, share)))
    return targets.reduce((sum, { mine, want }) => sum + totalLength(mine, trial, sourceOf) - want, 0)
  }
  let low = -0.5
  let high = 0.5

  for (let i = 0; i < FIT_STEPS; i += 1) {
    const middle = (low + high) / 2

    if (miss(middle) < 0) {
      low = middle
    } else {
      high = middle
    }
  }

  return sleeveMap(piece, grade, (low + high) / 2)
}

/** Passes over a band's edges: each edge's fit barely moves the others', so a few settle them. */
const BAND_PASSES = 3

/** How far a band edge's stretch may go either way. */
const BAND_STRETCH = { min: 0.25, max: 4 } as const

/**
 * A band's seam edges (a hood's neck edge, a waistband) stretched along x
 * until each is as long as its partners ask: its sample length plus as
 * much as they grew, so each seam keeps the sample's own difference. The
 * stretch is piecewise between the edges' ends, a gap between edges keeps
 * its own width, and x = 0 (a hood's face edge) stays put. An edge that is
 * level and straight takes its new length exactly; one that rises or
 * curves is fitted by its length along the curve, a bisection on its
 * stretch (as `fitSleeve` does), with `lift` (the hood's extra height)
 * applied. Null when the piece has no edge to fit that runs across it.
 */
function bandMap({
  piece,
  across,
  baseOutlines,
  outlines,
  sourceOf,
  lift,
  graded,
}: {
  piece: Drawn
  across: Across[]
  baseOutlines: Outlines
  outlines: Outlines
  sourceOf: ReadonlyMap<string, string>
  lift: (y: number) => number
  /** Whether a piece is graded by its own rules (a body or a sleeve): only those are fitted to. */
  graded: (pieceId: string) => boolean
}): Map2 | null {
  const at = new Map(piece.outline.map((point, index) => [point.id, index]))
  // Each edge by its ends' x on the drawn piece, with the sides that run along it and the length each should come to.
  const edges = new Map<string, { from: number; to: number; targets: { side: PatternSeamSide; want: number }[] }>()

  for (const { mine, others } of across) {
    // Another band's edge (a hood's crown to its other half) grows as this one does.
    if (mine.length !== 1 || !others.every((other) => graded(sourceOf.get(other.piece) ?? other.piece))) {
      continue
    }

    const side = mine[0]!
    const mirrored = sourceOf.get(side.piece) !== side.piece
    // On a mirror the same stretch runs the other way round the source.
    const [fromId, toId] = mirrored ? [side.to, side.from] : [side.from, side.to]
    const start = at.get(fromId)
    const end = at.get(toId)

    if (start === undefined || end === undefined) {
      continue
    }

    const from = Math.min(piece.outline[start]!.x, piece.outline[end]!.x)
    const to = Math.max(piece.outline[start]!.x, piece.outline[end]!.x)
    const sample = sideLength({ side, outlines: baseOutlines, sourceOf })

    // An edge that runs more up than across can't be fitted by a stretch across.
    if (to - from < 1 || to - from < sample / 3) {
      continue
    }

    const key = `${from}:${to}`
    const grow = totalLength(others, outlines, sourceOf) - totalLength(others, baseOutlines, sourceOf)
    const edge = edges.get(key) ?? { from, to, targets: [] }
    edge.targets.push({ side, want: sample + grow })
    edges.set(key, edge)
  }

  const spans = [...edges.values()].sort((a, b) => a.from - b.from)

  // Overlapping edges can't both be met by one stretch.
  if (spans.length === 0 || spans.some((span, index) => index > 0 && span.from < spans[index - 1]!.to)) {
    return null
  }

  const stretches = spans.map(() => 1)
  const build = (): Map2 => {
    // Breakpoints and where each lands: a fitted edge its stretch, a gap between keeps its own width.
    const xs: number[] = [spans[0]!.from]
    const moved: number[] = [spans[0]!.from]

    spans.forEach((span, index) => {
      if (span.from > xs[xs.length - 1]!) {
        moved.push(moved[moved.length - 1]! + span.from - xs[xs.length - 1]!)
        xs.push(span.from)
      }

      moved.push(moved[moved.length - 1]! + (span.to - span.from) * stretches[index]!)
      xs.push(span.to)
    })

    const raw = (x: number) => {
      if (x <= xs[0]!) {
        return x + moved[0]! - xs[0]!
      }

      for (let i = 1; i < xs.length; i += 1) {
        if (x <= xs[i]!) {
          const span = xs[i]! - xs[i - 1]!
          return moved[i - 1]! + (span > 0 ? ((x - xs[i - 1]!) * (moved[i]! - moved[i - 1]!)) / span : 0)
        }
      }

      return x + moved[moved.length - 1]! - xs[xs.length - 1]!
    }

    // Keep x = 0 where it is, or else the breakpoint nearest it.
    const anchor = xs[0]! <= 0 && xs[xs.length - 1]! >= 0 ? 0 : xs.reduce((best, x) => (Math.abs(x) < Math.abs(best) ? x : best))
    const shift = anchor - raw(anchor)
    return (x, y) => [raw(x) + shift, lift(y)]
  }

  // How much longer than wanted an edge comes out, all its sides together, with the stretches as they stand.
  const miss = (index: number) => {
    const trial = new Map(outlines)
    trial.set(piece.id, mapOutline(piece.outline, build()))
    return spans[index]!.targets.reduce((sum, { side, want }) => sum + sideLength({ side, outlines: trial, sourceOf }) - want, 0)
  }

  for (let pass = 0; pass < BAND_PASSES; pass += 1) {
    spans.forEach((_, index) => {
      let low: number = BAND_STRETCH.min
      let high: number = BAND_STRETCH.max

      for (let i = 0; i < FIT_STEPS; i += 1) {
        stretches[index] = (low + high) / 2

        if (miss(index) < 0) {
          low = stretches[index]!
        } else {
          high = stretches[index]!
        }
      }

      stretches[index] = (low + high) / 2
    })
  }

  return build()
}

// --- Grading -----------------------------------------------------------------

/**
 * The pattern for another size: every drawn piece deformed by the grade
 * rules above, mirrors following their sources, trims carried to their
 * place on the graded piece. The sample size itself comes back unchanged.
 */
export function gradePattern({ pattern, size, base = DEFAULT_FIT_SIZE }: { pattern: CanonicalPattern; size: FitSize; base?: FitSize }): CanonicalPattern {
  const graded = structuredClone(pattern)

  if (size === base) {
    return graded
  }

  const grade = gradeOf({ size, base })
  const drawn = graded.pieces.filter((piece): piece is Drawn => Boolean(piece.outline))
  const sourceOf = new Map(graded.pieces.map((piece) => [piece.id, piece.mirrorOf ?? piece.id]))
  const baseOutlines: Outlines = new Map(drawn.map((piece) => [piece.id, piece.outline]))
  const outlines = new Map<string, readonly PatternPoint[]>(baseOutlines)
  const maps = new Map<string, Map2>()
  const tops = new Map<string, number>()
  const kinds = new Map(drawn.map((piece) => [piece.id, kindOf(piece)]))
  const groupOf = (piece: Drawn) => new Set(graded.pieces.filter((other) => sourceOf.get(other.id) === piece.id).map((other) => other.id))
  const settle = (piece: Drawn, map: Map2) => {
    maps.set(piece.id, map)
    outlines.set(piece.id, mapOutline(piece.outline, map))
  }

  // The body first: everything else is fitted to it.
  for (const piece of drawn) {
    const kind = kinds.get(piece.id)
    const body = kind === 'bodice' ? bodiceMap(piece, grade) : kind === 'skirt' ? skirtMap(piece, grade) : kind === 'trousers' ? trousersMap(piece, grade) : null

    if (body) {
      settle(piece, body.map)
      tops.set(piece.id, body.top)
    }
  }

  // Pieces cut from one body piece (a yoke over front panels) share its frame and placement: together they
  // hold its landmarks, so they grade as that one piece did, and the seams between them stay put.
  for (const group of cutGroups({ drawn })) {
    const whole: Drawn = {
      ...group[0]!,
      outline: group.flatMap((piece) => piece.outline),
      roles: Object.fromEntries(
        [...new Set(group.flatMap((piece) => Object.keys(piece.roles ?? {})))].map((role) => [role, group.flatMap((piece) => piece.roles?.[role as keyof NonNullable<PatternPiece['roles']>] ?? [])]),
      ),
    }
    const kind = kindOf(whole)
    const body = kind === 'bodice' ? bodiceMap(whole, grade) : kind === 'skirt' ? skirtMap(whole, grade) : null

    if (body) {
      for (const piece of group) {
        settle(piece, body.map)
        tops.set(piece.id, body.top)
        kinds.set(piece.id, kind)
      }
    }
  }

  // A body piece that lost its template ids and roles grades as its partner does, so the seams between them grow alike.
  for (const piece of drawn) {
    const partner = bodyPartner({ piece, seams: graded.seams, kinds, sourceOf })
    const map = partner === null ? undefined : maps.get(partner)

    if (partner !== null && map) {
      settle(piece, map)
      tops.set(piece.id, tops.get(partner) ?? 0)
      kinds.set(piece.id, kinds.get(partner)!)
    }
  }

  for (const piece of drawn.filter((entry) => kinds.get(entry.id) === 'sleeve')) {
    settle(piece, fitSleeve({ piece, grade, across: seamsAcross({ seams: graded.seams, group: groupOf(piece) }), baseOutlines, outlines, sourceOf }))
  }

  for (const piece of drawn.filter((entry) => kinds.get(entry.id) === 'other')) {
    const across = seamsAcross({ seams: graded.seams, group: groupOf(piece) })
    // A hood grows a little taller too, its neck edge fixed.
    const bottom = lowest(piece.outline)
    const span = Math.max(1, highest(piece.outline) - bottom)
    const taller = piece.roles?.hood ? lengthGrade({ rule: GRADE_RULES.hoodHeight, breaks: grade.breaks }) : 0
    const band = bandMap({
      piece,
      across,
      baseOutlines,
      outlines,
      sourceOf,
      lift: (y) => y + (taller * (y - bottom)) / span,
      graded: (pieceId) => kinds.get(pieceId) !== 'other' && maps.has(pieceId),
    })
    settle(piece, band ?? proportionalMap(piece, grade))
  }

  const mapFor = (pieceId: string) => {
    const source = sourceOf.get(pieceId)
    const map = source === undefined ? undefined : maps.get(source)
    return map && source !== pieceId ? mirrorMap(map) : map
  }

  for (const piece of graded.pieces) {
    const source = sourceOf.get(piece.id)!
    const top = tops.get(source)

    if (piece.outline) {
      piece.outline = outlines.get(piece.id)! as PatternPoint[]
      const map = maps.get(piece.id)!

      if (piece.holes) {
        piece.holes = piece.holes.map((hole) => mapOutline(hole, map))
      }
    }

    // A piece hangs from its top (a bodice from the shoulder, a skirt from the waist): it drops as far as its top rose.
    if (top) {
      piece.place = { ...piece.place, offset: [piece.place.offset[0], piece.place.offset[1] - whole(top), piece.place.offset[2]] }
    }
  }

  // Trims keep their size and move with the cloth under them.
  for (const trim of [...(graded.trims?.pockets ?? []), ...(graded.trims?.buttons ?? [])]) {
    const map = mapFor(trim.piece)

    if (map) {
      const [x, y] = map(trim.x, trim.y)
      trim.x = whole(x)
      trim.y = whole(y)
    }
  }

  return graded
}

/** The pattern in each size, smallest first. */
export function gradeAll({ pattern, sizes = FIT_SIZES, base = DEFAULT_FIT_SIZE }: { pattern: CanonicalPattern; sizes?: readonly FitSize[]; base?: FitSize }) {
  return sizes.map((size) => ({ size, pattern: gradePattern({ pattern, size, base }) }))
}

// --- Seam check --------------------------------------------------------------

export type SeamLength = {
  seam: string
  kind: PatternSeam['kind']
  /** `a`'s length, and the other side's (with any chain), millimetres along the sew line. */
  aMm: number
  bMm: number
  /** a − b. */
  diffMm: number
}

/** Every seam's two lengths. */
export function seamLengths({ pattern }: { pattern: CanonicalPattern }): SeamLength[] {
  const sourceOf = new Map(pattern.pieces.map((piece) => [piece.id, piece.mirrorOf ?? piece.id]))
  const outlines: Outlines = new Map(pattern.pieces.flatMap((piece) => (piece.outline ? [[piece.id, piece.outline] as const] : [])))

  return pattern.seams.map((seam) => {
    const aMm = sideLength({ side: seam.a, outlines, sourceOf })
    const bMm = totalLength([seam.b, ...(seam.chain ?? [])], outlines, sourceOf)
    return { seam: seam.id, kind: seam.kind, aMm, bMm, diffMm: aMm - bMm }
  })
}

export type SeamCheck = SeamLength & {
  /** The same seam's difference at the sample size (0 with no `base`). */
  baseDiffMm: number
  /** How much more than that it may differ by. */
  allowedMm: number
  /** Within it, or an ease seam (eased on purpose, so it may differ). */
  ok: boolean
}

/**
 * Whether a graded pattern still sews: each sew seam's two sides may
 * differ by no more than they did in `base` (the sample size) plus
 * `SEAM_DRIFT`. Ease seams are reported but always pass.
 */
export function seamCheck({ pattern, base }: { pattern: CanonicalPattern; base?: CanonicalPattern }): SeamCheck[] {
  const sample = new Map((base ? seamLengths({ pattern: base }) : []).map((entry) => [entry.seam, entry.diffMm]))

  return seamLengths({ pattern }).map((entry) => {
    const baseDiffMm = sample.get(entry.seam) ?? 0
    const allowedMm = Math.max(SEAM_DRIFT.mm, Math.max(entry.aMm, entry.bMm) * SEAM_DRIFT.fraction)
    const ok = entry.kind === 'ease' || Math.abs(entry.diffMm) <= Math.abs(baseDiffMm) + allowedMm
    return { ...entry, baseDiffMm, allowedMm, ok }
  })
}
