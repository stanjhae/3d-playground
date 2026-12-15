import { DEFAULT_FIT_SIZE, FIT_SIZES, type FitSize } from '../fit-estimate.ts'
import { flattenOutline, outlineRun, polylineLength } from '../pattern/bezier.ts'
import { joinCutPieces } from '../pattern/families.ts'
import { drapeFabricFor } from '../pattern/fabric-drape.ts'
import { gradePattern, seamCheck, seamLengths } from '../pattern/grading.ts'
import type { CanonicalPattern, PatternFabric, PatternPiece, PatternPoint, PatternSeam } from '../pattern/pattern-document.ts'
import type { Point2 } from '../pattern/triangulate.ts'
import { trimName } from '../pattern/trims.ts'
import { formatMm, seamLabel } from './pattern-pieces.ts'

/**
 * The sampling-draft half of the spec sheet: what a factory needs to make a
 * first sample from a pattern, as plain data (`tech-pack-spec.ts` puts it in
 * sections, `tech-pack.ts` draws it).
 *
 * - Points of measure, measured on the pattern's sew lines and graded to
 *   every size with `gradePattern`, each with a draft tolerance.
 * - A seam and stitch table: a suggested ISO 4916 seam class and ISO 4915
 *   stitches for every seam and finished edge, by its role and whether the
 *   cloth is knit or woven.
 * - The graded seam check (`seamCheck`): the worst length difference per
 *   seam across the sizes.
 * - An approvals path, left empty: approval is a physical sign-off a person
 *   records on a sample, never something the export claims.
 *
 * Nothing here says a garment is ready to make; `docs/sampling-draft.md`
 * has the tables and the reasons.
 */

/** Said on every page and above the approvals: the founder's validation report (FLV2-12) asks for it. */
export const SAMPLING_STATUS = 'Sampling draft. Not approved for production. Needs a fit sample and an independent construction review before bulk.'

/** On every suggested seam and stitch. */
export const SUGGESTED = 'Suggested, confirm with the factory'

// --- Geometry ----------------------------------------------------------------

type Drawn = PatternPiece & { outline: PatternPoint[] }

const drawnPieces = (pattern: CanonicalPattern) => pattern.pieces.filter((piece): piece is Drawn => Boolean(piece.outline))

const pointOf = (piece: Drawn, id: string) => piece.outline.find((point) => point.id === id)

const hasPoints = (piece: Drawn, ids: readonly string[]) => ids.every((id) => pointOf(piece, id))

const sewLine = (piece: Drawn) => flattenOutline({ outline: piece.outline, tolerance: 0.25 }).points

/**
 * Where the sew line crosses the line `axis` = `at` (0: x, 1: y): the other
 * coordinate of each crossing. Half-open per edge, so a vertex on the line
 * counts once.
 */
function crossings(points: readonly Point2[], axis: 0 | 1, at: number) {
  const other = axis === 0 ? 1 : 0
  const out: number[] = []

  points.forEach((p, index) => {
    const q = points[(index + 1) % points.length]!

    if ((p[axis] <= at && q[axis] > at) || (q[axis] <= at && p[axis] > at)) {
      const t = (at - p[axis]) / (q[axis] - p[axis])
      out.push(p[other] + (q[other] - p[other]) * t)
    }
  })

  return out
}

/** Straight across the piece at height `y`, sew line to sew line; null where it isn't crossed twice. */
function widthAt(piece: Drawn, y: number) {
  const xs = crossings(sewLine(piece), 1, y)
  return xs.length >= 2 ? Math.max(...xs) - Math.min(...xs) : null
}

/** The lowest and highest points of the sew line straight up through `x`. */
function spanAtX(piece: Drawn, x: number) {
  const ys = crossings(sewLine(piece), 0, x)
  return ys.length >= 2 ? { low: Math.min(...ys), high: Math.max(...ys) } : null
}

/** The run from `from` to `to`, counter-clockwise along the sew line. */
function run(piece: Drawn, from: string, to: string) {
  return outlineRun({ flat: flattenOutline({ outline: piece.outline, tolerance: 0.25 }), outline: piece.outline, from, to })
}

const runMm = (piece: Drawn, from: string, to: string) => polylineLength(run(piece, from, to))

/** A front and back pair's measure added and halved (a flat garment's ½ girth); null if either is missing. */
function half(a: number | null | undefined, b: number | null | undefined) {
  return a == null || b == null ? null : (a + b) / 2
}

// --- The garment's parts -----------------------------------------------------

const BODICE_IDS = ['hemL', 'hemR', 'armR', 'armL', 'shR', 'shL', 'neckR', 'neckL'] as const
const SLEEVE_IDS = ['cuffL', 'cuffR', 'capR', 'capMid', 'capL'] as const
const HOOD_IDS = ['hfB', 'hSide', 'hbB', 'hTop', 'hfT'] as const
const SKIRT_IDS = ['hemL', 'hemR', 'waistR', 'waistL'] as const
const TROUSER_IDS = ['cuffLo', 'cuffLi', 'crotch', 'cuffRi', 'cuffRo', 'waistR', 'waistL'] as const

/**
 * The pattern's parts, found by the point ids the families draw
 * (`families.ts`) and the side each piece hangs on. A part whose points an
 * edit removed is missing, and its measures are left out rather than guessed.
 */
function partsOf(pattern: CanonicalPattern) {
  const drawn = drawnPieces(pattern)
  const find = (anchor: string, test: (piece: Drawn) => boolean) => drawn.find((piece) => piece.place.anchor === anchor && test(piece))
  const bodice = (piece: Drawn) => hasPoints(piece, BODICE_IDS)
  const trousers = (piece: Drawn) => hasPoints(piece, TROUSER_IDS)
  const skirt = (piece: Drawn) => hasPoints(piece, SKIRT_IDS) && !pointOf(piece, 'crotch') && !pointOf(piece, 'armR')

  // A front cut into a yoke and panels (the trucker) is measured as the piece it was cut from.
  const whole = (anchor: string) => {
    const pieces = drawn.filter((piece) => piece.place.anchor === anchor)
    const groups = new Map<string, Drawn[]>()
    for (const piece of pieces) {
      const key = JSON.stringify([piece.panel, piece.place])
      groups.set(key, [...(groups.get(key) ?? []), piece])
    }
    for (const group of groups.values()) {
      const outline = joinCutPieces(group)
      const { roles: _roles, ...first } = group[0]!
      const joined: Drawn | null = outline ? { ...first, outline } : null
      if (joined && bodice(joined)) return joined
    }
    return undefined
  }

  return {
    front: find('front', bodice) ?? whole('front'),
    back: find('back', bodice) ?? whole('back'),
    sleeve: drawn.find((piece) => hasPoints(piece, SLEEVE_IDS)),
    hood: drawn.find((piece) => hasPoints(piece, HOOD_IDS)),
    skirtFront: find('hip-front', skirt),
    skirtBack: find('hip-back', skirt),
    trouserFront: find('hip-front', trousers),
    trouserBack: find('hip-back', trousers),
  }
}

/** A bodice that ends at a waist seam (the dress) names its hem the waist. */
const endsAtWaist = (piece: Drawn) => Boolean(piece.roles?.waist?.includes('hemR'))

/** Whether a seam sews this piece's waist edge to another piece (a dress's skirt to its bodice). */
function waistSewn(pattern: CanonicalPattern, piece: Drawn) {
  return pattern.seams.some((seam) =>
    [seam.a, seam.b, ...(seam.chain ?? [])].some((side) => side.piece === piece.id && [side.from, side.to].includes('waistR') && [side.from, side.to].includes('waistL')),
  )
}

// --- Points of measure -------------------------------------------------------

/**
 * What a tolerance is chosen by: a girth (a ½ measure or the armhole), a
 * length or width, the neck, or a small part (a pocket, a collar).
 */
export type PomKind = 'girth' | 'length' | 'neck' | 'small'

export type Measure = {
  /** Stable across sizes, so each size's value lines up. */
  id: string
  name: string
  /** One short line for whoever measures the sample. */
  how: string
  kind: PomKind
  mm: number
}

/**
 * Draft tolerances (±, millimetres), from common practice for a first
 * sample. They are FLV's defaults, to agree with the factory, not a
 * standard: `docs/sampling-draft.md` has the table.
 */
export const POM_TOLERANCES = {
  girthOver300: 6,
  lengthFrom500: 5,
  lengthFrom150: 4,
  lengthUnder150: 3,
  neck: 3,
  small: 2,
} as const

/** A row's tolerance, chosen by its kind and its sample-size value. A girth of 300 mm or less is held as a length that long. */
export function toleranceFor({ kind, mm }: { kind: PomKind; mm: number }) {
  if (kind === 'small') {
    return POM_TOLERANCES.small
  }

  if (kind === 'neck') {
    return POM_TOLERANCES.neck
  }

  if (kind === 'girth' && mm > 300) {
    return POM_TOLERANCES.girthOver300
  }

  return mm >= 500 ? POM_TOLERANCES.lengthFrom500 : mm >= 150 ? POM_TOLERANCES.lengthFrom150 : POM_TOLERANCES.lengthUnder150
}

/** How far below the underarm the chest and bicep are taken, millimetres (the usual 1 inch). */
export const BELOW_ARMHOLE_MM = 25

/**
 * The garment's points of measure, millimetres, measured flat on the
 * pattern's sew lines. A ½ measure adds the front's width to the back's and
 * halves it, as the sewn garment measures laid flat. Pure: the same
 * pattern gives the same list, in the same order.
 */
export function measurePattern({ pattern }: { pattern: CanonicalPattern }): Measure[] {
  const { front, back, sleeve, hood, skirtFront, skirtBack, trouserFront, trouserBack } = partsOf(pattern)
  const out: Measure[] = []
  const add = (measure: Omit<Measure, 'mm'>, mm: number | null | undefined) => {
    if (mm != null && Number.isFinite(mm) && mm > 0) {
      out.push({ ...measure, mm })
    }
  }

  if (front) {
    const neckR = pointOf(front, 'neckR')!
    const toWaist = endsAtWaist(front)
    add(
      toWaist
        ? { id: 'body-length', name: 'Bodice length', how: 'HPS straight down to the waist seam, on the front', kind: 'length' }
        : { id: 'body-length', name: 'Body length', how: 'HPS straight down to the hem, on the front', kind: 'length' },
      (() => {
        const span = spanAtX(front, neckR.x)
        return span ? neckR.y - span.low : null
      })(),
    )
  }

  if (front && back) {
    const chestAt = (piece: Drawn) => widthAt(piece, Math.min(pointOf(piece, 'armR')!.y, pointOf(piece, 'armL')!.y) - BELOW_ARMHOLE_MM)
    add({ id: 'chest', name: '½ chest', how: `Side to side ${BELOW_ARMHOLE_MM} mm below the armhole, front and back added, halved`, kind: 'girth' }, half(chestAt(front), chestAt(back)))

    if (endsAtWaist(front) && endsAtWaist(back)) {
      const hemWidth = (piece: Drawn) => pointOf(piece, 'hemR')!.x - pointOf(piece, 'hemL')!.x
      add({ id: 'waist', name: '½ waist', how: 'Along the waist seam, side to side, front and back added, halved', kind: 'girth' }, half(hemWidth(front), hemWidth(back)))
    } else {
      const waistAt = (piece: Drawn) => {
        const waist = pointOf(piece, 'waistR')
        return waist ? widthAt(piece, waist.y) : null
      }
      add({ id: 'waist', name: '½ waist', how: 'Side to side at the waist point, front and back added, halved', kind: 'girth' }, half(waistAt(front), waistAt(back)))
      const hemWidth = (piece: Drawn) => pointOf(piece, 'hemR')!.x - pointOf(piece, 'hemL')!.x
      add({ id: 'hem', name: '½ hem', how: 'Along the hem, side to side, front and back added, halved', kind: 'girth' }, half(hemWidth(front), hemWidth(back)))
    }
  }

  if (front) {
    add({ id: 'shoulder', name: 'Shoulder width', how: 'Along the shoulder seam, HPS to shoulder point', kind: 'length' }, runMm(front, 'shR', 'neckR'))
  }

  if (back) {
    add({ id: 'across-shoulder', name: 'Across shoulder', how: 'Shoulder point to shoulder point, straight, on the back', kind: 'length' }, pointOf(back, 'shR')!.x - pointOf(back, 'shL')!.x)
  }

  if (front) {
    add({ id: 'neck-width', name: 'Neck width', how: 'HPS to HPS, straight, seam to seam', kind: 'neck' }, pointOf(front, 'neckR')!.x - pointOf(front, 'neckL')!.x)
  }

  const neckDrop = (piece: Drawn) => {
    const ends = (pointOf(piece, 'neckR')!.y + pointOf(piece, 'neckL')!.y) / 2
    const points = run(piece, 'neckR', 'neckL')
    return points.length ? ends - Math.min(...points.map(([, y]) => y)) : null
  }

  if (front) {
    add({ id: 'front-neck-drop', name: 'Front neck drop', how: 'From the line between the HPS points down to the neck seam at centre front', kind: 'neck' }, neckDrop(front))
  }

  if (back) {
    add({ id: 'back-neck-drop', name: 'Back neck drop', how: 'From the line between the HPS points down to the neck seam at centre back', kind: 'neck' }, neckDrop(back))
  }

  if (front && back) {
    // The wearer's left armhole: the front's +x side and the back's −x (`families.ts`).
    add({ id: 'armhole', name: 'Armhole', how: 'Along the curve, shoulder point to underarm, front and back added', kind: 'girth' }, runMm(front, 'armR', 'shR') + runMm(back, 'shL', 'armL'))
  }

  if (sleeve) {
    const capMid = pointOf(sleeve, 'capMid')!
    const capY = Math.min(pointOf(sleeve, 'capR')!.y, pointOf(sleeve, 'capL')!.y)
    const middle = spanAtX(sleeve, capMid.x)
    add({ id: 'sleeve-length', name: 'Sleeve length', how: 'Top of the cap straight down the middle to the cuff edge', kind: 'length' }, middle ? middle.high - middle.low : null)
    const bicep = widthAt(sleeve, capY - BELOW_ARMHOLE_MM)
    add({ id: 'bicep', name: '½ bicep', how: `Across the sleeve ${BELOW_ARMHOLE_MM} mm below the underarm, laid flat`, kind: 'girth' }, bicep == null ? null : bicep / 2)
    add({ id: 'sleeve-opening', name: '½ sleeve opening', how: 'Across the cuff edge, laid flat', kind: 'girth' }, (pointOf(sleeve, 'cuffR')!.x - pointOf(sleeve, 'cuffL')!.x) / 2)
  }

  if (hood) {
    const points = sewLine(hood)
    add({ id: 'hood-height', name: 'Hood height', how: 'From the neck seam at the HPS straight up to the top of the hood', kind: 'length' }, Math.max(...points.map(([, y]) => y)) - pointOf(hood, 'hSide')!.y)
    const crown = pointOf(hood, 'hCrown')
    add({ id: 'hood-width', name: 'Hood width', how: 'Face edge to back of the hood, straight, at its widest', kind: 'length' }, crown ? widthAt(hood, crown.y) : null)
  }

  if (skirtFront && skirtBack) {
    const across = (piece: Drawn, left: string, right: string) => pointOf(piece, right)!.x - pointOf(piece, left)!.x

    if (!waistSewn(pattern, skirtFront) || !front) {
      add({ id: 'skirt-waist', name: 'Skirt ½ waist', how: 'Along the waist edge, side to side, front and back added, halved', kind: 'girth' }, half(across(skirtFront, 'waistL', 'waistR'), across(skirtBack, 'waistL', 'waistR')))
    }

    const hipAt = (piece: Drawn) => {
      const hip = pointOf(piece, 'hipR')
      return hip ? widthAt(piece, hip.y) : null
    }
    add({ id: 'skirt-hip', name: 'Skirt ½ hip', how: 'Side to side at the hip point, front and back added, halved', kind: 'girth' }, half(hipAt(skirtFront), hipAt(skirtBack)))
    add({ id: 'skirt-hem', name: 'Skirt ½ hem', how: 'Along the hem, side to side, front and back added, halved', kind: 'girth' }, half(across(skirtFront, 'hemL', 'hemR'), across(skirtBack, 'hemL', 'hemR')))
    const centre = spanAtX(skirtFront, 0)
    add({ id: 'skirt-length', name: 'Skirt length', how: 'Waist straight down centre front to the hem', kind: 'length' }, centre ? centre.high - centre.low : null)
  }

  if (trouserFront && trouserBack) {
    const across = (piece: Drawn, left: string, right: string) => pointOf(piece, right)!.x - pointOf(piece, left)!.x
    add({ id: 'trouser-waist', name: '½ waist', how: 'Along the waist edge, side to side, front and back added, halved', kind: 'girth' }, half(across(trouserFront, 'waistL', 'waistR'), across(trouserBack, 'waistL', 'waistR')))
    const hipAt = (piece: Drawn) => {
      const hip = pointOf(piece, 'hipR')
      return hip ? widthAt(piece, hip.y) : null
    }
    add({ id: 'trouser-hip', name: '½ hip', how: 'Side to side at the hip point, front and back added, halved', kind: 'girth' }, half(hipAt(trouserFront), hipAt(trouserBack)))
    const rise = (piece: Drawn) => {
      const centre = spanAtX(piece, pointOf(piece, 'crotch')!.x)
      return centre ? centre.high - pointOf(piece, 'crotch')!.y : null
    }
    add({ id: 'front-rise', name: 'Front rise', how: 'Waist straight down centre front to the crotch point', kind: 'length' }, rise(trouserFront))
    add({ id: 'back-rise', name: 'Back rise', how: 'Waist straight down centre back to the crotch point', kind: 'length' }, rise(trouserBack))
    add({ id: 'inseam', name: 'Inseam', how: 'Crotch point to hem, along the inside leg seam', kind: 'length' }, runMm(trouserFront, 'crotch', 'cuffRi'))
    add({ id: 'outseam', name: 'Outseam', how: 'Waist to hem, along the side seam', kind: 'length' }, runMm(trouserFront, 'cuffRo', 'waistR'))
    // One leg: the front's right leg and the back's, whose ids mirror it.
    add({ id: 'leg-opening', name: '½ leg opening', how: 'Across one leg at the hem, front and back added, halved', kind: 'girth' }, half(across(trouserFront, 'cuffRi', 'cuffRo'), across(trouserBack, 'cuffLo', 'cuffLi')))
  }

  // Trims keep their size in every size (`gradePattern`): small parts.
  const trims = pattern.trims

  for (const pocket of trims?.pockets ?? []) {
    const name = trimName({ trims, id: pocket.id })
    add({ id: `${pocket.id}-width`, name: `${name} width`, how: 'Across the finished pocket', kind: 'small' }, pocket.w)
    add({ id: `${pocket.id}-height`, name: `${name} height`, how: 'Top to bottom of the finished pocket', kind: 'small' }, pocket.h)
  }

  if (trims?.collar) {
    add({ id: 'collar-height', name: 'Collar height', how: 'Neck seam to the collar edge, at centre back', kind: 'small' }, trims.collar.height)
  }

  return out
}

export type GradedPom = Measure & {
  /** P1, P2, …: the row's code on the sheet; seams have the letters. */
  code: string
  toleranceMm: number
  /** Each size's value, smallest first; null where a size lost the point. */
  sizes: { size: FitSize; mm: number | null }[]
}

/**
 * The points of measure in every size, graded from the sample size
 * (`gradePattern`): the sample's own list decides the rows and their
 * tolerances, each size's value is measured the same way on its pattern.
 */
export function gradedPoms({ pattern, sizes = FIT_SIZES, base = DEFAULT_FIT_SIZE }: { pattern: CanonicalPattern; sizes?: readonly FitSize[]; base?: FitSize }): GradedPom[] {
  const sample = measurePattern({ pattern })
  const bySize = sizes.map((size) => ({ size, values: new Map(measurePattern({ pattern: size === base ? pattern : gradePattern({ pattern, size, base }) }).map((measure) => [measure.id, measure.mm])) }))

  return sample.map((measure, index) => ({
    ...measure,
    code: `P${index + 1}`,
    toleranceMm: toleranceFor(measure),
    sizes: bySize.map(({ size, values }) => ({ size, mm: values.get(measure.id) ?? null })),
  }))
}

// --- Seams and stitches ------------------------------------------------------

/** Cloths the studio's patterns name that are knitted; the rest are woven (or leather-like, sewn as woven). */
const KNIT_FABRICS: ReadonlySet<PatternFabric> = new Set(['jersey', 'fleece'])

export type SeamRole = 'side' | 'shoulder' | 'armhole' | 'underarm' | 'hood' | 'crown' | 'waist' | 'inseam' | 'outseam' | 'seam'

export type EdgeRole = 'hem' | 'sleeve-hem' | 'leg-hem' | 'hood-edge' | 'neckline' | 'armhole-edge' | 'collar' | 'waist-edge' | 'pocket'

export type Suggestion = { seamClass: string; stitches: string; note?: string }

/**
 * The suggested seam class (ISO 4916) and stitches (ISO 4915), by what the
 * seam or edge does and the cloth. Deliberately small: a factory will have
 * its own preferences, and every row on the sheet says "Suggested, confirm
 * with the factory". `docs/sampling-draft.md` has the reasons.
 *
 * - 1.01: superimposed seam, two plies edge to edge (side, shoulder, …).
 * - 6.02: edge neatening, a turned edge (hems).
 * - Class 3: a bound edge (a neckline or armhole with no collar or sleeve).
 * - 514: four-thread overlock; 504: three-thread overlock; 301: lockstitch;
 *   406: two-needle bottom coverstitch.
 */
export const SEAM_SUGGESTIONS: Record<'join' | 'hem' | 'bound' | 'collar' | 'pocket' | 'waist-edge', { knit: Suggestion; woven: Suggestion }> = {
  join: {
    knit: { seamClass: '1.01 superimposed', stitches: '514 four-thread overlock' },
    woven: { seamClass: '1.01 superimposed', stitches: '301 lockstitch; edges neatened with 504 overlock' },
  },
  hem: {
    knit: { seamClass: '6.02 turned edge', stitches: '406 two-needle coverstitch' },
    woven: { seamClass: '6.02 turned edge', stitches: '504 overlock on the raw edge, then 301 lockstitch' },
  },
  bound: {
    knit: { seamClass: 'Class 3 bound edge', stitches: '406 two-needle coverstitch', note: 'Self binding or a facing: to choose' },
    woven: { seamClass: 'Class 3 bound edge', stitches: '301 lockstitch', note: 'Bias binding or a facing: to choose' },
  },
  collar: {
    knit: { seamClass: '1.01 superimposed (rib folded double)', stitches: '514 four-thread overlock' },
    woven: { seamClass: '1.01 superimposed (rib folded double)', stitches: '301 lockstitch; edges neatened with 504 overlock' },
  },
  pocket: {
    knit: { seamClass: 'To agree', stitches: '301 lockstitch topstitch, edges turned in' },
    woven: { seamClass: 'To agree', stitches: '301 lockstitch topstitch, edges turned in' },
  },
  'waist-edge': {
    knit: { seamClass: 'To specify', stitches: 'To specify', note: 'No waistband in the pattern: specify a waistband or facing' },
    woven: { seamClass: 'To specify', stitches: 'To specify', note: 'No waistband in the pattern: specify a waistband or facing' },
  },
}

const ROLE_NAMES: Record<SeamRole, string> = {
  side: 'Side seam',
  shoulder: 'Shoulder seam',
  armhole: 'Sleeve into armhole (eased)',
  underarm: 'Underarm seam',
  hood: 'Hood to neckline',
  crown: 'Hood centre seam',
  waist: 'Waist seam',
  inseam: 'Inside leg seam',
  outseam: 'Outside leg seam',
  seam: 'Seam',
}

/** What a seam does, from the point ids each side runs between and the parts they're on. */
export function seamRole({ seam, pattern }: { seam: PatternSeam; pattern: CanonicalPattern }): SeamRole {
  const sides = [seam.a, seam.b, ...(seam.chain ?? [])]
  const touches = (names: readonly string[]) => sides.some((side) => names.includes(side.from) || names.includes(side.to))
  // A side running from one set of points to the other (either way round), or wholly within one.
  const between = (a: readonly string[], b: readonly string[]) => sides.some(({ from, to }) => (a.includes(from) && b.includes(to)) || (b.includes(from) && a.includes(to)))
  const within = (names: readonly string[]) => between(names, names)
  const onHood = sides.every((side) => {
    const piece = drawnOf(pattern, side.piece)
    return Boolean(piece && pointOf(piece, 'hTop'))
  })

  if (between(['crotch'], ['cuffRi', 'cuffLi'])) {
    return 'inseam'
  }

  if (between(['cuffRo', 'cuffLo'], ['waistR', 'waistL', 'hipR', 'hipL'])) {
    return 'outseam'
  }

  if (touches(['capR', 'capMid', 'capL']) && touches(['armR', 'armL', 'shR', 'shL'])) {
    return 'armhole'
  }

  if (between(['cuffR', 'cuffL'], ['capR', 'capL'])) {
    return 'underarm'
  }

  if (onHood) {
    return 'crown'
  }

  if (within(['hfB', 'hSide', 'hbB']) && within(['neckR', 'neckC', 'neckL'])) {
    return 'hood'
  }

  if (between(['shR', 'shL'], ['neckR', 'neckL'])) {
    return 'shoulder'
  }

  // A waist seam runs waist to waist on one side and hem to hem (a bodice's) on the other.
  if (within(['waistR', 'waistL']) && within(['hemR', 'hemL'])) {
    return 'waist'
  }

  if (between(['hemR', 'hemL', 'waistR', 'waistL'], ['armR', 'armL']) || between(['hemR', 'hemL'], ['waistR', 'waistL'])) {
    return 'side'
  }

  return 'seam'
}

/** A piece's outline, a mirror's drawn from its source. */
function drawnOf(pattern: CanonicalPattern, id: string): Drawn | undefined {
  const piece = pattern.pieces.find((entry) => entry.id === id)
  const source = piece?.mirrorOf ? pattern.pieces.find((entry) => entry.id === piece.mirrorOf) : piece
  return source?.outline ? (source as Drawn) : undefined
}

export type ConstructionRow = {
  /** The seam's letter on the pattern pieces, or empty for an edge. */
  label: string
  what: string
  joins: string
  length: string
  seamClass: string
  stitches: string
  /** Always `SUGGESTED`, with any note. */
  note: string
}

/**
 * Every seam and finished edge with a suggested seam class and stitches. A
 * row counts as knit only when every piece on it is knit (a knit sewn to a
 * woven is held by the woven, so it takes the woven's lockstitch); a piece
 * with no cloth of its own takes the design's fabric (`fallbackFabric`).
 */
export function constructionRows({ pattern, fallbackFabric = null }: { pattern: CanonicalPattern; fallbackFabric?: PatternFabric | null }): ConstructionRow[] {
  const pieces = new Map(pattern.pieces.map((piece) => [piece.id, piece]))
  const labelOf = (id: string) => pieces.get(id)?.label ?? id
  const fabricOf = (id: string) => pieces.get(id)?.fabric ?? fallbackFabric
  const knit = (ids: readonly string[]) => ids.length > 0 && ids.every((id) => {
    const fabric = fabricOf(id)
    return fabric !== null && KNIT_FABRICS.has(fabric)
  })
  const pick = (kind: keyof typeof SEAM_SUGGESTIONS, ids: readonly string[]) => SEAM_SUGGESTIONS[kind][knit(ids) ? 'knit' : 'woven']
  const note = (extra?: string) => (extra ? `${SUGGESTED}. ${extra}` : SUGGESTED)
  const lengths = new Map(seamLengths({ pattern }).map((entry) => [entry.seam, entry]))
  const rows: ConstructionRow[] = []

  pattern.seams.forEach((seam, index) => {
    const sides = [seam.a, seam.b, ...(seam.chain ?? [])]
    const role = seamRole({ seam, pattern })
    const suggestion = pick('join', sides.map((side) => side.piece))
    const measured = lengths.get(seam.id)
    const knitShoulder = role === 'shoulder' && knit(sides.map((side) => side.piece))
    const others = sides.slice(1).map((side) => labelOf(side.piece))
    rows.push({
      label: seamLabel(index),
      what: ROLE_NAMES[role],
      joins: `${labelOf(seam.a.piece)} to ${[...new Set(others)].join(', ')}`,
      length: measured ? (seam.kind === 'ease' ? `${formatMm(measured.aMm)} to ${formatMm(measured.bMm)}` : formatMm(measured.aMm)) : '-',
      seamClass: suggestion.seamClass,
      stitches: suggestion.stitches,
      // A knit shoulder stretches out of shape unless it is taped.
      note: note([seam.kind === 'ease' ? 'Ease the longer side in' : '', knitShoulder ? 'Tape the seam so it keeps its length' : ''].filter(Boolean).join('. ')),
    })
  })

  const { front, back, sleeve, hood, skirtFront, skirtBack, trouserFront, trouserBack } = partsOf(pattern)
  const edge = (kind: keyof typeof SEAM_SUGGESTIONS, { what, joins, mm, ids }: { what: string; joins: string; mm: number | null; ids: string[] }) => {
    const suggestion = pick(kind, ids)
    rows.push({ label: '', what, joins, length: mm == null ? '-' : formatMm(mm), seamClass: suggestion.seamClass, stitches: suggestion.stitches, note: note(suggestion.note) })
  }
  const pair = (a: Drawn | undefined, b: Drawn | undefined, from: string, to: string, bFrom = from, bTo = to) =>
    a && b ? runMm(a, from, to) + runMm(b, bFrom, bTo) : null

  if (front && back && !endsAtWaist(front)) {
    edge('hem', { what: 'Body hem', joins: `${front.label} and ${back.label}, all round`, mm: pair(front, back, 'hemL', 'hemR'), ids: [front.id, back.id] })
  }

  if (sleeve) {
    edge('hem', { what: 'Sleeve hem', joins: 'Each sleeve', mm: runMm(sleeve, 'cuffL', 'cuffR'), ids: [sleeve.id] })
  }

  if (front && back) {
    const collar = pattern.trims?.collar

    if (collar) {
      edge('collar', { what: 'Rib collar to neckline', joins: `Collar, ${formatMm(collar.height)} high, to ${front.label} and ${back.label}`, mm: pair(front, back, 'neckR', 'neckL'), ids: [front.id, back.id] })
    } else if (!hood) {
      edge('bound', { what: 'Neckline edge', joins: `${front.label} and ${back.label}, all round`, mm: pair(front, back, 'neckR', 'neckL'), ids: [front.id, back.id] })
    }

    if (!sleeve) {
      edge('bound', { what: 'Armhole edge', joins: 'Each armhole', mm: pair(front, back, 'armR', 'shR', 'shL', 'armL'), ids: [front.id, back.id] })
    }
  }

  if (hood) {
    // Two halves sewn at the crown: the face edge runs round both.
    edge('hem', { what: 'Hood face edge', joins: 'Both hood halves', mm: 2 * runMm(hood, 'hfT', 'hfB'), ids: [hood.id] })
  }

  if (skirtFront && skirtBack) {
    edge('hem', { what: 'Skirt hem', joins: `${skirtFront.label} and ${skirtBack.label}, all round`, mm: pair(skirtFront, skirtBack, 'hemL', 'hemR'), ids: [skirtFront.id, skirtBack.id] })

    if (!waistSewn(pattern, skirtFront)) {
      edge('waist-edge', { what: 'Waist edge', joins: `${skirtFront.label} and ${skirtBack.label}`, mm: pair(skirtFront, skirtBack, 'waistR', 'waistL'), ids: [skirtFront.id, skirtBack.id] })
    }
  }

  if (trouserFront && trouserBack) {
    edge('hem', { what: 'Leg hem', joins: 'Each leg', mm: pair(trouserFront, trouserBack, 'cuffRi', 'cuffRo', 'cuffLo', 'cuffLi'), ids: [trouserFront.id, trouserBack.id] })
    edge('waist-edge', { what: 'Waist edge', joins: `${trouserFront.label} and ${trouserBack.label}`, mm: pair(trouserFront, trouserBack, 'waistR', 'waistL'), ids: [trouserFront.id, trouserBack.id] })
  }

  for (const pocket of pattern.trims?.pockets ?? []) {
    const name = trimName({ trims: pattern.trims, id: pocket.id })
    edge('pocket', { what: `${name}, patch`, joins: `${name} onto ${labelOf(pocket.piece)}`, mm: null, ids: [pocket.piece] })
  }

  return rows
}

// --- Graded seam check -------------------------------------------------------

export type GradedSeam = {
  label: string
  what: string
  joins: string
  kind: PatternSeam['kind']
  /** |a − b| at the sample size, millimetres. */
  sampleMm: number
  /** The largest |a − b| in any size, and the size it's in. */
  worstMm: number
  worstSize: FitSize
  /** The most the check allows beyond the sample's difference, in that size. */
  allowedMm: number
  /** Within `seamCheck`'s allowance in every size (an ease seam always is). */
  ok: boolean
}

/**
 * Each seam's worst length difference across the size run, from
 * `seamCheck` on every graded size against the sample: so the factory
 * can see the grade still sews.
 */
export function gradedSeamCheck({ pattern, sizes = FIT_SIZES, base = DEFAULT_FIT_SIZE }: { pattern: CanonicalPattern; sizes?: readonly FitSize[]; base?: FitSize }): GradedSeam[] {
  const checks = sizes.map((size) => ({ size, entries: new Map(seamCheck({ pattern: size === base ? pattern : gradePattern({ pattern, size, base }), base: pattern }).map((entry) => [entry.seam, entry])) }))
  const pieces = new Map(pattern.pieces.map((piece) => [piece.id, piece.label]))

  return pattern.seams.flatMap((seam, index) => {
    const found = checks.flatMap(({ size, entries }) => {
      const entry = entries.get(seam.id)
      return entry ? [{ size, entry }] : []
    })
    const sample = found.find(({ size }) => size === base) ?? found[0]

    if (!sample) {
      return []
    }

    const worst = found.reduce((most, next) => (Math.abs(next.entry.diffMm) > Math.abs(most.entry.diffMm) ? next : most))
    const others = [seam.b, ...(seam.chain ?? [])].map((side) => pieces.get(side.piece) ?? side.piece)
    return [
      {
        label: seamLabel(index),
        what: ROLE_NAMES[seamRole({ seam, pattern })],
        joins: `${pieces.get(seam.a.piece) ?? seam.a.piece} to ${[...new Set(others)].join(', ')}`,
        kind: seam.kind,
        sampleMm: Math.abs(sample.entry.diffMm),
        worstMm: Math.abs(worst.entry.diffMm),
        worstSize: worst.size,
        allowedMm: worst.entry.allowedMm,
        ok: found.every(({ entry }) => entry.ok),
      },
    ]
  })
}

// --- Approvals ---------------------------------------------------------------

/** The physical sign-offs a style passes before bulk, in order; each is recorded on paper, never by the export. */
export const APPROVAL_STAGES = [
  { stage: 'Proto', checks: 'First sample in the sample size: look, construction and the measurements above' },
  { stage: 'Fit', checks: 'Fitted on a person or form in the sample size; corrections back into the pattern' },
  { stage: 'Size set', checks: 'One sample in each size, measured against the graded table' },
  { stage: 'PP sample', checks: 'Pre-production: bulk fabric, trims and labels, made as bulk will be' },
  { stage: 'TOP', checks: 'Top of production: taken from the first bulk run' },
] as const

/** Is a cloth knit, for the bill of materials' wording. */
export function isKnit(fabric: PatternFabric) {
  return KNIT_FABRICS.has(fabric)
}

/** The design's fabric as a pattern cloth, for pieces with none of their own. */
export function designPatternFabric({ fabricId }: { fabricId?: string | null }) {
  return fabricId ? drapeFabricFor({ fabricId }) : null
}

/** One decimal place at most, for a table cell. */
export function mmCell(value: number | null) {
  return value == null ? '-' : String(Math.round(value * 10) / 10)
}
