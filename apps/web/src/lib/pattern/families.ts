import { flattenOutline, outlineRun, polylineLength } from './bezier.ts'
import { mirrorOutline } from './mirror.ts'
import type { PatternFabric, PatternPiece, PatternPlacement, PatternPoint, PatternSeam } from './pattern-document.ts'

/**
 * Pattern families: the garment blocks every pattern template is made of
 * (a bodice, a set-in sleeve, a hood, a skirt, trousers). Each returns
 * pieces with roles and the seams between them, sized in millimetres.
 * Templates call them with a garment's measures; "reset to template" calls
 * them again. Changing what a family returns changes every template built
 * on it, so `templates.test.ts` pins each template version's hash.
 *
 * Conventions: y up from the piece's lowest point, +x to the right as seen
 * from outside. On the front, +x is the wearer's left; on the back, −x.
 */

type Part = { pieces: PatternPiece[]; seams: PatternSeam[] }

type Pair = [number, number]

const round = (value: number) => Math.round(value)

function point(id: string, x: number, y: number, extra: Partial<PatternPoint> = {}): PatternPoint {
  return { id, x: round(x), y: round(y), ...extra }
}

function piece({
  id,
  panel,
  label,
  outline,
  roles,
  place,
  fabric,
}: {
  id: string
  panel: string
  label: string
  outline: PatternPoint[]
  roles: PatternPiece['roles']
  place: PatternPlacement
  fabric?: PatternFabric
}): PatternPiece {
  // The frame layout sets the real origin later (`layoutFrames`).
  return { id, panel, label, panelOrigin: [0, 0], outline, roles, place, ...(fabric ? { fabric } : {}) }
}

/** Length of the counter-clockwise run from `from` to `to`. */
export function runLength(outline: readonly PatternPoint[], from: string, to: string) {
  return polylineLength(outlineRun({ flat: flattenOutline({ outline }), outline, from, to }))
}

// --- Bodice ------------------------------------------------------------------

export type BodiceSpec = {
  hemHalf: number
  /** A fitted waist, optional. */
  waist?: { half: number; y: number }
  armpitHalf: number
  armpitY: number
  shoulderHalf: number
  shoulderY: number
  neckHalf: number
  neckY: number
  frontNeckDip: number
  backNeckDip: number
  neck: 'round' | 'v' | 'square'
  /** How far the armhole's middle curves in toward the body. */
  armholeIn: number
  /** The back's neckline shape, when it differs from the front's. */
  backNeck?: 'round' | 'v' | 'square'
  /**
   * A drafted armhole (the tee from its patternVersion 2) in place of two
   * straight lines: a curve that leaves the shoulder square to it, runs in
   * to its narrowest `inset` millimetres inside the shoulder point (the
   * across-back), and arrives at the underarm square to the side seam. The
   * front scoops `frontScoop` deeper (the across-front), as a block's does.
   * `armholeIn` is then unused.
   */
  armhole?: { inset: number; frontScoop: number }
}

function neckPoints(spec: BodiceSpec, dip: number, style: BodiceSpec['neck']): PatternPoint[] {
  const { neckHalf, neckY } = spec

  if (style === 'square') {
    return [point('neckR', neckHalf, neckY), point('neckRb', neckHalf, neckY - dip), point('neckLb', -neckHalf, neckY - dip), point('neckL', -neckHalf, neckY)]
  }

  if (style === 'v') {
    return [point('neckR', neckHalf, neckY), point('neckC', 0, neckY - dip), point('neckL', -neckHalf, neckY)]
  }

  const handle = round(neckHalf * 0.6)
  const drop = round(Math.min(dip * 0.5, 40))
  return [
    point('neckR', neckHalf, neckY, { ho: [0, -drop] }),
    point('neckC', 0, neckY - dip, { k: 's', hi: [handle, 0], ho: [-handle, 0] }),
    point('neckL', -neckHalf, neckY, { hi: [0, -drop] }),
  ]
}

type Vec = [number, number]

const unit = ([x, y]: Vec): Vec => {
  const length = Math.hypot(x, y) || 1
  return [x / length, y / length]
}

/**
 * The right armhole drafted as a curve, underarm up to shoulder (the
 * outline's own direction): `armR`, its narrowest point `armRm`, `shR`,
 * with their handles. The left side is its mirror image.
 */
function draftedArmhole(spec: BodiceSpec, scoop: number): [PatternPoint, PatternPoint, PatternPoint] {
  const { inset, frontScoop } = spec.armhole!
  const underarm: Vec = [spec.armpitHalf, spec.armpitY]
  const shoulder: Vec = [spec.shoulderHalf, spec.shoulderY]
  // The narrowest point: the across-back (or, scooped, the across-front), two fifths of the way up.
  const middle: Vec = [spec.shoulderHalf - inset - scoop * frontScoop, spec.armpitY + (spec.shoulderY - spec.armpitY) * 0.4]
  // Square to the shoulder line, heading up and out into the shoulder point.
  const along = unit([spec.neckHalf - spec.shoulderHalf, spec.neckY - spec.shoulderY])
  const intoShoulder: Vec = along[0] < 0 ? [-along[1], along[0]] : [along[1], -along[0]]
  const arrive = intoShoulder[1] > 0 ? intoShoulder : ([-intoShoulder[0], -intoShoulder[1]] as Vec)
  // Through the narrowest point nearly straight up, leaning toward the shoulder.
  const through = unit([(shoulder[0] - middle[0]) * 0.5, shoulder[1] - middle[1]])
  const lower = Math.hypot(middle[0] - underarm[0], middle[1] - underarm[1])
  const upper = Math.hypot(shoulder[0] - middle[0], shoulder[1] - middle[1])
  const out = round((underarm[0] - middle[0]) * 0.55)

  return [
    // Leaves the underarm square to the side seam (straight in, across).
    point('armR', underarm[0], underarm[1], { ho: [-out, 0] }),
    point('armRm', middle[0], middle[1], {
      k: 's',
      hi: [round(-through[0] * lower * 0.45), round(-through[1] * lower * 0.45)],
      ho: [round(through[0] * upper * 0.4), round(through[1] * upper * 0.4)],
    }),
    point('shR', shoulder[0], shoulder[1], { hi: [round(-arrive[0] * upper * 0.3), round(-arrive[1] * upper * 0.3)] }),
  ]
}

/** A right-side point as its left-side twin: x flipped, and its handles swapped (the outline runs the other way there). */
function leftTwin(right: PatternPoint, id: string): PatternPoint {
  const twin: PatternPoint = { id, x: -right.x + 0, y: right.y }

  if (right.k) {
    twin.k = right.k
  }

  if (right.ho) {
    twin.hi = [-right.ho[0] + 0, right.ho[1]]
  }

  if (right.hi) {
    twin.ho = [-right.hi[0] + 0, right.hi[1]]
  }

  return twin
}

function bodiceOutline(spec: BodiceSpec, dip: number, style: BodiceSpec['neck'], scoop = 0): PatternPoint[] {
  const midX = (spec.armpitHalf + spec.shoulderHalf) / 2 - spec.armholeIn
  const midY = (spec.armpitY + spec.shoulderY) / 2
  const waist = spec.waist
  const [armR, armRm, shR] = spec.armhole
    ? draftedArmhole(spec, scoop)
    : [point('armR', spec.armpitHalf, spec.armpitY), point('armRm', midX, midY, { k: 's' }), point('shR', spec.shoulderHalf, spec.shoulderY)]
  return [
    point('hemL', -spec.hemHalf, 0),
    point('hemR', spec.hemHalf, 0),
    ...(waist ? [point('waistR', waist.half, waist.y)] : []),
    armR,
    armRm,
    shR,
    ...neckPoints(spec, dip, style),
    spec.armhole ? leftTwin(shR, 'shL') : point('shL', -spec.shoulderHalf, spec.shoulderY),
    spec.armhole ? leftTwin(armRm, 'armLm') : point('armLm', -midX, midY, { k: 's' }),
    spec.armhole ? leftTwin(armR, 'armL') : point('armL', -spec.armpitHalf, spec.armpitY),
    ...(waist ? [point('waistL', -waist.half, waist.y)] : []),
  ]
}

function bodiceRoles(outline: PatternPoint[]): PatternPiece['roles'] {
  const has = (id: string) => outline.some((p) => p.id === id)
  const neck = outline.filter((p) => p.id.startsWith('neck')).map((p) => p.id)
  return {
    hem: ['hemL', 'hemR'],
    side: ['hemL', 'hemR', ...(has('waistR') ? ['waistR', 'waistL'] : [])],
    armhole: ['armR', 'armL'],
    shoulder: ['shR', 'shL'],
    neck,
    ...(has('waistR') ? { waist: ['waistR', 'waistL'] } : {}),
  }
}

/** Front and back of an upper body, sewn at the sides and shoulders. */
export function bodice({
  spec,
  prefix = '',
  panels = { front: 'front', back: 'back' },
  labels = { front: 'Front', back: 'Back' },
  fabric,
  lift = 0,
}: {
  spec: BodiceSpec
  prefix?: string
  panels?: { front: string; back: string }
  labels?: { front: string; back: string }
  fabric?: PatternFabric
  /** Millimetres the pieces start in front of and behind the body. */
  lift?: number
}): Part {
  const front = `${prefix}front`
  const back = `${prefix}back`
  // A drafted armhole scoops deeper on the front.
  const frontOutline = bodiceOutline(spec, spec.frontNeckDip, spec.neck, 1)
  const backOutline = bodiceOutline(spec, spec.backNeckDip, spec.backNeck ?? (spec.neck === 'square' ? 'square' : 'round'))
  const place = (anchor: 'front' | 'back'): PatternPlacement => ({ anchor, wrap: 'plane', offset: [0, -spec.shoulderY, 100 + lift], rot: 0 })
  const neckEnds = (outline: PatternPoint[]) => [outline.find((p) => p.id === 'neckR')!.id, outline.find((p) => p.id === 'neckL')!.id]
  const [fNeckR, fNeckL] = neckEnds(frontOutline)
  const [bNeckR, bNeckL] = neckEnds(backOutline)

  return {
    pieces: [
      piece({ id: front, panel: panels.front, label: labels.front, outline: frontOutline, roles: bodiceRoles(frontOutline), place: place('front'), fabric }),
      piece({ id: back, panel: panels.back, label: labels.back, outline: backOutline, roles: bodiceRoles(backOutline), place: place('back'), fabric }),
    ],
    seams: [
      // Front +x and back −x are the wearer's left.
      { id: `${prefix}sideL`, kind: 'sew', a: { piece: front, from: 'hemR', to: 'armR' }, b: { piece: back, from: 'armL', to: 'hemL' } },
      { id: `${prefix}sideR`, kind: 'sew', a: { piece: front, from: 'armL', to: 'hemL' }, b: { piece: back, from: 'hemR', to: 'armR' } },
      { id: `${prefix}shoulderL`, kind: 'sew', a: { piece: front, from: 'shR', to: fNeckR! }, b: { piece: back, from: bNeckL!, to: 'shL' } },
      { id: `${prefix}shoulderR`, kind: 'sew', a: { piece: front, from: fNeckL!, to: 'shL' }, b: { piece: back, from: 'shR', to: bNeckR! } },
    ],
  }
}

// --- Sleeve ------------------------------------------------------------------

export type SleeveSpec = {
  /** Cap top to cuff. */
  length: number
  cuffHalf: number
  /** How far the cap rises above its corners. */
  capHeight: number
  /**
   * A cap drafted from its armholes (the tee from its patternVersion 2) in
   * place of one symmetric arc: each half its own width, eased `ease` (a
   * fraction) longer than its own armhole; an S-curve that leaves the
   * underarm square to the underarm seam, the front half hollower there
   * than the back. The cuff sits centred under the cap's width, so the
   * underarm seam's two sides stay equal.
   */
  drafted?: { ease: number }
}

/** A drafted cap's underarm handles, as a share of each half's width: the front hollower. */
const CAP_HOLLOW = { front: 0.5, back: 0.32 } as const
/** Its crown handle, as a share of each half's width. */
const CAP_CROWN = 0.42

/** A cap drafted from the front and back armholes (`SleeveSpec.drafted`). */
function draftedSleeveOutline(spec: SleeveSpec, armholes: { front: number; back: number }): PatternPoint[] {
  const capY = spec.length - spec.capHeight
  const ease = 1 + spec.drafted!.ease
  const half = (side: 'front' | 'back', width: number): PatternPoint[] => {
    const sign = side === 'front' ? 1 : -1
    const corner = point(side === 'front' ? 'capR' : 'capL', sign * width, capY)
    const top = point('capMid', 0, spec.length)
    // In from the underarm, level; over the crown, level.
    return side === 'front'
      ? [{ ...corner, ho: [-round(width * CAP_HOLLOW.front), 0] }, { ...top, hi: [round(width * CAP_CROWN), 0] }]
      : [{ ...top, ho: [-round(width * CAP_CROWN), 0] }, { ...corner, hi: [round(width * CAP_HOLLOW.back), 0] }]
  }
  const solve = (side: 'front' | 'back', target: number) => {
    let low = 20
    let high = 800

    for (let i = 0; i < 30; i += 1) {
      const mid = (low + high) / 2
      const outline = half(side, mid)
      const [from, to] = side === 'front' ? ['capR', 'capMid'] : ['capMid', 'capL']
      // The half alone, closed by a straight line back: its run is the curve.
      if (runLength(outline, from, to) < target * ease) {
        low = mid
      } else {
        high = mid
      }
    }

    return low
  }
  const front = round(solve('front', armholes.front))
  const back = round(solve('back', armholes.back))
  const [capR, frontTop] = half('front', front) as [PatternPoint, PatternPoint]
  const [backTop, capL] = half('back', back) as [PatternPoint, PatternPoint]
  const shift = (front - back) / 2

  return [
    point('cuffL', shift - spec.cuffHalf, 0),
    point('cuffR', shift + spec.cuffHalf, 0),
    capR,
    { ...frontTop, k: 's', ho: backTop.ho },
    capL,
  ]
}

/** A sleeve cap whose half matches `armhole` millimetres, eased a little. */
function sleeveOutline(spec: SleeveSpec, armhole: number): PatternPoint[] {
  const capY = spec.length - spec.capHeight
  const build = (half: number) => {
    const handle = round(half * 0.55)
    return [
      point('cuffL', -spec.cuffHalf, 0),
      point('cuffR', spec.cuffHalf, 0),
      point('capR', half, capY),
      point('capMid', 0, spec.length, { k: 's', hi: [handle, 0], ho: [-handle, 0] }),
      point('capL', -half, capY),
    ]
  }

  // Widen the cap until each half is 2% longer than its armhole (ease).
  let low = 20
  let high = 800

  for (let i = 0; i < 30; i += 1) {
    const mid = (low + high) / 2

    if (runLength(build(mid), 'capR', 'capMid') < armhole * 1.02) {
      low = mid
    } else {
      high = mid
    }
  }

  return build(low)
}

/**
 * Two set-in sleeves (the left mirrors the right) sewn into a bodice's
 * armholes. On both, the capR half faces the front.
 */
export function sleeves({
  spec,
  front,
  back,
  fabric,
}: {
  spec: SleeveSpec
  front: PatternPiece
  back: PatternPiece
  fabric?: PatternFabric
}): Part {
  const armhole = Math.max(runLength(front.outline!, 'armR', 'shR'), runLength(back.outline!, 'shL', 'armL'))
  const outline = spec.drafted
    ? draftedSleeveOutline(spec, { front: runLength(front.outline!, 'armR', 'shR'), back: runLength(back.outline!, 'shL', 'armL') })
    : sleeveOutline(spec, armhole)
  const place = (side: 'left' | 'right'): PatternPlacement => ({ anchor: `arm-${side}`, wrap: 'cylinder', offset: [0, 30, 12], rot: 0 })
  const roles = { cuff: ['cuffL', 'cuffR'], armhole: ['capR', 'capL'] }

  return {
    pieces: [
      piece({ id: 'sleeveR', panel: 'right', label: 'Right sleeve', outline, roles, place: place('right'), fabric }),
      { id: 'sleeveL', panel: 'left', label: 'Left sleeve', panelOrigin: [0, 0], mirrorOf: 'sleeveR', roles, place: place('left'), ...(fabric ? { fabric } : {}) },
    ],
    seams: [
      { id: 'capFrontL', kind: 'ease', a: { piece: front.id, from: 'armR', to: 'shR' }, b: { piece: 'sleeveL', from: 'capMid', to: 'capR' } },
      { id: 'capBackL', kind: 'ease', a: { piece: back.id, from: 'shL', to: 'armL' }, b: { piece: 'sleeveL', from: 'capL', to: 'capMid' } },
      { id: 'capFrontR', kind: 'ease', a: { piece: front.id, from: 'shL', to: 'armL' }, b: { piece: 'sleeveR', from: 'capR', to: 'capMid' } },
      { id: 'capBackR', kind: 'ease', a: { piece: back.id, from: 'armR', to: 'shR' }, b: { piece: 'sleeveR', from: 'capMid', to: 'capL' } },
      { id: 'underR', kind: 'sew', a: { piece: 'sleeveR', from: 'cuffR', to: 'capR' }, b: { piece: 'sleeveR', from: 'capL', to: 'cuffL' } },
      { id: 'underL', kind: 'sew', a: { piece: 'sleeveL', from: 'capR', to: 'cuffR' }, b: { piece: 'sleeveL', from: 'cuffL', to: 'capL' } },
    ],
  }
}

// --- Hood --------------------------------------------------------------------

/**
 * Two hood halves sewn over the crown and into a round neckline. The left
 * half is drawn as seen from the left: the face opening at x = 0, the nape
 * at the far end of its bottom edge.
 */
export function hood({ front, back, height }: { front: PatternPiece; back: PatternPiece; height: number }): Part {
  const frontHalf = runLength(front.outline!, 'neckR', 'neckC')
  const backHalf = runLength(back.outline!, 'neckC', 'neckL')
  const depth = frontHalf + backHalf
  const outline = [
    point('hfB', 0, 0),
    point('hSide', frontHalf, 0),
    point('hbB', depth, 0),
    point('hCrown', depth + 40, height * 0.55, { k: 's', hi: [10, -90], ho: [-10, 90] }),
    point('hTop', depth * 0.45, height, { k: 's', hi: [110, 0], ho: [-110, 0] }),
    point('hfT', 0, height * 0.8),
  ]
  const place = (anchor: 'side-left' | 'side-right'): PatternPlacement => ({ anchor, wrap: 'plane', offset: [-100, 30, 130], rot: 0 })
  const roles = { hood: ['hfT', 'hTop', 'hCrown'] }

  return {
    pieces: [
      piece({ id: 'hoodL', panel: 'hood-left', label: 'Hood, left side', outline, roles, place: place('side-left'), fabric: 'fleece' }),
      {
        id: 'hoodR',
        panel: 'hood-right',
        label: 'Hood, right side',
        panelOrigin: [0, 0],
        mirrorOf: 'hoodL',
        roles,
        place: { ...place('side-right'), offset: [100, 30, 130] },
        fabric: 'fleece',
      },
    ],
    seams: [
      { id: 'crown', kind: 'sew', a: { piece: 'hoodL', from: 'hbB', to: 'hfT' }, b: { piece: 'hoodR', from: 'hfT', to: 'hbB' } },
      { id: 'hoodFrontL', kind: 'sew', a: { piece: 'hoodL', from: 'hfB', to: 'hSide' }, b: { piece: front.id, from: 'neckR', to: 'neckC' } },
      { id: 'hoodBackL', kind: 'sew', a: { piece: 'hoodL', from: 'hSide', to: 'hbB' }, b: { piece: back.id, from: 'neckC', to: 'neckL' } },
      { id: 'hoodFrontR', kind: 'sew', a: { piece: 'hoodR', from: 'hSide', to: 'hfB' }, b: { piece: front.id, from: 'neckC', to: 'neckL' } },
      { id: 'hoodBackR', kind: 'sew', a: { piece: 'hoodR', from: 'hbB', to: 'hSide' }, b: { piece: back.id, from: 'neckR', to: 'neckC' } },
    ],
  }
}

// --- Skirt -------------------------------------------------------------------

export type SkirtSpec = {
  /** Hem to waist. */
  length: number
  waistHalf: number
  hipHalf: number
  /** Hem to hip line. */
  hipY: number
  hemHalf: number
  /** Where the waist sits on the body, metres up from the floor. */
  waistAt: number
}

/** A two-piece skirt hung from the waist. */
export function skirt({ spec, panels = { front: 'front', back: 'back' }, fabric }: { spec: SkirtSpec; panels?: { front: string; back: string }; fabric?: PatternFabric }): Part {
  const outline = [
    point('hemL', -spec.hemHalf, 0),
    point('hemR', spec.hemHalf, 0),
    point('hipR', spec.hipHalf, spec.hipY, { k: 's' }),
    point('waistR', spec.waistHalf, spec.length),
    point('waistL', -spec.waistHalf, spec.length),
    point('hipL', -spec.hipHalf, spec.hipY, { k: 's' }),
  ]
  const roles = { hem: ['hemL', 'hemR'], side: ['hemL', 'hemR'], waist: ['waistR', 'waistL'] }
  // The hip anchor sits 0.92 m up; the waist lands at `waistAt`.
  const offsetY = round(spec.waistAt * 1000 - 920 - spec.length)
  const place = (anchor: 'hip-front' | 'hip-back'): PatternPlacement => ({ anchor, wrap: 'plane', offset: [0, offsetY, 110], rot: 0 })

  return {
    pieces: [
      piece({ id: 'skirtFront', panel: panels.front, label: 'Skirt front', outline, roles, place: place('hip-front'), fabric }),
      piece({ id: 'skirtBack', panel: panels.back, label: 'Skirt back', outline, roles, place: place('hip-back'), fabric }),
    ],
    seams: [
      { id: 'skirtSideL', kind: 'sew', a: { piece: 'skirtFront', from: 'hemR', to: 'waistR' }, b: { piece: 'skirtBack', from: 'waistL', to: 'hemL' } },
      { id: 'skirtSideR', kind: 'sew', a: { piece: 'skirtFront', from: 'waistL', to: 'hemL' }, b: { piece: 'skirtBack', from: 'hemR', to: 'waistR' } },
    ],
  }
}

// --- Trousers ----------------------------------------------------------------

export type TrouserSpec = {
  /** Hem to waist. */
  length: number
  waistHalf: number
  hipHalf: number
  hipY: number
  /** Hem to crotch. */
  crotchY: number
  /** Outer and inner x of each leg at the hem. */
  cuffOuter: number
  cuffInner: number
  waistAt: number
}

/** Trousers as a front and a back, each spanning both legs. */
export function trousers({ spec, panels = { front: 'front', back: 'back' }, fabric }: { spec: TrouserSpec; panels?: { front: string; back: string }; fabric?: PatternFabric }): Part {
  const outline = [
    point('cuffLo', -spec.cuffOuter, 0),
    point('cuffLi', -spec.cuffInner, 0),
    point('crotch', 0, spec.crotchY),
    point('cuffRi', spec.cuffInner, 0),
    point('cuffRo', spec.cuffOuter, 0),
    point('hipR', spec.hipHalf, spec.hipY, { k: 's' }),
    point('waistR', spec.waistHalf, spec.length),
    point('waistL', -spec.waistHalf, spec.length),
    point('hipL', -spec.hipHalf, spec.hipY, { k: 's' }),
  ]
  const roles = { hem: ['cuffLo', 'cuffLi', 'cuffRi', 'cuffRo'], waist: ['waistR', 'waistL'] }
  const offsetY = round(spec.waistAt * 1000 - 920 - spec.length)
  const place = (anchor: 'hip-front' | 'hip-back'): PatternPlacement => ({ anchor, wrap: 'plane', offset: [0, offsetY, 110], rot: 0 })

  return {
    pieces: [
      piece({ id: 'trouserFront', panel: panels.front, label: 'Trousers front', outline, roles, place: place('hip-front'), fabric }),
      piece({ id: 'trouserBack', panel: panels.back, label: 'Trousers back', outline, roles, place: place('hip-back'), fabric }),
    ],
    seams: [
      { id: 'outseamL', kind: 'sew', a: { piece: 'trouserFront', from: 'cuffRo', to: 'waistR' }, b: { piece: 'trouserBack', from: 'waistL', to: 'cuffLo' } },
      { id: 'outseamR', kind: 'sew', a: { piece: 'trouserFront', from: 'waistL', to: 'cuffLo' }, b: { piece: 'trouserBack', from: 'cuffRo', to: 'waistR' } },
      { id: 'inseamL', kind: 'sew', a: { piece: 'trouserFront', from: 'crotch', to: 'cuffRi' }, b: { piece: 'trouserBack', from: 'cuffLi', to: 'crotch' } },
      { id: 'inseamR', kind: 'sew', a: { piece: 'trouserFront', from: 'cuffLi', to: 'crotch' }, b: { piece: 'trouserBack', from: 'crotch', to: 'cuffRi' } },
    ],
  }
}

// --- Frames ------------------------------------------------------------------

export type PatternFrame = { width: number; height: number; mirrorX?: boolean }

/**
 * Lays each panel's pieces into a fixed print frame: stacked top to bottom
 * in the order given (higher on the body first), centred, with a margin,
 * and widened or heightened to the panel's aspect (width / height) so a
 * print keeps its proportions. Sets each piece's `panelOrigin`.
 */
export function layoutFrames({
  pieces,
  aspects,
  margin = 0.15,
  gap,
}: {
  pieces: PatternPiece[]
  aspects: Record<string, number>
  margin?: number
  /**
   * Millimetres between stacked pieces; left out, the margin's. A garment
   * whose band is sewn to its hem lays the band right under it (0), so a
   * print or a front zip runs on across the seam.
   */
  gap?: number
}): Record<string, PatternFrame> {
  const frames: Record<string, PatternFrame> = {}
  const drawn = new Map(pieces.filter((p) => p.outline).map((p) => [p.id, p.outline!]))
  const outlineOf = (p: PatternPiece) => p.outline ?? mirrorOutline(drawn.get(p.mirrorOf!) ?? [])
  const panels = [...new Set(pieces.map((p) => p.panel))]

  for (const panel of panels) {
    const members = pieces.filter((p) => p.panel === panel)
    const boxes = members.map((p) => {
      const points = flattenOutline({ outline: outlineOf(p) }).points
      const xs = points.map(([x]) => x)
      const ys = points.map(([, y]) => y)
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
    })
    const contentWidth = Math.max(...boxes.map((b) => b.maxX - b.minX))
    const contentHeight = boxes.reduce((sum, b) => sum + (b.maxY - b.minY), 0)
    const pad = Math.max(contentWidth, contentHeight) * margin
    const between = gap ?? pad
    let width = contentWidth + pad * 2
    let height = contentHeight + pad * 2 + between * (members.length - 1)
    const aspect = aspects[panel] ?? width / height

    if (width / height < aspect) {
      width = height * aspect
    } else {
      height = width / aspect
    }

    width = round(width)
    height = round(height)
    let top = height - (height - contentHeight - between * (members.length - 1)) / 2

    members.forEach((member, index) => {
      const box = boxes[index]!
      const boxHeight = box.maxY - box.minY
      const originX = round(width / 2 - (box.minX + box.maxX) / 2)
      const originY = round(top - boxHeight - box.minY)
      member.panelOrigin = [originX, originY] as Pair
      top -= boxHeight + between
    })

    // A back panel reads as if seen through the body from the front.
    const mirrorX = members.every((p) => p.place.anchor === 'back' || p.place.anchor === 'hip-back')
    frames[panel] = { width, height, ...(mirrorX ? { mirrorX: true } : {}) }
  }

  return frames
}

// --- Bands -------------------------------------------------------------------

export type BandSpec = {
  /** Half the band's length, laid flat (a hem band's front or back half; a cuff's half round). */
  half: number
  /** How deep the band is, seam to edge. */
  height: number
}

function bandOutline({ half, height }: BandSpec): PatternPoint[] {
  return [point('bandBL', -half, 0), point('bandBR', half, 0), point('bandTR', half, height), point('bandTL', -half, height)]
}

/** A band's free edge is its hem (a cuff's too: grading fits a band to the edge it is sewn to, where a `cuff` role would read it as a sleeve). */
const BAND_ROLES = { hem: ['bandBL', 'bandBR'] }

/**
 * A rib band sewn round a bodice's hem (a bomber's waistband): a front and
 * a back half, sewn at the sides, the bodice's hem gathered into it when
 * the band is the shorter (`ease`). Placed just under the bodice, so it
 * starts where it is sewn.
 */
export function hemBand({ spec, front, back, shoulderY, fabric, lift = 0 }: { spec: BandSpec; front: PatternPiece; back: PatternPiece; shoulderY: number; fabric?: PatternFabric; lift?: number }): Part {
  const outline = bandOutline(spec)
  const place = (anchor: 'front' | 'back'): PatternPlacement => ({ anchor, wrap: 'plane', offset: [0, -shoulderY - spec.height, 100 + lift], rot: 0 })
  const hemOf = (host: PatternPiece) => {
    const hemL = host.outline!.find((p) => p.id === 'hemL')!
    const hemR = host.outline!.find((p) => p.id === 'hemR')!
    return hemR.x - hemL.x
  }
  const gather = (host: PatternPiece) => Math.max(0, Math.round(hemOf(host) - spec.half * 2))
  const seam = (id: string, host: PatternPiece, band: string): PatternSeam => {
    const ease = gather(host)
    return { id, kind: ease > 0 ? 'ease' : 'sew', a: { piece: host.id, from: 'hemL', to: 'hemR' }, b: { piece: band, from: 'bandTR', to: 'bandTL' }, ...(ease > 0 ? { ease } : {}) }
  }

  return {
    pieces: [
      piece({ id: 'bandFront', panel: front.panel, label: 'Hem band, front', outline, roles: BAND_ROLES, place: place('front'), fabric }),
      piece({ id: 'bandBack', panel: back.panel, label: 'Hem band, back', outline: bandOutline(spec), roles: BAND_ROLES, place: place('back'), fabric }),
    ],
    seams: [
      seam('bandHemFront', front, 'bandFront'),
      seam('bandHemBack', back, 'bandBack'),
      { id: 'bandSideL', kind: 'sew', a: { piece: 'bandFront', from: 'bandBR', to: 'bandTR' }, b: { piece: 'bandBack', from: 'bandTL', to: 'bandBL' } },
      { id: 'bandSideR', kind: 'sew', a: { piece: 'bandFront', from: 'bandTL', to: 'bandBL' }, b: { piece: 'bandBack', from: 'bandBR', to: 'bandTR' } },
    ],
  }
}

/**
 * A rib cuff on each sleeve (`sleeves`' `sleeveR` and its mirror `sleeveL`),
 * the sleeve's end gathered into it when the cuff is the shorter. Laid round
 * the arm just past the sleeve's end.
 */
export function cuffs({ spec, sleeve, fabric }: { spec: BandSpec; sleeve: { piece: PatternPiece; length: number }; fabric?: PatternFabric }): Part {
  const outline = bandOutline(spec)
  const cuffL = sleeve.piece.outline!.find((p) => p.id === 'cuffL')!
  const cuffR = sleeve.piece.outline!.find((p) => p.id === 'cuffR')!
  const ease = Math.max(0, Math.round(cuffR.x - cuffL.x - spec.half * 2))
  const place = (side: 'left' | 'right'): PatternPlacement => ({ anchor: `arm-${side}`, wrap: 'cylinder', offset: [0, 30 + sleeve.length, 12], rot: 0 })
  const join = (id: string, a: PatternSeam['a'], b: PatternSeam['b']): PatternSeam => ({ id, kind: ease > 0 ? 'ease' : 'sew', a, b, ...(ease > 0 ? { ease } : {}) })

  return {
    pieces: [
      piece({ id: 'cuffBandR', panel: sleeve.piece.panel, label: 'Right cuff', outline, roles: BAND_ROLES, place: place('right'), fabric }),
      { id: 'cuffBandL', panel: 'left', label: 'Left cuff', panelOrigin: [0, 0], mirrorOf: 'cuffBandR', roles: BAND_ROLES, place: place('left'), ...(fabric ? { fabric } : {}) },
    ],
    seams: [
      join('cuffSeamR', { piece: 'sleeveR', from: 'cuffL', to: 'cuffR' }, { piece: 'cuffBandR', from: 'bandTR', to: 'bandTL' }),
      join('cuffSeamL', { piece: 'sleeveL', from: 'cuffR', to: 'cuffL' }, { piece: 'cuffBandL', from: 'bandTL', to: 'bandTR' }),
      { id: 'cuffUnderR', kind: 'sew', a: { piece: 'cuffBandR', from: 'bandBR', to: 'bandTR' }, b: { piece: 'cuffBandR', from: 'bandTL', to: 'bandBL' } },
      { id: 'cuffUnderL', kind: 'sew', a: { piece: 'cuffBandL', from: 'bandTR', to: 'bandBR' }, b: { piece: 'cuffBandL', from: 'bandBL', to: 'bandTL' } },
    ],
  }
}
