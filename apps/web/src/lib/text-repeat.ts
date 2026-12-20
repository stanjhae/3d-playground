/**
 * Where the copies of a word go when it is repeated over a side (client
 * review, 19 Dec: an all-over pattern of the word). A straight grid centred
 * on the side and turned as a whole, so each word and each row lean by the
 * same angle. Covering the side comes before the exact gap: the spacing is
 * the nearest to the one asked for that brings words to every edge. A
 * layer's centre has to lie on its side (`canonical-document.ts`), so a word
 * can hang over an edge by half and no more.
 */

/** The gap between words, in heights of the word. About: see `repeatSpots`. */
export const REPEAT_SPACING = { min: 0.25, max: 4, step: 0.25, initial: 1 } as const

export type RepeatSpot = { x: number; y: number }

type Grid = { across: number; up: number; offsetX: number; offsetY: number }

/**
 * Along one edge of the side, for words square to it: the step nearest
 * `step` whose end words reach both edges, and how many words that is. One
 * word alone where two would touch.
 */
function fitAlong({ length, size, step, least }: { length: number; size: number; step: number; least: number }): { step: number; count: number } {
  let best = { step, count: 1 }
  let off = Infinity

  for (let count = 2; (count - 1) * least <= length; count += 1) {
    // End words flush with the edges, up to centred on them.
    const from = Math.max(least, (length - size) / (count - 1))
    const to = length / (count - 1)
    const fitted = Math.min(to, Math.max(from, step))

    if (Math.abs(fitted - step) < off) {
      off = Math.abs(fitted - step)
      best = { step: fitted, count }
    }
  }

  return size >= length && step >= length / 2 ? { step, count: 1 } : best
}

/** Steps tried either side of the one asked for, nearest first. */
const STRETCHES = Array.from({ length: 23 }, (_, index) => 1.05 ** ((index % 2 === 0 ? -1 : 1) * Math.ceil(index / 2)))

/** What a margin near or over half a step costs, against changing the spacing. */
const OVER_HALF = 10

/** Points tried along each edge of the side, corners included. */
const EDGE_POINTS = 24

/** The side, the word's size on it and the turn, in panel heights. */
type Side = { aspect: number; cos: number; sin: number; width: number; height: number; least: number }

/**
 * The grid's words, in panel heights from the side's middle. One centred just
 * past an edge is pulled back onto it, the least moved first, wherever it
 * keeps half the least gap to the rest: left out, it would leave the edge bare.
 */
function gridSpots({ grid, aspect, cos, sin, width, height, least }: Side & { grid: Grid }) {
  const reach = (Math.hypot(aspect, 1) + width + height) / 2
  const columns = Math.ceil(reach / grid.across) + 1
  const rows = Math.ceil(reach / grid.up) + 1
  const spots: RepeatSpot[] = []
  const past: (RepeatSpot & { moved: number })[] = []
  // How far a turned word reaches from its centre, across the side and up it.
  const reachX = (Math.abs(width * cos) + Math.abs(height * sin)) / 2
  const reachY = (Math.abs(width * sin) + Math.abs(height * cos)) / 2

  for (let row = -rows; row <= rows; row += 1) {
    for (let column = -columns; column <= columns; column += 1) {
      const localX = (column + grid.offsetX) * grid.across
      const localY = (row + grid.offsetY) * grid.up
      const x = localX * cos - localY * sin
      const y = localX * sin + localY * cos

      if (Math.abs(x) <= aspect / 2 + 1e-9 && Math.abs(y) <= 0.5 + 1e-9) {
        spots.push({ x, y })
      } else if (Math.abs(x) < aspect / 2 + reachX && Math.abs(y) < 0.5 + reachY) {
        const onX = Math.min(aspect / 2, Math.max(-aspect / 2, x))
        const onY = Math.min(0.5, Math.max(-0.5, y))
        past.push({ x: onX, y: onY, moved: Math.hypot(x - onX, y - onY) })
      }
    }
  }

  for (const { x, y } of past.sort((a, b) => a.moved - b.moved)) {
    const clear = spots.every((spot) => {
      const dx = x - spot.x
      const dy = y - spot.y
      return Math.abs(dx * cos + dy * sin) >= width + least / 2 || Math.abs(dy * cos - dx * sin) >= height + least / 2
    })

    if (clear) {
      spots.push({ x, y })
    }
  }

  return spots
}

/** The widest bare margin at the side's edges, in steps of the spacing asked for: how far the barest point is past its nearest word. */
function bareMargin({ grid, across, up, above, ...side }: Side & { grid: Grid; across: number; up: number; above: number }) {
  const { aspect, cos, sin, width, height } = side
  const spots = gridSpots({ grid, ...side })
  let worst = 0

  for (let index = 0; index <= EDGE_POINTS; index += 1) {
    const along = index / EDGE_POINTS - 0.5

    for (const [x, y] of [[along * aspect, 0.5], [along * aspect, -0.5], [aspect / 2, along], [-aspect / 2, along]] as const) {
      let nearest = Infinity

      for (const spot of spots) {
        const dx = x - spot.x
        const dy = y - spot.y
        const past = Math.max((Math.abs(dx * cos + dy * sin) - width / 2) / across, (Math.abs(dy * cos - dx * sin) - height / 2) / up)
        nearest = Math.min(nearest, past)
      }

      worst = Math.max(worst, nearest)

      // Already worse than a grid found: no need to finish.
      if (worst >= above) {
        return worst
      }
    }
  }

  return worst
}

/** The grid for words at a slant: of those near the spacing asked for, the one that leaves least bare for the least change. */
function slantedGrid({ across, up, ...side }: Side & { across: number; up: number }): Grid {
  let best: Grid = { across, up, offsetX: 0, offsetY: 0 }
  let cost = Infinity

  for (const stretchX of STRETCHES) {
    for (const stretchY of STRETCHES) {
      const change = Math.abs(Math.log(stretchX)) + Math.abs(Math.log(stretchY))

      if (change >= cost || across * stretchX < side.width + side.least || up * stretchY < side.height + side.least) {
        continue
      }

      // Centred on the side either on a word or on the gap between two.
      for (const offsetX of [0, 0.5]) {
        for (const offsetY of [0, 0.5]) {
          const grid = { across: across * stretchX, up: up * stretchY, offsetX, offsetY }
          const bare = bareMargin({ grid, across, up, ...side, above: cost - change })
          const total = change + bare + OVER_HALF * Math.max(0, bare - 0.45)

          if (total < cost) {
            cost = total
            best = grid
          }
        }
      }
    }
  }

  return best
}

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
  /** Where the repeated word is: the spot nearest it comes first. */
  anchor: RepeatSpot
  /** About how far apart, in heights of the word: fitted so the words reach every edge. */
  spacing: number
  /** Radians, as a layer's `rotation` is drawn: clockwise on the side (`paint-atlas.ts`). */
  angle: number
}): RepeatSpot[] {
  // Measured in panel heights both ways, as the cloth is, so a turn never skews the grid.
  const width = Math.max(0.005, box.width * aspect)
  const height = Math.max(0.005, box.height)
  const gap = Math.max(REPEAT_SPACING.min, spacing) * height
  const least = REPEAT_SPACING.min * height
  // Positions run up the side, so a clockwise turn is a negative one here.
  const quarters = Math.round(angle / (Math.PI / 2))
  const square = Math.abs(angle - quarters * (Math.PI / 2)) < 1e-6
  const turn = square ? -quarters * (Math.PI / 2) : -angle
  const cos = Math.cos(turn)
  const sin = Math.sin(turn)
  const steps = { across: width + gap, up: height + gap }
  const side: Side = { aspect, cos, sin, width, height, least }
  let grid: Grid

  if (square) {
    const [along, over] = quarters % 2 === 0 ? [aspect, 1] : [1, aspect]
    const columns = fitAlong({ length: along, size: width, step: steps.across, least: width + least })
    const rows = fitAlong({ length: over, size: height, step: steps.up, least: height + least })
    grid = { across: columns.step, up: rows.step, offsetX: columns.count % 2 === 0 ? 0.5 : 0, offsetY: rows.count % 2 === 0 ? 0.5 : 0 }
  } else {
    grid = slantedGrid({ ...steps, ...side })
  }

  const found = gridSpots({ grid, ...side })
  const at = { x: (anchor.x - 0.5) * aspect, y: anchor.y - 0.5 }
  const from = ({ spot, to }: { spot: RepeatSpot; to: RepeatSpot }) => Math.hypot(spot.x - to.x, spot.y - to.y)
  // A word bigger than the side can leave no spot on it: the middle, then.
  const own = found.reduce((best, spot) => (from({ spot, to: at }) < from({ spot: best, to: at }) ? spot : best), found[0] ?? { x: 0, y: 0 })
  const share = (value: number) => Math.min(1, Math.max(0, value))

  // Nearest first: cut short by a side's limit, the set stays whole round the word.
  return (found.length > 0 ? found : [own])
    .sort((a, b) => from({ spot: a, to: own }) - from({ spot: b, to: own }))
    .map(({ x, y }) => ({ x: share(x / aspect + 0.5), y: share(y + 0.5) }))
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
