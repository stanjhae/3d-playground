/**
 * What this reads of a model's print space (`PrintSpaceTable` in
 * `print-space.ts`, which it matches): kept here so the saved format's
 * validator, which the API runs, needn't load the generated tables.
 */
type PrintSpaceTable = {
  metresPerUv: number
  panels: Partial<
    Record<
      string,
      {
        pieces: ReadonlyArray<readonly [number, number, number]>
        c?: readonly number[]
        seamLeft?: ReadonlyArray<number | null>
        seamRight?: ReadonlyArray<number | null>
      }
    >
  >
}

/**
 * A two-colour gradient base (client, 21 Dec: "pick two colours and say
 * where each sits, and have them blend"). It is one blend over the whole
 * garment, not one per piece: every panel's pixels are placed in the
 * garment's print space (`print-space.ts`) and read their colour from where
 * they sit between the garment's highest point and its hem, or between its
 * two sides. Sleeves share the body's heights where the model's print space
 * phases them from the body (`SLEEVES_FROM_BODY_SINCE`); see `gradientPlace`
 * for the garments whose sleeves it has to place itself.
 *
 * Left and right are as seen from the front: "Left colour" is on your left
 * when you face the garment.
 */

/** Where the first colour starts and which way it blends into the second. */
export const GRADIENT_DIRECTIONS = ['down', 'up', 'right', 'left', 'down-right', 'down-left'] as const

export type GradientDirection = (typeof GRADIENT_DIRECTIONS)[number]

/** A new gradient's blend: half way. */
export const GRADIENT_MIDPOINT = 0.5

/** How far the blend's middle may move toward either end. */
export const GRADIENT_LIMITS = { minMidpoint: 0.1, maxMidpoint: 0.9 } as const

/** The choice's own words: where the first colour is, then where the second is. */
export const GRADIENT_DIRECTION_LABELS: Record<GradientDirection, string> = {
  down: 'Top to bottom',
  up: 'Bottom to top',
  right: 'Left to right',
  left: 'Right to left',
  'down-right': 'Top left to bottom right',
  'down-left': 'Top right to bottom left',
}

/** Where each colour sits, for its picker's label ("Top colour", "Bottom colour"). */
export const GRADIENT_ENDS: Record<GradientDirection, readonly [string, string]> = {
  down: ['Top', 'Bottom'],
  up: ['Bottom', 'Top'],
  right: ['Left', 'Right'],
  left: ['Right', 'Left'],
  'down-right': ['Top left', 'Bottom right'],
  'down-left': ['Top right', 'Bottom left'],
}

/** A CSS `linear-gradient` angle for each direction, for pictures of it. */
export const GRADIENT_CSS_ANGLE: Record<GradientDirection, string> = {
  down: '180deg',
  up: '0deg',
  right: '90deg',
  left: '270deg',
  'down-right': '135deg',
  'down-left': '225deg',
}

export function isGradientDirection(value: unknown): value is GradientDirection {
  return typeof value === 'string' && (GRADIENT_DIRECTIONS as readonly string[]).includes(value)
}

/**
 * How far along the blend a point is, 0 at the first colour's end and 1 at
 * the second's, for a point `across` (0 at the garment's left as seen from
 * the front, 1 at its right) and `down` (0 at its highest point, 1 at its
 * hem). Both are held to [0, 1], so a point past an end takes that end's colour.
 */
export function gradientAlong({ direction, across, down }: { direction: GradientDirection; across: number; down: number }) {
  const u = Math.min(1, Math.max(0, across))
  const w = Math.min(1, Math.max(0, down))

  switch (direction) {
    case 'down':
      return w
    case 'up':
      return 1 - w
    case 'right':
      return u
    case 'left':
      return 1 - u
    case 'down-right':
      return (u + w) / 2
    case 'down-left':
      return (1 - u + w) / 2
  }
}

/**
 * The share of the second colour at `along`: half at the midpoint, none at
 * the first end and all at the second, linear on each side of the midpoint.
 */
export function gradientShare({ along, midpoint }: { along: number; midpoint: number }) {
  const t = Math.min(1, Math.max(0, along))
  const m = Math.min(GRADIENT_LIMITS.maxMidpoint, Math.max(GRADIENT_LIMITS.minMidpoint, midpoint))
  return t <= m ? (0.5 * t) / m : 0.5 + (0.5 * (t - m)) / (1 - m)
}

export type Rgb = { r: number; g: number; b: number }

export function rgbOf({ color }: { color: string }): Rgb {
  const value = Number.parseInt(color.replace('#', '').slice(0, 6).padEnd(6, '0'), 16)
  return Number.isFinite(value) ? { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 } : { r: 0, g: 0, b: 0 }
}

/** The blend's colour at a share of the second colour, as whole 0–255 channels. */
export function mixRgb({ from, to, share }: { from: Rgb; to: Rgb; share: number }): Rgb {
  return {
    r: Math.round(from.r + (to.r - from.r) * share),
    g: Math.round(from.g + (to.g - from.g) * share),
    b: Math.round(from.b + (to.b - from.b) * share),
  }
}

export type GradientSpec = {
  colors: readonly [string, string]
  direction: GradientDirection
  midpoint: number
}

/** The gradient's colour at a point of the garment (`across`, `down` as for `gradientAlong`), as `#rrggbb`. */
export function gradientColor({ gradient, across, down }: { gradient: GradientSpec; across: number; down: number }) {
  const share = gradientShare({ along: gradientAlong({ direction: gradient.direction, across, down }), midpoint: gradient.midpoint })
  const { r, g, b } = mixRgb({ from: rgbOf({ color: gradient.colors[0] }), to: rgbOf({ color: gradient.colors[1] }), share })
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

/** The garment's box in some frame: left and right across, its hem and highest point up. */
export type GradientBox = { x0: number; x1: number; y0: number; y1: number }

/** Sleeve panels: their own print sits round the arm, so their place may need setting (`gradientPlace`). */
const SLEEVES = new Set(['left', 'right'])

/**
 * Whether a model's sleeve measures its print from its own middle rather
 * than from the body (print spaces built before `SLEEVES_FROM_BODY_SINCE`):
 * those carry no shift (`c`), as a sleeve phased from the body always does.
 */
function sleeveOnItsOwn({ table, panel }: { table: PrintSpaceTable; panel: string }) {
  const entry = table.panels[panel]
  return SLEEVES.has(panel) && Boolean(entry) && !entry!.c
}

/**
 * The garment's box in its print space: from the hem to the highest point
 * any piece reaches (a hood included), and across from one side seam to
 * the other (the body's widest), or the body panels' own width where the
 * model measures no seams. Sleeves that measure from their own middle are
 * left out: `gradientPlace` hangs them from the body's top.
 */
export function printSpaceGradientBox({
  table,
  rects,
}: {
  table: PrintSpaceTable
  rects?: Partial<Record<string, { u0: number; v0: number; u1: number; v1: number }>>
}): GradientBox {
  let y0 = Infinity
  let y1 = -Infinity
  let x0 = Infinity
  let x1 = -Infinity

  for (const [panel, entry] of Object.entries(table.panels)) {
    if (!entry || sleeveOnItsOwn({ table, panel })) {
      continue
    }

    for (const [vMin, vMax, offset] of entry.pieces) {
      y0 = Math.min(y0, vMin * table.metresPerUv + offset)
      y1 = Math.max(y1, vMax * table.metresPerUv + offset)
    }

    for (const seam of [...(entry.seamLeft ?? []), ...(entry.seamRight ?? [])]) {
      if (seam !== null) {
        x0 = Math.min(x0, seam)
        x1 = Math.max(x1, seam)
      }
    }
  }

  if (!(x1 > x0)) {
    // No seams measured: the body's own width, its rectangle about its middle.
    for (const panel of ['front', 'back']) {
      const rect = rects?.[panel]
      if (rect && table.panels[panel]) {
        const half = ((rect.u1 - rect.u0) / 2) * table.metresPerUv
        x0 = Math.min(x0, -half)
        x1 = Math.max(x1, half)
      }
    }
  }

  if (!(x1 > x0)) {
    x0 = -0.3
    x1 = 0.3
  }

  if (!(y1 > y0)) {
    y0 = 0
    y1 = 1
  }

  return { x0, x1, y0, y1 }
}

/**
 * How a panel's print-space points move into the garment's box: a sleeve
 * that measures from its own middle (the T-shirt, crop top, bomber, trucker
 * jacket, and every garment's first version) is hung from the body's
 * highest point, its cap there (`dy`), and takes the colour of its own side
 * of the body across (`x`, the right sleeve as seen from the front at the
 * far right, where a sleeve phased from the body is). Other panels keep
 * their place: `{ dy: 0, x: null }`.
 */
export function gradientPanelShift({ table, panel, box }: { table: PrintSpaceTable | null; panel: string; box: GradientBox }) {
  if (!table || !sleeveOnItsOwn({ table, panel })) {
    return { dy: 0, x: null }
  }

  const entry = table.panels[panel]!
  const top = Math.max(...entry.pieces.map(([, vMax, offset]) => vMax * table.metresPerUv + offset))
  return { dy: box.y1 - top, x: panel === 'right' ? box.x1 : box.x0 }
}

/**
 * Where a print-space point of a panel sits in the garment's box, as
 * `across` and `down` fractions for `gradientAlong` (see `gradientPanelShift`).
 */
export function gradientPlace({
  table,
  panel,
  box,
  x,
  y,
}: {
  table: PrintSpaceTable | null
  panel: string
  box: GradientBox
  x: number
  y: number
}) {
  const shift = gradientPanelShift({ table, panel, box })
  const px = shift.x ?? x
  const py = y + shift.dy

  return {
    across: (px - box.x0) / Math.max(1e-9, box.x1 - box.x0),
    down: (box.y1 - py) / Math.max(1e-9, box.y1 - box.y0),
  }
}

/**
 * Colour blend areas (client, 21 Dec: "define specific areas directly on
 * the 3D garment model and create smooth color transitions between them").
 * A gradient whose stops are points placed on the garment rather than ends
 * set by a direction: every pixel takes a weighted mix of the points'
 * colours, each weighted by how near it is (inverse distance), so the cloth
 * is a point's own colour at that point and blends smoothly to the next.
 *
 * Distances are measured in the same garment frame the two-colour gradient
 * uses (the print space, `gradientPlace`), with depth added (`blendDepth`):
 * the front's middle stands out toward the viewer and the back's away, the
 * two meeting at the side seams, so a point on the front colours the front,
 * not the back behind it, and the blend runs on round the sides.
 */
export const BLEND_LIMITS = { minPoints: 2, maxPoints: 6 } as const

/**
 * How quickly a point's pull falls off with distance (inverse distance to
 * this power). Higher keeps each colour's area more its own; 3 holds a
 * point's colour round it and blends across the middle between two.
 */
export const BLEND_POWER = 3

/** How deep the body is, as a share of its half-width: front to back is about 0.6 of side to side. */
export const BLEND_DEPTH = 0.6

/**
 * A pixel's depth in the garment frame: `sign` 1 on the front, −1 on the
 * back, 0 on a sleeve or hood (which sit at the sides); `s` where it is
 * across between the side seams (−1 at one, 1 at the other); `halfDepth`
 * the body's depth from its middle. Zero at the seams, so front and back
 * meet there; most at the middle.
 */
export function blendDepth({ s, sign, halfDepth }: { s: number; sign: number; halfDepth: number }) {
  if (sign === 0) {
    return 0
  }

  const t = Math.min(1, Math.abs(s))
  return sign * halfDepth * Math.sqrt(1 - t * t)
}

/**
 * Each point's share of the colour at a place, from the squared distances
 * to each point: inverse distance to `BLEND_POWER`, summing to 1. `soften`
 * (squared, the frame's units) keeps a place right on a point finite.
 */
export function blendWeights({ distances2, soften = 1e-8 }: { distances2: readonly number[]; soften?: number }) {
  const raw = distances2.map((d2) => {
    const s = Math.max(0, d2) + soften
    return 1 / (s * Math.sqrt(s))
  })
  const total = raw.reduce((sum, value) => sum + value, 0)
  return raw.map((value) => value / total)
}

/** The blend's colour from the points' colours and the place's squared distance to each. */
export function blendRgb({ colors, distances2, soften }: { colors: readonly Rgb[]; distances2: readonly number[]; soften?: number }): Rgb {
  const weights = blendWeights({ distances2, soften })
  let r = 0
  let g = 0
  let b = 0

  weights.forEach((weight, index) => {
    r += colors[index]!.r * weight
    g += colors[index]!.g * weight
    b += colors[index]!.b * weight
  })

  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) }
}

/** A colour point of a blend: on a panel, at a panel point (0–1 each way), with its colour. */
export type BlendPoint = { panel: string; x: number; y: number; color: string }

/** The colour at a point in the blend's frame, as `#rrggbb` (for tests and pictures). */
export function blendColorAt({
  points,
  at,
}: {
  points: ReadonlyArray<{ position: readonly [number, number, number]; color: string }>
  at: readonly [number, number, number]
}) {
  const { r, g, b } = blendRgb({
    colors: points.map((point) => rgbOf({ color: point.color })),
    distances2: points.map(({ position }) => (position[0] - at[0]) ** 2 + (position[1] - at[1]) ** 2 + (position[2] - at[2]) ** 2),
  })
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

/** A CSS picture of a blend's colours (a tile, a summary): its points' colours in turn. */
export function blendCss({ colors }: { colors: readonly string[] }) {
  return colors.length > 1 ? `linear-gradient(135deg, ${colors.join(', ')})` : (colors[0] ?? 'transparent')
}
