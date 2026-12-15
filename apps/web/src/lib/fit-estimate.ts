import type { AvatarMeasurements } from './avatar-geometry'

/**
 * Try-on fit estimate: how a garment in one size would sit on the chosen
 * figure. It is an estimate, and the studio says so: a garment's finished
 * measurements come from a size chart plus a style ease per garment, not
 * from a graded pattern.
 *
 * - **The size chart** is the body each size is cut for (centimetres),
 *   close to common unisex EU/UK charts.
 * - **The style ease** is how much bigger than that body each garment is
 *   made, by design: a tee is cut with room, a slip close. These are the
 *   house's estimates for each template's look, not measurements of the
 *   models (which are drawn at one size, then scaled to every figure).
 * - **Ease** is the garment's circumference less the figure's. Under 0 the
 *   garment is smaller than the body: tight. The figures' presets give
 *   chest, waist and hips; the upper arm is estimated from the chest.
 */

export const FIT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const
export type FitSize = (typeof FIT_SIZES)[number]
export const DEFAULT_FIT_SIZE: FitSize = 'M'

export const FIT_ZONES = ['chest', 'waist', 'hips', 'sleeves'] as const
export type FitZone = (typeof FIT_ZONES)[number]

/** The body each size is cut for, in centimetres (`sleeves` is the upper arm). */
export const SIZE_CHART: Readonly<Record<FitSize, Readonly<Record<FitZone, number>>>> = Object.freeze({
  XS: { chest: 84, waist: 68, hips: 90, sleeves: 26 },
  S: { chest: 90, waist: 74, hips: 96, sleeves: 28 },
  M: { chest: 98, waist: 82, hips: 102, sleeves: 30 },
  L: { chest: 106, waist: 90, hips: 108, sleeves: 32 },
  XL: { chest: 114, waist: 98, hips: 114, sleeves: 34 },
  XXL: { chest: 122, waist: 106, hips: 120, sleeves: 36 },
})

/** The upper arm is about this share of the chest (the chart's M: 30 / 98). */
const UPPER_ARM_PER_CHEST = 30 / 98

type StyleEase = Partial<Record<FitZone, number>>

/**
 * Each garment's style ease in centimetres; a zone it doesn't cover (a
 * slip's sleeves, a crop top's hips, the trousers' chest) is left out.
 */
export const STYLE_EASE: Readonly<Record<string, StyleEase>> = Object.freeze({
  tee: { chest: 10, waist: 14, hips: 8, sleeves: 8 },
  hoodie: { chest: 16, waist: 20, hips: 12, sleeves: 12 },
  coat: { chest: 14, waist: 16, hips: 12, sleeves: 10 },
  suit: { chest: 10, waist: 8, hips: 6, sleeves: 7 },
  tailored: { chest: 9, waist: 7, hips: 6, sleeves: 6 },
  mixed: { chest: 8, waist: 4, hips: 4, sleeves: 6 },
  jacket: { chest: 12, waist: 12, hips: 10, sleeves: 8 },
  slip: { chest: 4, waist: 6, hips: 6 },
  overall: { chest: 8, waist: 12, hips: 10 },
  gown: { chest: 4, waist: 2, hips: 10 },
  vest: { chest: 6, waist: 8, hips: 6 },
  crop: { chest: 8, sleeves: 6 },
  dress: { chest: 6, waist: 4, hips: 8 },
  trousers: { waist: 2, hips: 6 },
  // A blouson body gathered into a rib band at the waist.
  bomber: { chest: 16, waist: 8, sleeves: 12 },
  trucker: { chest: 14, waist: 12, sleeves: 10 },
  field: { chest: 16, waist: 16, sleeves: 10 },
})

export type FitFeel = 'tight' | 'snug' | 'easy' | 'relaxed' | 'loose'

/** Where each feel starts, in centimetres of ease. */
const FEEL_FROM: readonly [FitFeel, number][] = [
  ['loose', 20],
  ['relaxed', 12],
  ['easy', 5],
  ['snug', 0],
]

export function feelOf({ ease }: { ease: number }): FitFeel {
  return FEEL_FROM.find(([, from]) => ease >= from)?.[0] ?? 'tight'
}

export type ZoneFit = { zone: FitZone; garment: number; body: number; ease: number; feel: FitFeel }

/** The figure's girth at each zone, in centimetres. */
export function figureGirths({ measurements }: { measurements: AvatarMeasurements }): Record<FitZone, number> {
  return {
    chest: measurements.chest,
    waist: measurements.waist,
    // A figure with no hip measurement: hips about a fifth over the waist, as the mannequin's are.
    hips: measurements.hip ?? Math.round(measurements.waist * 1.22),
    sleeves: Math.round(measurements.chest * UPPER_ARM_PER_CHEST * 10) / 10,
  }
}

/** The garment in `size` against the figure, zone by zone (only zones the garment covers). */
export function estimateFit({
  garmentId,
  size,
  measurements,
}: {
  garmentId: string
  size: FitSize
  measurements: AvatarMeasurements
}): ZoneFit[] {
  const style = STYLE_EASE[garmentId] ?? STYLE_EASE.tee!
  const body = figureGirths({ measurements })

  return FIT_ZONES.flatMap((zone) => {
    const styleEase = style[zone]
    if (styleEase === undefined) return []
    const garment = SIZE_CHART[size][zone] + styleEase
    const ease = Math.round((garment - body[zone]) * 10) / 10
    return [{ zone, garment, body: body[zone], ease, feel: feelOf({ ease }) }]
  })
}

const ZONE_WORDS: Record<FitZone, string> = { chest: 'the chest', waist: 'the waist', hips: 'the hips', sleeves: 'the sleeves' }
const FEEL_WORDS: Record<FitFeel, string> = { tight: 'Tight', snug: 'Snug', easy: 'Easy', relaxed: 'Relaxed', loose: 'Loose' }

function joinWords(words: readonly string[]) {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/**
 * A short plain summary, as a shop assistant would put it: "Snug at the
 * chest, relaxed at the hips and the sleeves." Tight anywhere suggests a
 * size up; loose everywhere, a size down.
 */
export function fitSummary({ fits, size }: { fits: readonly ZoneFit[]; size: FitSize }) {
  if (fits.length === 0) {
    return ''
  }

  const groups: { feel: FitFeel; zones: string[] }[] = []
  for (const fit of fits) {
    const group = groups.find((entry) => entry.feel === fit.feel)
    if (group) group.zones.push(ZONE_WORDS[fit.zone])
    else groups.push({ feel: fit.feel, zones: [ZONE_WORDS[fit.zone]] })
  }

  const parts = groups.map(({ feel, zones }, index) => {
    const word = FEEL_WORDS[feel]
    return `${index === 0 ? word : word.toLowerCase()} at ${joinWords(zones)}`
  })
  let summary = `${parts.join(', ')}.`
  const at = FIT_SIZES.indexOf(size)

  if (fits.some((fit) => fit.feel === 'tight') && at < FIT_SIZES.length - 1) {
    summary += ` Try ${FIT_SIZES[at + 1]} for more room.`
  } else if (fits.every((fit) => fit.feel === 'loose') && at > 0) {
    summary += ` Try ${FIT_SIZES[at - 1]} for a closer fit.`
  }

  return summary
}

/** Fit map colours, tight to loose: red, amber, green, teal, blue. */
const RAMP: readonly [number, [number, number, number]][] = [
  [-6, [0.78, 0.2, 0.17]],
  [2, [0.9, 0.62, 0.18]],
  [8, [0.3, 0.68, 0.45]],
  [16, [0.23, 0.6, 0.72]],
  [26, [0.28, 0.36, 0.78]],
]

/**
 * The fit map's colour for `ease` centimetres: sRGB 0–1, the same space as
 * the legend (`easeLegend`). The 3D overlay converts it to linear.
 */
export function easeColor({ ease }: { ease: number }): [number, number, number] {
  if (ease <= RAMP[0]![0]) return RAMP[0]![1]
  for (let at = 1; at < RAMP.length; at += 1) {
    const [to, high] = RAMP[at]!
    const [from, low] = RAMP[at - 1]!
    if (ease <= to) {
      const k = (ease - from) / (to - from)
      return [0, 1, 2].map((channel) => low[channel]! + (high[channel]! - low[channel]!) * k) as [number, number, number]
    }
  }
  return RAMP.at(-1)![1]
}

const LEGEND_FROM = RAMP[0]![0]
const LEGEND_TO = RAMP.at(-1)![0]

/** Where `ease` sits along the legend, 0–100, tight to loose. */
function legendAt({ ease }: { ease: number }) {
  return Math.round(((Math.min(LEGEND_TO, Math.max(LEGEND_FROM, ease)) - LEGEND_FROM) / (LEGEND_TO - LEGEND_FROM)) * 1000) / 10
}

/**
 * The fit map's legend stops, tight to loose: each colour at its own ease,
 * so the bar is in proportion to the map (client photo 12, 11 Dec: evenly
 * spaced stops made the green band look as wide as the red).
 */
export function easeLegend() {
  return RAMP.map(([ease, [r, g, b]]) => ({
    color: `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`,
    at: legendAt({ ease }),
  }))
}

/** The legend's bar as a CSS gradient, left (tight) to right (loose). */
export function easeLegendGradient() {
  return `linear-gradient(to right, ${easeLegend()
    .map((stop) => `${stop.color} ${stop.at}%`)
    .join(', ')})`
}

/** The feels under the bar, each as wide as its share of the ease: Tight, Snug, Easy, Relaxed, Loose. */
export function easeLegendBands() {
  const starts = [...FEEL_FROM].reverse()
  const bands: { feel: FitFeel; label: string; width: number }[] = [
    { feel: 'tight', label: FEEL_WORDS.tight, width: legendAt({ ease: starts[0]![1] }) },
  ]

  starts.forEach(([feel, from], index) => {
    const to = starts[index + 1]?.[1] ?? LEGEND_TO
    bands.push({ feel, label: FEEL_WORDS[feel], width: Math.round((legendAt({ ease: to }) - legendAt({ ease: from })) * 10) / 10 })
  })

  return bands
}

/**
 * Heights of each zone on the mannequin, in its own frame at base
 * measurements (metres): where the fit map changes from one zone's ease to
 * the next. They follow the body's landmarks (cloth/colliders.ts).
 */
export const ZONE_HEIGHTS = Object.freeze({ chest: 1.27, waist: 1.05, hips: 0.92 })

/**
 * The ease at a height on the body (base frame), blending between the
 * zones the garment covers; a zone it doesn't cover takes its neighbour's.
 */
export function easeAtHeight({ fits, y }: { fits: readonly ZoneFit[]; y: number }) {
  const stops = (['chest', 'waist', 'hips'] as const).flatMap((zone) => {
    const fit = fits.find((entry) => entry.zone === zone)
    return fit ? [{ y: ZONE_HEIGHTS[zone], ease: fit.ease }] : []
  })

  if (stops.length === 0) return fits[0]?.ease ?? 0
  if (y >= stops[0]!.y) return stops[0]!.ease
  for (let at = 1; at < stops.length; at += 1) {
    const upper = stops[at - 1]!
    const lower = stops[at]!
    if (y >= lower.y) return lower.ease + ((y - lower.y) / (upper.y - lower.y)) * (upper.ease - lower.ease)
  }
  return stops.at(-1)!.ease
}
