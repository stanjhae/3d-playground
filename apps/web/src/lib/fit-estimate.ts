/**
 * The sizes a ready garment is tried on in, and the body each is cut for
 * (centimetres), close to common unisex EU/UK charts. How a size fits a
 * figure isn't worked out from the chart: the garment is worn in it
 * (`wearTrueSize`) and the fit is measured on the stage (`worn-fit.ts`).
 */

export const FIT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const
export type FitSize = (typeof FIT_SIZES)[number]
/** The size the ready models are drawn in. */
export const DEFAULT_FIT_SIZE: FitSize = 'M'

export type FitZone = 'chest' | 'waist' | 'hips' | 'sleeves'

/** The body each size is cut for, in centimetres (`sleeves` is the upper arm). */
export const SIZE_CHART: Readonly<Record<FitSize, Readonly<Record<FitZone, number>>>> = Object.freeze({
  XS: { chest: 84, waist: 68, hips: 90, sleeves: 26 },
  S: { chest: 90, waist: 74, hips: 96, sleeves: 28 },
  M: { chest: 98, waist: 82, hips: 102, sleeves: 30 },
  L: { chest: 106, waist: 90, hips: 108, sleeves: 32 },
  XL: { chest: 114, waist: 98, hips: 114, sleeves: 34 },
  XXL: { chest: 122, waist: 106, hips: 120, sleeves: 36 },
})

/** The ready garments with sleeves, long or short. */
export const SLEEVED: ReadonlySet<string> = new Set(['tee', 'hoodie', 'coat', 'suit', 'tailored', 'mixed', 'jacket', 'crop', 'bomber', 'trucker'])

/** The next size worth trying, if any: up when it is tight anywhere, down when it is loose all over. */
export function sizeToTry({ size, levels }: { size: FitSize; levels: readonly ('tight' | 'comfortable' | 'loose')[] }): { size: FitSize; gives: 'more room' | 'a closer fit' } | null {
  const at = FIT_SIZES.indexOf(size)

  if (levels.includes('tight')) {
    return at < FIT_SIZES.length - 1 ? { size: FIT_SIZES[at + 1]!, gives: 'more room' } : null
  }

  return levels.length > 0 && levels.every((level) => level === 'loose') && at > 0 ? { size: FIT_SIZES[at - 1]!, gives: 'a closer fit' } : null
}
