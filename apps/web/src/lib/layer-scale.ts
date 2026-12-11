/**
 * How small and large an image, word or print may be (`scale`, and `scaleY`
 * when stretched), as a fraction of its panel. Every way of resizing keeps
 * to it: the corner and edge handles, two fingers, the Size slider and the
 * Size, Width and Height fields.
 */
export const LAYER_SCALE_RANGE = { min: 0.05, max: 0.8 } as const

/**
 * Text goes smaller than a graphic: the client needed small lettering and
 * "Small" (7%) was as far as it went (clip 12, photo 10, 11 Dec). Below
 * about 5 mm printed letter height a word won't be legible; the studio says
 * so near the limit (`smallestLegibleTextScale`, print-resolution.ts).
 */
export const TEXT_SCALE_MIN = 0.015

/** The range for one kind of item: text has its own floor. */
export function layerScaleRange({ kind }: { kind?: string } = {}) {
  return kind === 'text' ? { min: TEXT_SCALE_MIN, max: LAYER_SCALE_RANGE.max } : LAYER_SCALE_RANGE
}

export function clampLayerScale(value: number, { kind }: { kind?: string } = {}) {
  const range = layerScaleRange({ kind })
  return Math.min(range.max, Math.max(range.min, value))
}
