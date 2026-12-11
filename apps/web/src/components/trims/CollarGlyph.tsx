import type { CollarStyle } from '../../lib/trims/garment-trims'

/**
 * A small drawing of each collar (client mockup, 11 Dec: collar types as
 * pictures): the neckline from the front, with the collar in the ink
 * colour. Drawn, not photographed, so it follows the text colour and
 * reads on the chosen tile too.
 */
export function CollarGlyph({ style }: { style: CollarStyle | 'none' }) {
  return (
    <svg viewBox="0 0 48 32" aria-hidden className="h-8 w-12 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round">
      {/* Shoulders and the body's top edge, the same on every one. */}
      <path d="M4 30 V14 L16 6 M44 30 V14 L32 6" opacity={0.45} />
      {style === 'none' ? <path d="M16 6 Q24 16 32 6" /> : null}
      {style === 'rib' ? (
        <>
          <path d="M16 6 Q24 16 32 6" />
          <path d="M14.5 4.5 Q24 19 33.5 4.5" />
        </>
      ) : null}
      {style === 'shirt' ? (
        <>
          <path d="M16 6 L24 15 L32 6" />
          <path d="M16 6 L13 15 L22 17 L24 15 L26 17 L35 15 L32 6" fill="currentColor" fillOpacity={0.15} />
          <path d="M24 15 V30" opacity={0.45} />
        </>
      ) : null}
      {style === 'polo' ? (
        <>
          <path d="M16 6 L24 13 L32 6" />
          <path d="M16 6 L14 13 L21 15 L24 13 L27 15 L34 13 L32 6" fill="currentColor" fillOpacity={0.15} />
          <path d="M22 13 V24 H26 V13" />
          <circle cx={24} cy={17} r={0.8} fill="currentColor" />
          <circle cx={24} cy={21} r={0.8} fill="currentColor" />
        </>
      ) : null}
    </svg>
  )
}
