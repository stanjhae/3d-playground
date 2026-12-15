import type { CanonicalTextFace } from './canonical-document'

/**
 * The text faces the studio ships (tester, 22 Nov: "different fonts to
 * choose from"). One row per canonical face: how it is drawn on canvas and
 * named in the picker, and where it comes from. Every font is bundled
 * (`@fontsource`, under `font-src 'self'`) and freely licensed.
 * `scripts/glyph-coverage.mjs` reads the same stylesheets.
 */
export type TextFaceInfo = {
  face: CanonicalTextFace
  /** What the picker calls it. */
  label: string
  family: string
  /** The weight drawn, as bundled. */
  weight: number
  /** Drawn while the face loads, or if it never does. */
  fallback: string
  package: string
  license: 'OFL-1.1' | 'Apache-2.0'
  /**
   * The face's real bold, heavier than `weight`, bundled (client mockups,
   * 11 Dec); null where the family has nothing heavier, and Bold is off for
   * it. `family` names a face registered under its own name, where adding the
   * weight to the family would change how a regular word already draws.
   */
  bold: { weight: number; family?: string } | null
  /**
   * Italic: the family's own italic ('face'), a slant drawn by leaning the
   * upright letters ('slant', for faces with no italic whose letters lean
   * well), or none (null: Italic is off for it).
   */
  italic: 'face' | 'slant' | null
  /** Why Bold or Italic is off for this face, said beside the button. */
  styleNote?: string
}

export const TEXT_FACE_CATALOGUE: Record<CanonicalTextFace, TextFaceInfo> = {
  display: {
    face: 'display',
    label: 'Serif',
    family: 'Cormorant Garamond',
    weight: 600,
    fallback: 'Palatino, "Iowan Old Style", Georgia, serif',
    package: '@fontsource/cormorant-garamond',
    license: 'OFL-1.1',
    bold: { weight: 700 },
    italic: 'face',
  },
  sans: {
    face: 'sans',
    label: 'Sans',
    family: 'Outfit',
    // As drawn since #155; the browser picks the nearest bundled weight.
    weight: 600,
    fallback: '"Avenir Next", "Segoe UI", system-ui, sans-serif',
    package: '@fontsource/outfit',
    license: 'OFL-1.1',
    // Outfit 800, under its own name: a heavier Outfit in the family would
    // be picked for the regular 600 and change every Sans word already drawn.
    bold: { weight: 800, family: 'Outfit Heavy' },
    italic: 'slant',
  },
  slab: {
    face: 'slab',
    label: 'Slab',
    family: 'Roboto Slab',
    weight: 700,
    fallback: 'Rockwell, "Courier New", serif',
    package: '@fontsource/roboto-slab',
    license: 'Apache-2.0',
    bold: { weight: 900 },
    italic: 'slant',
  },
  condensed: {
    face: 'condensed',
    label: 'Condensed',
    family: 'Oswald',
    weight: 600,
    fallback: '"Arial Narrow", Impact, sans-serif',
    package: '@fontsource/oswald',
    license: 'OFL-1.1',
    bold: { weight: 700 },
    italic: 'slant',
  },
  script: {
    face: 'script',
    label: 'Script',
    family: 'Pacifico',
    weight: 400,
    fallback: '"Brush Script MT", cursive',
    package: '@fontsource/pacifico',
    license: 'OFL-1.1',
    bold: null,
    italic: null,
    styleNote: 'Script comes in one weight and already leans',
  },
  marker: {
    face: 'marker',
    label: 'Marker',
    family: 'Sedgwick Ave',
    weight: 400,
    fallback: '"Marker Felt", "Comic Sans MS", cursive',
    package: '@fontsource/sedgwick-ave',
    license: 'OFL-1.1',
    bold: null,
    italic: null,
    styleNote: 'Marker is hand-drawn in one weight and slant',
  },
  mono: {
    face: 'mono',
    label: 'Mono',
    family: 'Space Mono',
    weight: 700,
    fallback: 'Menlo, Consolas, monospace',
    package: '@fontsource/space-mono',
    license: 'OFL-1.1',
    // Drawn at 700, the heaviest Space Mono there is.
    bold: null,
    italic: 'face',
    styleNote: 'Mono is already at its boldest',
  },
  blackletter: {
    face: 'blackletter',
    label: 'Gothic',
    family: 'UnifrakturMaguntia',
    weight: 400,
    fallback: '"Old English Text MT", serif',
    package: '@fontsource/unifrakturmaguntia',
    license: 'OFL-1.1',
    bold: null,
    italic: null,
    styleNote: 'Gothic comes in one weight and stands upright',
  },
}

/** Bold and italic as a face can draw them: a style it has no face for is dropped. */
export function faceStyle({
  face,
  bold = false,
  italic = false,
}: {
  face: CanonicalTextFace
  bold?: boolean
  italic?: boolean
}) {
  const info = TEXT_FACE_CATALOGUE[face]
  const heavy = bold && info.bold ? info.bold : null
  const italicFace = italic && info.italic === 'face'

  return {
    family: heavy?.family ?? info.family,
    weight: heavy?.weight ?? info.weight,
    /** The font's own italic, asked for by name. */
    italicFace,
    /** Lean the upright letters: the face has no italic of its own. */
    slant: italic && info.italic === 'slant',
  }
}

/** The canvas/CSS font for a face at a size, bold or italic where it has them. */
export function faceCss({
  face,
  size,
  bold = false,
  italic = false,
}: {
  face: CanonicalTextFace
  size: number
  bold?: boolean
  italic?: boolean
}) {
  const style = faceStyle({ face, bold, italic })
  return `${style.italicFace ? 'italic ' : ''}${style.weight} ${size}px "${style.family}"`
}

/** How far a slanted word leans: the shear of a typical oblique, about 12°. */
export const TEXT_SLANT = Math.tan((12 * Math.PI) / 180)
