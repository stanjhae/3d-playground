import { type ColourPatternId, THUMBNAIL_BANDS, colourPatternInk } from '../../../lib/base-motifs'

/** Drawn thumbnails by pattern and colours: the whole catalogue in a few colourings. */
const drawn = new Map<string, string>()
const LIMIT = 160

const SIZE = 128

/**
 * A close look at a pattern in the garment's own colours (2 Dec: grey
 * previews hid what it would look like on the cloth), drawn by the same rule
 * as the garment, as a data URL. Empty where there is no canvas.
 */
export function patternThumbnail({ pattern, ground, ink }: { pattern: ColourPatternId; ground: string; ink: string }) {
  const key = `${pattern} ${ground} ${ink}`
  const known = drawn.get(key)

  if (known || typeof document === 'undefined') {
    return known ?? ''
  }

  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const context = canvas.getContext('2d')

  if (!context) {
    return ''
  }

  const bands = THUMBNAIL_BANDS[pattern]
  context.fillStyle = ground
  context.fillRect(0, 0, SIZE, SIZE)
  context.fillStyle = ink

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      if (colourPatternInk({ pattern, x: ((x + 0.5) / SIZE) * bands, y: ((y + 0.5) / SIZE) * bands })) {
        context.fillRect(x, y, 1, 1)
      }
    }
  }

  const url = canvas.toDataURL()
  drawn.set(key, url)

  if (drawn.size > LIMIT) {
    drawn.delete(drawn.keys().next().value!)
  }

  return url
}
