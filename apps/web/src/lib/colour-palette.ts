import { colourWords } from './colour-words'
import { INK_COLORS, type InkColor } from './paint-colors'

/**
 * The studio's colour palette, laid out as Office lays out its own (client,
 * 19 Dec): ten base colours, a column of five tints and shades under each,
 * and ten standard brights.
 *
 * The base row is the eight house colours, which saved designs and the rest
 * of the studio already name, plus a mid grey and teal, the two gaps a
 * clothing range would notice: neutrals first (white, ink, grey, ivory), then
 * the hues from warm to cool.
 *
 * The columns were built in OKLCH by `rampColours` (`colour-ramp.ts`) from
 * the recipes in `colour-palette.test.ts`, which fails if they drift. Only
 * the plain hex values ship.
 */

export type PaletteColumn = {
  base: InkColor
  /** What the column's tints and shades are called: "Light olive", "Dark olive". */
  family: string
  /** Five steps, light to dark. */
  steps: readonly string[]
}

function house(id: string) {
  return INK_COLORS.find((ink) => ink.id === id)!
}

export const PALETTE_COLUMNS: readonly PaletteColumn[] = [
  { base: house('house'), family: 'stone', steps: ['#edebe5', '#cbc7bd', '#aba496', '#898275', '#696355'] },
  { base: house('ink'), family: 'slate', steps: ['#cdd5e2', '#a2afc4', '#7c8aa2', '#5a677e', '#39455b'] },
  { base: { id: 'grey', name: 'Grey', value: '#a3a3a3' }, family: 'grey', steps: ['#e1e1e1', '#b4b4b4', '#898989', '#606060', '#3a3a3a'] },
  { base: house('ivory'), family: 'sand', steps: ['#e8d8c2', '#c5a980', '#9c7e4e', '#725525', '#483000'] },
  { base: house('brass'), family: 'gold', steps: ['#f6e7c3', '#dbbe76', '#bf9506', '#947200', '#6a5100'] },
  { base: house('blush'), family: 'clay', steps: ['#ffdcd0', '#f39f82', '#d26b46', '#a24019', '#6b2100'] },
  { base: house('oxblood'), family: 'rose', steps: ['#ffdade', '#f8899c', '#c94c67', '#90103a', '#490018'] },
  { base: house('meadow'), family: 'olive', steps: ['#e2ecd3', '#acc18a', '#7b944e', '#516720', '#2c3c00'] },
  { base: { id: 'teal', name: 'Teal', value: '#1f7a7a' }, family: 'teal', steps: ['#d1efee', '#7ec4c4', '#339797', '#006767', '#003839'] },
  { base: house('night'), family: 'blue', steps: ['#d5e6ff', '#8ab9ff', '#4e8ce6', '#2460b7', '#003981'] },
]

export const STEP_WORDS = ['Very light', 'Light', 'Medium', 'Dark', 'Very dark'] as const

export const PALETTE_BASE: readonly InkColor[] = PALETTE_COLUMNS.map((column) => column.base)

/** Row by row, as drawn: every column's lightest step first. */
export const PALETTE_TINTS: readonly (readonly InkColor[])[] = STEP_WORDS.map((word, step) =>
  PALETTE_COLUMNS.map(({ base, family, steps }) => ({ id: `${base.id}-${step + 1}`, name: `${word} ${family}`, value: steps[step]! })),
)

export const PALETTE_STANDARD: readonly InkColor[] = [
  { id: 'red', name: 'Red', value: '#e3242b' },
  { id: 'orange', name: 'Orange', value: '#f57c1f' },
  { id: 'yellow', name: 'Yellow', value: '#ffd500' },
  { id: 'lime', name: 'Lime', value: '#a4d233' },
  { id: 'green', name: 'Green', value: '#1fa14a' },
  { id: 'turquoise', name: 'Turquoise', value: '#19b5b1' },
  { id: 'sky', name: 'Sky blue', value: '#38a9f0' },
  { id: 'blue', name: 'Blue', value: '#1c54d4' },
  { id: 'purple', name: 'Purple', value: '#7b2fbe' },
  { id: 'pink', name: 'Hot pink', value: '#ec2f8c' },
]

const NAMES = new Map([...PALETTE_BASE, ...PALETTE_TINTS.flat(), ...PALETTE_STANDARD].map(({ name, value }) => [value, name]))

/** A colour in plain words: its own name on the palette, else the nearest everyday one. */
export function colourName({ color }: { color: string }) {
  const known = NAMES.get(color.toLowerCase())

  if (known) {
    return known
  }

  const words = colourWords({ color })
  return words ? `${words[0]!.toUpperCase()}${words.slice(1)}` : 'Custom colour'
}

function channels({ hex }: { hex: string }) {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number]
}

/** WCAG relative luminance of `#rrggbb`. */
function luminance({ hex }: { hex: string }) {
  const [r, g, b] = channels({ hex }).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Black or white, whichever shows better on `#rrggbb` (always 4.5:1 or more): the tick's colour. */
export function tickColour({ hex }: { hex: string }) {
  const light = luminance({ hex })
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? '#000000' : '#ffffff'
}

/** Hue 0 to 360, saturation and value 0 to 1. */
export type Hsv = { h: number; s: number; v: number }

export function hexToHsv({ hex }: { hex: string }): Hsv {
  const [r, g, b] = channels({ hex })
  const max = Math.max(r, g, b)
  const spread = max - Math.min(r, g, b)
  const sector = spread === 0 ? 0 : max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  return { h: (sector * 60 + 360) % 360, s: max === 0 ? 0 : spread / max, v: max }
}

export function hsvToHex({ h, s, v }: Hsv) {
  return `#${[5, 3, 1]
    .map((n) => {
      const k = (n + h / 60) % 6
      return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}
