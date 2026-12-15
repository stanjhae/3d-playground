import { useState } from 'react'

import { cn } from '../../lib/cn'
import type { GarmentId } from '../../lib/design-schema'
import { garmentThumbSrc } from '../../lib/garment-thumbs'

/**
 * The garment as it looks (client photo 2, 11 Dec): its baked picture,
 * lazy-loaded, or its drawn outline (`FormGlyph`) when it has none or the
 * picture fails. Decorative: the tile around it names the garment.
 */
export function GarmentPicture({ garmentId, size = 'md', className }: { garmentId: GarmentId; size?: 'md' | 'lg'; className?: string }) {
  const [failed, setFailed] = useState(false)
  const src = garmentThumbSrc({ garmentId })

  if (!src || failed) {
    return <FormGlyph garmentId={garmentId} />
  }

  return (
    <img
      src={src}
      alt=""
      width={120}
      height={150}
      loading="lazy"
      decoding="async"
      data-garment-picture={garmentId}
      onError={() => setFailed(true)}
      className={cn('w-auto rounded-lg object-contain', size === 'lg' ? 'h-32' : 'h-20', className)}
    />
  )
}

/** A garment's outline, for pickers. Shared by the studio's gallery and Create. */
export function FormGlyph({
  garmentId,
}: {
  garmentId: GarmentId
}) {
  if (garmentId === 'tee') {
    return (
      <svg
        viewBox="0 0 48 48"
        aria-hidden
        className="h-12 w-12 fill-current"
      >
        <path d="M16 10 L8 16 L12 20 L16 16 L16 38 L32 38 L32 16 L36 20 L40 16 L32 10 L28 14 L20 14 Z" />
      </svg>
    )
  }

  if (garmentId === 'crop') {
    // The tee, cut short.
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path d="M16 12 L8 18 L12 22 L16 18 L16 30 L32 30 L32 18 L36 22 L40 18 L32 12 L28 16 L20 16 Z" />
      </svg>
    )
  }

  if (garmentId === 'vest') {
    // Sleeveless, deep armholes, a V front.
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path d="M17 8 L24 22 L31 8 L34 10 Q31 18 35 23 L35 40 L13 40 L13 23 Q17 18 14 10 Z" />
      </svg>
    )
  }

  if (garmentId === 'coat') {
    // The zip jacket: funnel neck, dropped shoulders, long sleeves and a zip
    // down the front (expert audit P1-8: it showed a T-shirt).
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path
          fillRule="evenodd"
          d="M19 4 L29 4 L29 9 L19 9 Z M19 9 L29 9 L36 11 L42 36 L37 37 L33 21 L33 40 L15 40 L15 21 L11 37 L6 36 L12 11 Z M23.3 11 L24.7 11 L24.7 39 L23.3 39 Z"
        />
      </svg>
    )
  }

  if (garmentId === 'bomber') {
    // Rib collar, a zip, a blouson body gathered into a rib band, rib cuffs.
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path
          fillRule="evenodd"
          d="M19 6 L29 6 L30 10 L18 10 Z M18 10 L30 10 L37 12 L42 34 L42 38 L37 38 L36 34 L33 22 L34 34 L33 37 L15 37 L14 34 L15 22 L12 34 L11 38 L6 38 L6 34 L11 12 Z M15 37 L33 37 L33 41 L15 41 Z M23.3 10 L24.7 10 L24.7 41 L23.3 41 Z"
        />
      </svg>
    )
  }

  if (garmentId === 'field') {
    // Stand collar, a straight body to the hip, four flap pockets either side of the front, the waist line.
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path
          fillRule="evenodd"
          d="M19 4 L29 4 L29 7 L37 10 L42 38 L37 39 L34 21 L34 44 L14 44 L14 21 L11 39 L6 38 L11 10 L19 7 Z M16 15 L22 15 L22 21 L16 21 Z M26 15 L32 15 L32 21 L26 21 Z M16 32 L22 32 L22 39 L16 39 Z M26 32 L32 32 L32 39 L26 39 Z M14 28 L34 28 L34 29.2 L14 29.2 Z M23.4 7 L24.6 7 L24.6 44 L23.4 44 Z"
        />
      </svg>
    )
  }

  if (garmentId === 'trucker') {
    // Pointed collar, a boxy body to a waistband, chest pockets either side of the button front.
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path
          fillRule="evenodd"
          d="M17 7 L24 13 L31 7 L37 11 L42 36 L37 37 L33 20 L33 37 L15 37 L15 20 L11 37 L6 36 L11 11 Z M15 37 L33 37 L33 41 L15 41 Z M16.5 17 L21.5 17 L21.5 22 L16.5 22 Z M26.5 17 L31.5 17 L31.5 22 L26.5 22 Z M23.4 13 L24.6 13 L24.6 41 L23.4 41 Z"
        />
      </svg>
    )
  }

  if (garmentId === 'trousers') {
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path d="M14 8 L34 8 L37 41 L27 41 L24 19 L21 41 L11 41 Z" />
      </svg>
    )
  }

  if (garmentId === 'gown' || garmentId === 'slip' || garmentId === 'overall' || garmentId === 'dress') {
    return (
      <svg
        viewBox="0 0 48 48"
        aria-hidden
        className="h-12 w-12 fill-current"
      >
        <path d="M20 8 L18 14 L12 40 L36 40 L30 14 L28 8 Z M22 8 L26 8 L26 12 L22 12 Z" />
      </svg>
    )
  }

  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden
      className="h-12 w-12 fill-current"
    >
      <path d="M14 12 L8 18 L12 22 L16 18 L16 40 L32 40 L32 18 L36 22 L40 18 L34 12 L28 16 L20 16 Z" />
    </svg>
  )
}


/** Outline glyphs for pieces not built yet. */
export function PlannedGlyph({ id }: { id: string }) {
  if (id === 'cap') {
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path d="M10 30 Q10 14 24 14 Q38 14 38 30 Z M8 30 L44 30 L44 34 L8 34 Z" />
      </svg>
    )
  }

  if (id === 'tote') {
    return (
      <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
        <path d="M12 18 L36 18 L38 42 L10 42 Z M18 18 Q18 8 24 8 Q30 8 30 18 L27 18 Q27 11 24 11 Q21 11 21 18 Z" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 48 48" aria-hidden className="h-12 w-12 fill-current">
      <path d="M11 32 Q11 12 24 12 Q37 12 37 32 Z M9 32 L39 32 L39 38 L9 38 Z" />
    </svg>
  )
}
