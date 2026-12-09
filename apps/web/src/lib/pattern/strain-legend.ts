/**
 * The strain map's scales and colours (`strain.ts` computes it): kept apart,
 * with no imports, so the editor's and the fit panel's legends don't pull
 * in the cloth code.
 */

/** Global: one fixed scale for the garment. Fabric: each piece against its own fabric's stretch limit. */
export type StrainScale = 'global' | 'fabric'

/** The Global scale's top: this strain (a fraction) and over is red. */
export const GLOBAL_STRAIN_MAX = 0.1

/** Strain ramp, none to the limit: blue, cyan, green, yellow, red (sRGB 0–1, as the legend). */
const RAMP: readonly [number, [number, number, number]][] = [
  [0, [0.16, 0.32, 0.8]],
  [0.25, [0.13, 0.68, 0.84]],
  [0.5, [0.3, 0.74, 0.36]],
  [0.75, [0.96, 0.8, 0.2]],
  [1, [0.86, 0.2, 0.16]],
]

/**
 * The strain map's colour at `level` (0 none, 1 the limit): sRGB 0–1, the
 * same space as the legend (`strainLegend`). The 3D overlay converts it to
 * linear and draws it without tone mapping, so the two match.
 */
export function strainColor({ level }: { level: number }): [number, number, number] {
  if (!(level > RAMP[0]![0])) return RAMP[0]![1]

  for (let at = 1; at < RAMP.length; at += 1) {
    const [to, high] = RAMP[at]!
    const [from, low] = RAMP[at - 1]!

    if (level <= to) {
      const k = (level - from) / (to - from)
      return [0, 1, 2].map((channel) => low[channel]! + (high[channel]! - low[channel]!) * k) as [number, number, number]
    }
  }

  return RAMP.at(-1)![1]
}

/** The legend's stops, none to the limit, as CSS colours. */
export function strainLegend() {
  return RAMP.map(([, [r, g, b]]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`)
}

/** What the legend's ends say for a scale. */
export function strainLegendEnds({ scale }: { scale: StrainScale }): [string, string] {
  return scale === 'global' ? ['0%', `${Math.round(GLOBAL_STRAIN_MAX * 100)}%+`] : ['0%', 'Fabric limit']
}
