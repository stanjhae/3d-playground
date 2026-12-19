import { clampChroma, converter, displayable, formatHex } from 'culori/fn'
import { modeOklch, modeRgb, useMode as registerMode } from 'culori/fn'

/**
 * Builds the tint and shade columns of the colour palette (`colour-palette.ts`)
 * in OKLCH, where equal steps of lightness look equal. A colour outside sRGB
 * gives up chroma, never lightness or hue, until it fits.
 *
 * Not for the app: the palette ships as plain hex values, so `culori` stays a
 * dev dependency and adds nothing to the bundle. `colour-palette.test.ts`
 * builds the columns again and fails if the shipped values differ.
 */

registerMode(modeRgb)
registerMode(modeOklch)

const toOklch = converter('oklch')

/** One column: a hue and chroma, and the lightness of its first and last step. */
export type RampRecipe = { hue: number; chroma: number; from: number; to: number }

export const RAMP_STEPS = 5

/** Light tints take less colour than the middle steps, or they turn neon beside cloth. */
function tintChroma({ l, chroma }: { l: number; chroma: number }) {
  return chroma * (1 - 0.65 * Math.min(1, Math.max(0, (l - 0.7) / 0.23)))
}

/** Five steps from a light tint to a dark shade, evenly spaced in lightness. */
export function rampColours({ hue, chroma, from, to }: RampRecipe) {
  return Array.from({ length: RAMP_STEPS }, (_, step) => {
    const l = from + ((to - from) * step) / (RAMP_STEPS - 1)
    const fitted = clampChroma({ mode: 'oklch' as const, l, c: tintChroma({ l, chroma }), h: hue }, 'oklch', 'rgb')
    return { hex: formatHex(fitted), inGamut: displayable(fitted) }
  })
}

/** Lightness, chroma and hue of a hex colour. */
export function oklchOf({ hex }: { hex: string }) {
  const { l, c, h } = toOklch(hex)!
  return { l, c, h: h ?? 0 }
}

/** How far apart two colours look: the distance in OKLab (0.02 is just noticeable). */
export function oklabDistance({ a, b }: { a: string; b: string }) {
  const [p, q] = [a, b].map((hex) => {
    const { l, c, h } = oklchOf({ hex })
    return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
  }) as [number[], number[]]
  return Math.hypot(...p.map((value, index) => value - q[index]!))
}
