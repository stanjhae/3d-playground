/**
 * Where the copies of a word go when it is repeated over a side (client
 * review, 19 Dec: text that repeats across the garment). A straight grid
 * through the word itself, turned as a whole, so each word and each row
 * lean by the same angle. The word stays where it is; the rest go round it.
 */

/** The gap between words, in heights of the word. */
export const REPEAT_SPACING = { min: 0.25, max: 4, step: 0.25, initial: 1 } as const

export type RepeatSpot = { x: number; y: number }

export function repeatSpots({
  box,
  aspect,
  anchor,
  spacing,
  angle,
}: {
  /** The word's width and height unturned, as shares of its side. */
  box: { width: number; height: number }
  /** The side's width over its height on the cloth. */
  aspect: number
  /** The word that is repeated: always the first spot. */
  anchor: RepeatSpot
  spacing: number
  /** Radians, as a layer's `rotation` is drawn: clockwise on the side (`paint-atlas.ts`). */
  angle: number
}): RepeatSpot[] {
  // Measured in panel heights both ways, as the cloth is, so a turn never skews the grid.
  const width = Math.max(0.005, box.width * aspect)
  const height = Math.max(0.005, box.height)
  const gap = Math.max(REPEAT_SPACING.min, spacing) * height
  const across = width + gap
  const up = height + gap
  const cos = Math.cos(angle)
  // Positions run up the side, so a clockwise turn is a negative one here.
  const sin = -Math.sin(angle)
  const reach = Math.hypot(aspect, 1)
  const columns = Math.ceil(reach / across)
  const rows = Math.ceil(reach / up)
  const spots: (RepeatSpot & { distance: number })[] = []

  for (let row = -rows; row <= rows; row += 1) {
    for (let column = -columns; column <= columns; column += 1) {
      const localX = column * across
      const localY = row * up
      const x = anchor.x + (localX * cos - localY * sin) / aspect
      const y = anchor.y + localX * sin + localY * cos
      const own = row === 0 && column === 0

      if (own || (x >= 0 && x <= 1 && y >= 0 && y <= 1)) {
        spots.push({ x, y, distance: own ? -1 : Math.hypot(localX, localY) })
      }
    }
  }

  // Nearest first: cut short by a side's limit, the set stays whole round the word.
  return spots.sort((a, b) => a.distance - b.distance).map(({ x, y }) => ({ x, y }))
}

export type TextRepeatResult = {
  /** Words now on the garment, the one repeated included. */
  placed: number
  /** Words it would take to cover what was asked for. */
  wanted: number
  sides: 'this' | 'all'
}

/** What a repeat did, said on screen and aloud: never short of words without saying so. */
export function repeatMessage({ result, side, limit }: { result: TextRepeatResult; side: string; limit: number }) {
  const where = result.sides === 'all' ? 'every side' : `the ${side}`

  if (result.placed < result.wanted) {
    return `${result.placed} of ${result.wanted} words fit: a side holds ${limit} layers. Undo, then add more space or make the word bigger to cover ${where}.`
  }

  return result.placed === 1
    ? `One word already covers ${where} at this spacing. Use less space or a smaller word.`
    : `Repeated over ${where}, ${result.placed} words. Undo takes it back.`
}
