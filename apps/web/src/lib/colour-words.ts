import { INK_COLORS } from './paint-colors'

/**
 * A colour in plain words ("navy", "off-white", "dark green"), for screen
 * readers: the 3D stage's name says what colour the garment is (workstream
 * K, 6 Dec). The house palette's own names win; any other colour gets the
 * nearest everyday name from its hue and lightness.
 */
export function colourWords({ color }: { color: string | null | undefined }): string | null {
  const hex = color?.trim().replace(/^#/, '') ?? ''
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex.slice(0, 6)

  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return null
  }

  const named = INK_COLORS.find((ink) => ink.value.replace(/^#/, '').toLowerCase() === full.toLowerCase())

  if (named) {
    return named.name.toLowerCase()
  }

  const [r, g, b] = [0, 2, 4].map((start) => Number.parseInt(full.slice(start, start + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  const spread = max - min
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * lightness - 1))

  if (lightness < 0.12) {
    return 'black'
  }

  if (lightness > 0.9 && saturation < 0.5) {
    return lightness > 0.97 && saturation < 0.2 ? 'white' : 'off-white'
  }

  if (saturation < 0.12) {
    return lightness < 0.35 ? 'dark grey' : lightness > 0.7 ? 'light grey' : 'grey'
  }

  const hue =
    spread === 0
      ? 0
      : max === r
        ? (((g - b) / spread) % 6) * 60
        : max === g
          ? ((b - r) / spread + 2) * 60
          : ((r - g) / spread + 4) * 60
  const degrees = (hue + 360) % 360
  const family =
    degrees < 15 || degrees >= 335
      ? 'red'
      : degrees < 40
        ? 'orange'
        : degrees < 65
          ? 'yellow'
          : degrees < 165
            ? 'green'
            : degrees < 195
              ? 'teal'
              : degrees < 255
                ? 'blue'
                : degrees < 290
                  ? 'purple'
                  : 'pink'

  // Dark orange reads as brown, dark blue as navy, as people say them.
  if (family === 'orange' && lightness < 0.4) {
    return 'brown'
  }

  if (family === 'blue' && lightness < 0.3) {
    return 'navy'
  }

  return lightness < 0.3 ? `dark ${family}` : lightness > 0.75 ? `light ${family}` : family
}
