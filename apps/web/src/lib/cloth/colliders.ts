/**
 * The mannequin as simple collision shapes for the cloth solver, in the
 * avatar's own frame (metres, y up, the wearer facing +z). The numbers
 * mirror `createProceduralAvatar` in `avatar-geometry.ts` at base
 * measurements, so draped cloth sits on the body the studio draws.
 */
export type Vec3 = readonly [number, number, number]

/**
 * A capsule from `a` to `b` with radius `r`, squashed about its midpoint
 * by `s` along the world axes (the mannequin's torso and hips are shallow
 * ellipses, not circles).
 */
export type Capsule = {
  name: string
  a: Vec3
  b: Vec3
  r: number
  s: Vec3
  /** Contact friction here, 0 (slides) to 1 (holds); the solver's default when absent. */
  friction?: number
}

/** Cloth resting on the shoulders or hips (a strap, a waistband) stays put. */
const SHOULDER_FRICTION = 0.95

const SLEEVE_PIVOT_X = 0.215
const SHOULDER_Y = 1.44
const ARM_DROP = 0.42 - 0.08

/**
 * How round the drape body is front to back (client feedback, 11 Dec,
 * clip 11: a sketched garment had no depth from the side).
 * - flat: the mannequin as it was, a chest 34 cm wide but 12 cm deep, a
 *   hip 13 cm deep, the depth the avatars are drawn at.
 * - round: the GLB bake's dress form, a chest 20 cm and hips 22 cm deep
 *   with a 71 cm waist between (`ROUND_WAIST`); torso pieces start wrapped
 *   round it (`place.ts`) and normals are shared across seams
 *   (`drape-job.ts`). Drape engine 3 (`solver.ts`).
 * Round unless `VITE_FLP_ROUND_DRAPE=false` (`DRAPE_SHAPE`; on by default
 * since 14 Dec), so it can be turned off; meshes stored by engine 2 keep
 * loading either way.
 */
export type DrapeShape = 'flat' | 'round'

export const DRAPE_SHAPE: DrapeShape = readEnv('VITE_FLP_ROUND_DRAPE') === 'false' ? 'flat' : 'round'

function readEnv(name: string): string | undefined {
  // `import.meta.env` is Vite's (the app, its worker, Vitest); a plain Node script has none.
  return (import.meta as { env?: Record<string, string | undefined> }).env?.[name]
}

/** The torso's and hips' depth as a share of their width (`Capsule.s[2]`). */
export const BODY_DEPTH: Record<DrapeShape, { torso: number; hips: number }> = {
  flat: { torso: 0.34, hips: 0.42 },
  round: { torso: 0.6, hips: 0.74 },
}

/**
 * The round body's waist, as the GLB bake's dress form has it
 * (`BAKE_WAIST`, scripts/pattern-bake-finish.mjs; kept in step by hand,
 * no test holds the two together). Deepening the torso and hips capsules
 * alone deepens their round ends too, and those ends are the waist: 86 cm round where the dress's
 * 70 cm waist seam hangs, which held it stretched and swelled the bodice
 * over it like a belly (beta, 7 Dec). So the chest keeps its depth down to
 * `chestTo`, tapers like a torso (an upright ellipsoid) to a 71 cm waist,
 * and the hips flare out below it.
 */
const ROUND_WAIST = {
  chestTo: 1.2,
  taper: { y: 1.2, stretch: 1.6 },
  waist: { from: 0.93, to: 1.1, r: 0.15, s: [0.9, 1, 0.58] as Vec3 },
}

/**
 * The round body's seat: the hips keep their 22 cm depth and their flare up
 * to the waist, but end at 0.77 m, where the legs part, instead of 0.69 m.
 * A capsule's ends are as deep as its middle, so the bake's hips (and this
 * body's, to 14 Dec) hung a 22 cm ball between the thighs, 6 cm below the
 * crotch the sketch reader draws: sketched shorts and trousers were pulled
 * up round it, a bulge under the waistband with the legs splayed like a
 * skirt (14 Dec). Spanning 0.86 to 0.905 m, squashed to 0.6 of its radius
 * upright, the hips keep their 90 cm round from 0.86 to 0.9 m and are
 * fuller above (88 cm at 0.92 m, against 82; 78 at 0.95 m, against 72),
 * which holds a skirt's or a coat's waist where it hung: a seat that kept
 * the old girth above 0.86 m let the D1 dress's skirt slide 3 cm and the
 * coat's rib collar twist (`templates.test.ts`, `rib-collar.test.ts`).
 * The GLB bake keeps its own form (`bakeColliders`): its trousers are a
 * template's, baked and checked apart.
 */
const ROUND_SEAT = { from: 0.86, to: 0.905, stretch: 0.6 }

/** The flat body's capsules made round: deeper, with a waist (`ROUND_WAIST`). */
function rounded(capsules: Capsule[]): Capsule[] {
  const depth = BODY_DEPTH.round
  const out: Capsule[] = []

  for (const capsule of capsules) {
    if (capsule.name === 'torso') {
      const [x, , z] = capsule.a
      out.push(
        { ...capsule, a: [x, Math.max(capsule.a[1], ROUND_WAIST.chestTo), z], s: [capsule.s[0], capsule.s[1], depth.torso] },
        { name: 'taper', a: [x, ROUND_WAIST.taper.y, z], b: [x, ROUND_WAIST.taper.y, z], r: capsule.r, s: [capsule.s[0], ROUND_WAIST.taper.stretch, depth.torso] },
        { name: 'waist', a: [x, ROUND_WAIST.waist.from, z], b: [x, ROUND_WAIST.waist.to, z], r: ROUND_WAIST.waist.r, s: ROUND_WAIST.waist.s },
      )
    } else if (capsule.name === 'hips') {
      const [x, , z] = capsule.a
      out.push({ ...capsule, a: [x, ROUND_SEAT.from, z], b: [x, ROUND_SEAT.to, z], s: [capsule.s[0], ROUND_SEAT.stretch, depth.hips] })
    } else if (capsule.name.startsWith('bust-')) {
      // On the front of the deeper chest.
      out.push({ ...capsule, a: [capsule.a[0], capsule.a[1], 0.06], b: [capsule.b[0], capsule.b[1], 0.06], s: [capsule.s[0], capsule.s[1], 0.75] })
    } else {
      out.push(capsule)
    }
  }

  return out
}

export type ColliderBuild = 'male' | 'female' | 'neutral'

/** +x is the wearer's left, as everywhere in the studio. */
export type BodySide = 'left' | 'right'

function sideSign(side: BodySide) {
  return side === 'left' ? 1 : -1
}

function arm(side: BodySide): Capsule {
  const sign = sideSign(side)
  const dirX = sign * Math.sin(ARM_DROP)
  const dirY = -Math.cos(ARM_DROP)
  const start = 0.05
  const length = 0.5
  const sx = sign * SLEEVE_PIVOT_X + dirX * start
  const sy = SHOULDER_Y + dirY * start

  return {
    name: `arm-${side}`,
    a: [sx, sy, 0],
    b: [sx + dirX * length, sy + dirY * length, 0],
    r: 0.042,
    s: [1, 1, 1],
  }
}

/** The hand: a long sleeve gathers at the wrist instead of sliding off. */
function hand(side: BodySide): Capsule {
  const sign = sideSign(side)
  const dirX = sign * Math.sin(ARM_DROP)
  const dirY = -Math.cos(ARM_DROP)
  const reach = 0.05 + 0.5 + 0.08
  const at: Vec3 = [sign * SLEEVE_PIVOT_X + dirX * reach, SHOULDER_Y + dirY * reach, 0]
  return { name: `hand-${side}`, a: at, b: at, r: 0.05, s: [0.8, 1.2, 0.6] }
}

/** The arm's axis, for wrapping a sleeve around it before the drape. */
export function armAxis(side: BodySide) {
  const sign = sideSign(side)
  const dirX = sign * Math.sin(ARM_DROP)
  const dirY = -Math.cos(ARM_DROP)

  return {
    origin: [sign * SLEEVE_PIVOT_X, SHOULDER_Y, 0] as Vec3,
    /** Down the arm. */
    dir: [dirX, dirY, 0] as Vec3,
    /** Away from the body, square to the arm. */
    out: [sign * Math.cos(ARM_DROP), Math.sin(ARM_DROP), 0] as Vec3,
  }
}

export const BODY_LANDMARKS = {
  shoulderY: SHOULDER_Y,
  shoulderX: SLEEVE_PIVOT_X,
  hipY: 0.92,
  neckY: 1.44,
  headY: 1.72,
  legX: 0.078,
} as const

/**
 * The body garments drape on: the mannequin's shapes, made a little more
 * like a dress form so garments hang as they would in a shop. The hips
 * are wider than the waist (a waistband holds) and the shoulders reach
 * the arms (a strap can't slip into the gap). It's the drape body, not
 * the one drawn; the studio shows the garment alone or seated on a preset.
 */
export function bodyColliders({ build = 'neutral', shape = DRAPE_SHAPE }: { build?: ColliderBuild; shape?: DrapeShape } = {}): Capsule[] {
  const depth = BODY_DEPTH.flat
  const torsoX = build === 'female' ? 0.9 : build === 'male' ? 1.04 : 1
  const hipX = build === 'female' ? 1.22 : build === 'male' ? 1.08 : 1.14
  const shoulderSpan = 0.15 * (build === 'female' ? 0.92 : build === 'male' ? 1.05 : 1)
  const capsules: Capsule[] = [
    { name: 'leg-left', a: [0.078, 0.1, 0], b: [0.078, 0.84, 0], r: 0.056, s: [1, 1, 1] },
    { name: 'leg-right', a: [-0.078, 0.1, 0], b: [-0.078, 0.84, 0], r: 0.056, s: [1, 1, 1] },
    // A waistband rests on the hips as a strap rests on the shoulders.
    { name: 'hips', a: [0, 0.84, 0], b: [0, 0.94, 0], r: 0.15, s: [hipX, 1, depth.hips], friction: SHOULDER_FRICTION },
    // The chest, its lower end rounding in to a waist at about 1 m.
    { name: 'torso', a: [0, 1.1, 0], b: [0, 1.32, 0], r: 0.17, s: [torsoX, 1, depth.torso] },
    {
      name: 'shoulders',
      a: [-shoulderSpan, SHOULDER_Y - 0.035, 0],
      b: [shoulderSpan, SHOULDER_Y - 0.035, 0],
      r: 0.045,
      s: [1, 1, 0.9],
      friction: SHOULDER_FRICTION,
    },
    { name: 'neck', a: [0, 1.44, 0], b: [0, 1.62, 0], r: 0.048, s: [1, 1, 1] },
    { name: 'head', a: [0, 1.72, 0.01], b: [0, 1.72, 0.01], r: 0.105, s: [0.95, 1.15, 1] },
    arm('right'),
    arm('left'),
    hand('right'),
    hand('left'),
  ]

  if (build === 'female') {
    for (const side of [-1, 1]) {
      capsules.push({ name: `bust-${side}`, a: [side * 0.068, 1.27, 0.03], b: [side * 0.068, 1.27, 0.03], r: 0.06, s: [1, 0.85, 0.55] })
    }
  }

  return shape === 'round' ? rounded(capsules) : capsules
}
