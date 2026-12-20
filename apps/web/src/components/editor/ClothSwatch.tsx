import { cn } from '../../lib/cn'
import type { SurfaceChoice } from '../../lib/fabric-detail'
import type { BaseFabricId } from '../../lib/fabrics'

/** Every swatch `scripts/bake-cloth-swatches.mjs` draws. */
export type ClothSwatchId = BaseFabricId | `surface-${Exclude<SurfaceChoice, 'preset'>}`

export function clothSwatchSrc({ id }: { id: ClothSwatchId }) {
  return `/fabrics/swatches/${id}.webp`
}

/** The darkest a swatch's cloth gets, 0 to 255. */
const DARKEST = 72

/**
 * The colour a swatch is drawn in: the garment's own, with a very dark one
 * lifted towards white. Shading can't darken black, so weave and folds would
 * vanish and every fabric would look the same on a black garment.
 */
export function swatchGround({ color }: { color: string }) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1]

  if (!hex) {
    return color
  }

  const channels = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16))
  // Halfway between how bright it looks and its strongest channel, so a vivid red or blue isn't taken for a dark colour.
  const light = (channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 + Math.max(...channels)) / 2

  if (light >= DARKEST) {
    return color
  }

  const lift = (DARKEST - light) / (255 - light)

  return `#${channels.map((value) => Math.round(value + (255 - value) * lift).toString(16).padStart(2, '0')).join('')}`
}

/**
 * A close-up of a draped cloth in the garment's colour, as fashion tools
 * show fabric: a picture baked from the studio's own materials, so it costs
 * nothing to show. Each file holds two pictures side by side: the cloth's
 * shading, drawn in white and multiplied by the colour, and its shine, drawn
 * in black and laid over it, so a dark satin still gleams.
 */
export function ClothSwatch({ id, color, className }: { id: ClothSwatchId; color: string; className?: string }) {
  const url = `url(${clothSwatchSrc({ id })})`

  return (
    <span
      aria-hidden
      data-cloth-swatch={id}
      // Colours read true on it in the dark theme too.
      data-light-surface
      className={cn('block shrink-0 rounded-md border border-flv-line bg-cover', className)}
      style={{
        backgroundColor: swatchGround({ color }),
        backgroundImage: `${url}, ${url}`,
        backgroundSize: '200% 100%, 200% 100%',
        backgroundPosition: '100% 0, 0 0',
        backgroundBlendMode: 'screen, multiply',
      }}
    />
  )
}
