import { BODY_LANDMARKS, type Capsule, type ColliderBuild, bodyColliders } from '../cloth/colliders.ts'

/**
 * The figure a garment is sketched on: the drape body itself (the cloth
 * solver's mannequin, `bodyColliders`), seen from the front. Sketches are
 * in its frame, in millimetres: x across from the centre line (+x to the
 * viewer's right, the wearer's left), y up from the floor. Drawing on the
 * body the cloth will hang on keeps a sketch to scale.
 */

/** The body's shapes, in millimetres, for drawing the figure. */
export type FigureShape =
  | { kind: 'capsule'; name: string; ax: number; ay: number; bx: number; by: number; r: number; sx: number }
  | { kind: 'ellipse'; name: string; cx: number; cy: number; rx: number; ry: number }

const mm = (metres: number) => Math.round(metres * 1000)

function shapeOf(capsule: Capsule): FigureShape {
  const [ax, ay] = capsule.a
  const [bx, by] = capsule.b
  const [sx, sy] = capsule.s

  if (ax === bx && ay === by) {
    return { kind: 'ellipse', name: capsule.name, cx: mm(ax), cy: mm(ay), rx: mm(capsule.r * sx), ry: mm(capsule.r * sy) }
  }

  return { kind: 'capsule', name: capsule.name, ax: mm(ax), ay: mm(ay), bx: mm(bx), by: mm(by), r: mm(capsule.r), sx }
}

const NEUTRAL = bodyColliders({ build: 'neutral' })

export const FIGURE_SHAPES: readonly FigureShape[] = NEUTRAL.map(shapeOf)

/** The builds the canvas offers to draw on (client feedback, 11 Dec, clip 9). */
export type FigureBuild = Extract<ColliderBuild, 'female' | 'male'>

export const FIGURE_BUILDS: readonly { id: FigureBuild; label: string }[] = [
  { id: 'female', label: 'Female' },
  { id: 'male', label: 'Male' },
]

/**
 * A build's shapes, for the silhouette on the canvas: the drape body's
 * female or male proportions (`bodyColliders`), drawn as one body. Only a
 * guide: the sketch is read, and the garment draped, on the drape body.
 */
export function figureShapes(build: FigureBuild): readonly FigureShape[] {
  return bodyColliders({ build }).map(shapeOf)
}

/** Where things are on the figure, millimetres. */
export const FIGURE = {
  /** Shoulder line: placed garments hang from it. */
  shoulderY: mm(BODY_LANDMARKS.shoulderY),
  /** The shoulder's outer end, where a set-in sleeve starts. */
  shoulderX: mm(BODY_LANDMARKS.shoulderX),
  underarmY: 1240,
  waistY: 1000,
  hipY: 880,
  kneeY: 500,
  /** The canvas: wide enough for a full skirt, tall enough for the head. */
  width: 1400,
  height: 1900,
} as const

/** Guide lines drawn across the figure, top to bottom: the levels a garment is measured at. */
export const FIGURE_GUIDES: readonly { id: string; label: string; y: number }[] = [
  { id: 'shoulder', label: 'Shoulder', y: FIGURE.shoulderY },
  { id: 'underarm', label: 'Underarm', y: FIGURE.underarmY },
  { id: 'waist', label: 'Waist', y: FIGURE.waistY },
  { id: 'hip', label: 'Hip', y: FIGURE.hipY },
  { id: 'knee', label: 'Knee', y: FIGURE.kneeY },
]

/** Ramanujan's ellipse perimeter. */
function ellipsePerimeter(a: number, b: number) {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
}

/** An upright capsule's radius at height `y` (metres), or 0 off it; its ends squashed by its vertical scale. */
function radiusAt(capsule: Capsule, y: number) {
  const low = Math.min(capsule.a[1], capsule.b[1])
  const high = Math.max(capsule.a[1], capsule.b[1])
  const d = (y < low ? low - y : y > high ? y - high : 0) / capsule.s[1]
  return d >= capsule.r ? 0 : Math.sqrt(capsule.r * capsule.r - d * d)
}

/** The trunk: on the round drape body, its tapering chest and its waist too. */
const TRUNK = NEUTRAL.filter((capsule) => ['torso', 'taper', 'waist', 'hips', 'neck'].includes(capsule.name))
const LEG = NEUTRAL.find((capsule) => capsule.name === 'leg-left')!

/**
 * The body's girth at height `y` (mm): the largest of the trunk's
 * elliptical cross-sections, or round both legs together below the hips
 * (a skirt or dress hem has to go round both).
 */
export function bodyGirthAt(y: number) {
  const metres = y / 1000
  let girth = 0

  for (const capsule of TRUNK) {
    const r = radiusAt(capsule, metres)

    if (r > 0) {
      girth = Math.max(girth, ellipsePerimeter(r * capsule.s[0], r * capsule.s[2]))
    }
  }

  const leg = radiusAt(LEG, metres)

  if (leg > 0) {
    // Two circles and the straight runs between them.
    girth = Math.max(girth, 4 * LEG.a[0] + 2 * Math.PI * leg)
  }

  return girth * 1000
}

/**
 * The narrowest a front (or back) piece may be across half its width at
 * height `y`: a quarter of the body's girth there plus `ease`. A front and
 * a back sewn at the sides go round the body once.
 */
export function minHalfWidthAt(y: number, ease: number) {
  const girth = bodyGirthAt(y)
  return girth > 0 ? girth / 4 + ease : 0
}

/** Which part of the body a height is, for warnings. */
export function regionAt(y: number) {
  if (y >= 1150) {
    return 'chest'
  }

  if (y >= 950) {
    return 'waist'
  }

  if (y >= 750) {
    return 'hips'
  }

  return 'legs'
}
