export type InkColor = {
  id: string
  name: string
  value: string
}

export const INK_COLORS: readonly InkColor[] = [
  { id: 'ink', name: 'Ink', value: '#1a1c22' },
  { id: 'ivory', name: 'Ivory', value: '#f4ead4' },
  { id: 'brass', name: 'Brass', value: '#c4a15a' },
  { id: 'blush', name: 'Blush', value: '#e8c4b8' },
  { id: 'oxblood', name: 'Oxblood', value: '#6b1d2a' },
  { id: 'meadow', name: 'Meadow', value: '#6b7c4a' },
  { id: 'night', name: 'Navy', value: '#1f2a44' },
  { id: 'house', name: 'White', value: '#ffffff' },
]

export const INK_WIDTHS = [0.014, 0.024, 0.04] as const

export const TYPE_SIZES = [
  // Lettering for a label or a small line (client clip 12, 11 Dec).
  { id: 'xsmall', label: 'Extra small', scale: 0.03 },
  { id: 'small', label: 'Small', scale: 0.07 },
  { id: 'look', label: 'Medium', scale: 0.12 },
  { id: 'banner', label: 'Large', scale: 0.2 },
] as const

export function getInkColor({ id }: { id: string }) {
  return INK_COLORS.find((color) => color.id === id) ?? INK_COLORS[0]
}
