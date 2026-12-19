import { cn } from '../../lib/cn'
import type { SurfaceChoice } from '../../lib/fabric-detail'
import type { BaseFabricId } from '../../lib/fabrics'

/** Every swatch `scripts/bake-cloth-swatches.mjs` draws. */
export type ClothSwatchId = BaseFabricId | `surface-${Exclude<SurfaceChoice, 'preset'>}`

export function clothSwatchSrc({ id }: { id: ClothSwatchId }) {
  return `/fabrics/swatches/${id}.webp`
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
        backgroundColor: color,
        backgroundImage: `${url}, ${url}`,
        backgroundSize: '200% 100%, 200% 100%',
        backgroundPosition: '100% 0, 0 0',
        backgroundBlendMode: 'screen, multiply',
      }}
    />
  )
}
