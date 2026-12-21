/**
 * Two-colour motifs for the garment's base (tester, 22 Nov: "a few more
 * interesting patterns", such as dragon scales, honeycomb and leopard).
 * Like stripes and check they are drawn per atlas pixel from a rule, so the
 * 2D panel, the 3D garment and published art agree at any size, and they
 * carry no third-party rights.
 *
 * `x` and `y` are in bands along the pattern's own axes: one repeat
 * (`period`) is two bands, as for stripes.
 */

export const MOTIF_IDS = [
  'dots',
  'chevron',
  'houndstooth',
  'honeycomb',
  'scales',
  'leopard',
  // The Patterns step's catalogue (client, 19 Dec: "could we add more predefined patterns?").
  'pinstripe',
  'thin-stripe',
  'wide-stripe',
  'windowpane',
  'gingham',
  'tartan',
  'argyle',
  'herringbone',
  'basketweave',
  'zigzag',
  'waves',
  'pin-dots',
  'big-dots',
  'stars',
  'camouflage',
  'zebra',
  'giraffe',
  'floral',
] as const

export type MotifId = (typeof MOTIF_IDS)[number]

export const MOTIF_LABELS: Record<MotifId, string> = {
  dots: 'Dots',
  chevron: 'Chevron',
  houndstooth: 'Houndstooth',
  honeycomb: 'Honeycomb',
  scales: 'Scales',
  leopard: 'Leopard',
  pinstripe: 'Pinstripe',
  'thin-stripe': 'Thin stripe',
  'wide-stripe': 'Wide stripe',
  windowpane: 'Windowpane',
  gingham: 'Gingham',
  tartan: 'Tartan',
  argyle: 'Argyle',
  herringbone: 'Herringbone',
  basketweave: 'Basketweave',
  zigzag: 'Zigzag',
  waves: 'Waves',
  'pin-dots': 'Pin dots',
  'big-dots': 'Big dots',
  stars: 'Stars',
  camouflage: 'Camouflage',
  zebra: 'Zebra',
  giraffe: 'Giraffe',
  floral: 'Floral outline',
}

/**
 * The smallest block of a motif that repeats, in bands (a `period` is two
 * bands): moved by `x` across or `y` down, the motif lands on itself, so it
 * has no seam anywhere. Null where it never repeats (Leopard scatters its
 * rosettes over the whole garment), which has no seam either.
 */
export const MOTIF_REPEATS: Record<MotifId, { x: number; y: number } | null> = {
  dots: { x: 2, y: 4 },
  chevron: { x: 2, y: 2 },
  houndstooth: { x: 2, y: 2 },
  honeycomb: { x: 2, y: 2 * Math.sqrt(3) },
  scales: { x: 2, y: 4 },
  leopard: null,
  pinstripe: { x: 0.5, y: 2 },
  'thin-stripe': { x: 2, y: 1 },
  'wide-stripe': { x: 2, y: 4 },
  windowpane: { x: 2, y: 2 },
  gingham: { x: 1, y: 1 },
  tartan: { x: 4, y: 4 },
  argyle: { x: 2, y: 3 },
  herringbone: { x: 1, y: 0.25 },
  basketweave: { x: 2, y: 2 },
  zigzag: { x: 1, y: 1 },
  waves: { x: 2, y: 1 },
  'pin-dots': { x: 0.5, y: 1 },
  'big-dots': { x: 4, y: 8 },
  stars: { x: 2, y: 4 },
  camouflage: { x: 8, y: 8 },
  zebra: { x: 8, y: 8 },
  giraffe: { x: 6, y: 6 },
  floral: { x: 4, y: 4 },
}

export function isMotifId(value: unknown): value is MotifId {
  return typeof value === 'string' && (MOTIF_IDS as readonly string[]).includes(value)
}

const fract = (value: number) => value - Math.floor(value)

/** Deterministic 0–1 hash of a cell, so a motif is the same on every draw. */
function cellHash(i: number, j: number, salt: number) {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(salt, 2246822519)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Polka dots on a half-drop grid. */
function dots(x: number, y: number) {
  const row = Math.floor(y / 2)
  const u = fract(x / 2 + (row % 2 === 0 ? 0 : 0.5)) - 0.5
  const v = fract(y / 2) - 0.5
  return u * u + v * v < 0.28 * 0.28
}

/** Zigzag bands. */
function chevron(x: number, y: number) {
  return Math.floor(y + Math.abs(fract(x / 2) * 2 - 1) * 2) % 2 === 0
}

/** A broken check: solid squares, and diagonal teeth in the others. */
function houndstooth(x: number, y: number) {
  const u = fract(x / 2)
  const v = fract(y / 2)

  if ((Math.floor(u * 2) + Math.floor(v * 2)) % 2 === 0) {
    return u < 0.5 && v < 0.5
      ? true
      : fract((u + v) * 2) < 0.5
  }

  return false
}

const ROOT3 = Math.sqrt(3)

/** Hexagon outlines, pointy side up. */
function honeycomb(x: number, y: number) {
  // One hexagon across a repeat.
  const size = 1 / ROOT3
  const px = x / 2
  const py = y / 2
  const q = ((ROOT3 / 3) * px - py / 3) / size
  const r = ((2 / 3) * py) / size
  // Round to the nearest hexagon (cube coordinates).
  let rx = Math.round(q)
  let rz = Math.round(r)
  const ry = Math.round(-q - r)
  const dx = Math.abs(rx - q)
  const dz = Math.abs(rz - r)
  const dy = Math.abs(ry + q + r)

  if (dx > dy && dx > dz) {
    rx = -ry - rz
  } else if (!(dy > dz)) {
    rz = -rx - ry
  }

  const cx = size * ROOT3 * (rx + rz / 2)
  const cy = size * 1.5 * rz
  const ox = Math.abs(px - cx)
  const oy = Math.abs(py - cy)
  const inradius = (size * ROOT3) / 2
  const edge = Math.max(ox, ox * 0.5 + oy * (ROOT3 / 2)) / inradius
  return edge > 0.8
}

/** Overlapping scales: each row's arcs sit over the row below. */
function scales(x: number, y: number) {
  const px = x / 2
  const py = y / 2
  const row = Math.floor(py)

  // The scale in front is the one whose centre is lowest and still covers the point.
  for (const j of [row + 1, row]) {
    const shift = j % 2 === 0 ? 0 : 0.5
    const i = Math.round(px - shift)
    const cx = i + shift
    const distance = Math.hypot(px - cx, py - j)

    if (distance <= 0.62) {
      return distance > 0.48
    }
  }

  return false
}

/** Rosettes: broken rings around a dark centre, scattered from cell to cell. */
function leopard(x: number, y: number) {
  const px = x / 2
  const py = y / 2
  const ci = Math.floor(px)
  const cj = Math.floor(py)

  for (let j = cj - 1; j <= cj + 1; j += 1) {
    for (let i = ci - 1; i <= ci + 1; i += 1) {
      const cx = i + 0.25 + cellHash(i, j, 1) * 0.5
      const cy = j + 0.25 + cellHash(i, j, 2) * 0.5
      const size = 0.22 + cellHash(i, j, 3) * 0.12
      const dx = (px - cx) / size
      const dy = (py - cy) / (size * 0.82)
      const distance = Math.hypot(dx, dy)

      if (distance > 1.15) {
        continue
      }

      // A small solid spot in some rosettes.
      if (distance < 0.28 && cellHash(i, j, 4) > 0.5) {
        return true
      }

      if (distance > 0.72 && distance < 1.15) {
        // The ring breaks in two or three places.
        const angle = Math.atan2(dy, dx) / (Math.PI * 2) + 0.5
        const gaps = 2 + Math.floor(cellHash(i, j, 5) * 2)
        return fract(angle * gaps + cellHash(i, j, 6)) > 0.22
      }

      return false
    }
  }

  return false
}

const mod = (value: number, size: number) => ((value % size) + size) % size

/** Hashes of a wrapped lattice, worked out once each: the rules run for every pixel of the atlas. */
const LATTICES = new Map<number, Float64Array>()

function lattice(cells: number, salt: number) {
  const key = salt * 64 + cells
  const known = LATTICES.get(key)

  if (known) {
    return known
  }

  const values = Float64Array.from({ length: cells * cells }, (_, index) => cellHash(index % cells, Math.floor(index / cells), salt))
  LATTICES.set(key, values)
  return values
}

/** Smooth 0–1 noise on a lattice of `cells` × `cells` that wraps, so it meets itself at every edge. */
function wrappedNoise(x: number, y: number, cells: number, salt: number) {
  const values = lattice(cells, salt)
  const i = Math.floor(x)
  const j = Math.floor(y)
  const u = x - i
  const v = y - j
  const left = mod(i, cells)
  const right = (left + 1) % cells
  const top = mod(j, cells) * cells
  const bottom = (top + cells) % (cells * cells)
  const su = u * u * (3 - 2 * u)
  const sv = v * v * (3 - 2 * v)
  const above = values[top + left]! + (values[top + right]! - values[top + left]!) * su
  const below = values[bottom + left]! + (values[bottom + right]! - values[bottom + left]!) * su
  return above + (below - above) * sv
}

/** Fine vertical lines, four to a period. */
function pinstripe(x: number) {
  return Math.abs(fract(x * 2) - 0.5) < 0.07
}

/** Narrow bands with wide gaps, as on a sailor's jersey. */
function thinStripe(_x: number, y: number) {
  return fract(y) < 0.32
}

/** Blocks twice as deep as Stripe's. */
function wideStripe(_x: number, y: number) {
  return Math.floor(y / 2) % 2 === 0
}

/** A thin line each way, once a period. */
function windowpane(x: number, y: number) {
  return Math.abs(fract(x / 2) - 0.5) < 0.035 || Math.abs(fract(y / 2) - 0.5) < 0.035
}

/** Two sets of bands crossing: solid where both run, twill lines (the half tone) where one does. */
function gingham(x: number, y: number) {
  const across = fract(x) < 0.5
  const down = fract(y) < 0.5
  return across && down ? true : across || down ? fract((x + y) * 6) < 0.5 : false
}

/** One thread's place in the sett, 0 at its middle to 1 at its edge: a broad band and two fine lines (our own sett, no clan's). */
function tartanThread(at: number) {
  const d = Math.abs(fract(at) - 0.5) * 2
  return d < 0.3 || (d > 0.42 && d < 0.48) || (d > 0.86 && d < 0.94)
}

/** The sett in both directions, woven as a 2/2 twill is: each slanted line shows one direction or the other. */
function tartan(x: number, y: number) {
  return fract((x + y) * 4) < 0.5 ? tartanThread(x / 4) : tartanThread(y / 4)
}

/** Tall diamonds, crossed by fine lines in the other colour. */
function argyle(x: number, y: number) {
  const a = Math.abs(fract(x / 2) - 0.5)
  const b = Math.abs(fract(y / 3) - 0.5)
  const line = Math.abs(a - b) < 0.02
  return a + b < 0.5 !== line
}

/** Slanted yarns that turn back, and break, at every column. */
function herringbone(x: number, y: number) {
  const column = Math.floor(x * 2)
  const turned = mod(column, 2) === 1
  const along = fract(x * 2) / 2
  return fract((y + (turned ? 0.5 - along : along)) * 4 + (turned ? 0.5 : 0)) < 0.5
}

/** Three strands over, three strands down, block by block. */
function basketweave(x: number, y: number) {
  const over = mod(Math.floor(x) + Math.floor(y), 2) === 0
  return fract((over ? y : x) * 3) > 0.28
}

/** A thin line that zigzags; Chevron's bands are solid and wide. */
function zigzag(x: number, y: number) {
  return fract(y + Math.abs(fract(x) * 2 - 1) * 0.5) < 0.3
}

/** Rolling bands. */
function waves(x: number, y: number) {
  return fract(y + Math.sin(x * Math.PI) * 0.22) < 0.42
}

/** Dots on a half-drop grid `size` bands wide. */
function dotGrid({ x, y, size, radius }: { x: number; y: number; size: number; radius: number }) {
  const row = Math.floor(y / size)
  const u = fract(x / size + (mod(row, 2) === 0 ? 0 : 0.5)) - 0.5
  const v = fract(y / size) - 0.5
  return u * u + v * v < radius * radius
}

/** Five-pointed stars on a half-drop grid, every other row leaning the other way. */
function stars(x: number, y: number) {
  const row = Math.floor(y / 2)
  const odd = mod(row, 2) === 1
  const u = fract(x / 2 + (odd ? 0.5 : 0)) - 0.5
  const v = fract(y / 2) - 0.5
  const radius = Math.hypot(u, v)
  const turn = Math.atan2(u, -v) + (odd ? 0.3 : -0.3)
  // Within one point of the star, folded about its middle: 0 at the tip, π/5 at the notch.
  const slice = (2 * Math.PI) / 5
  const angle = Math.abs(mod(turn + slice / 2, slice) - slice / 2)
  const tip = 0.33
  const notch = tip * 0.42
  // The straight edge from the tip to the notch.
  const nx = notch * Math.sin(slice / 2)
  const ny = notch * Math.cos(slice / 2)
  const px = radius * Math.sin(angle)
  const py = radius * Math.cos(angle)
  return nx * (py - tip) - (ny - tip) * px < 0
}

/** Soft-edged patches, two sizes of noise cut at one height. */
function camouflage(x: number, y: number) {
  const broad = wrappedNoise(x, y, 8, 11)
  const fine = wrappedNoise(x * 2, y * 2, 16, 13)
  return broad * 0.78 + fine * 0.22 > 0.52
}

/** Stripes that bend, pinch and fork. */
function zebra(x: number, y: number) {
  const bend = (wrappedNoise(x * 0.5, y * 0.5, 4, 21) - 0.5) * 2.2 + (wrappedNoise(x, y, 8, 22) - 0.5) * 0.9
  const width = 0.46 + (wrappedNoise(x, y, 8, 23) - 0.5) * 0.36
  return fract(x * 0.75 + bend) < width
}

const GIRAFFE_CELLS = 6

/** A point in each cell of one repeat, worked out once: the rule runs for every pixel of the atlas. */
const GIRAFFE_POINTS = Array.from({ length: GIRAFFE_CELLS * GIRAFFE_CELLS }, (_, index) => {
  const i = index % GIRAFFE_CELLS
  const j = Math.floor(index / GIRAFFE_CELLS)
  return { x: 0.15 + cellHash(i, j, 31) * 0.7, y: 0.15 + cellHash(i, j, 32) * 0.7 }
})

/** Irregular plates with pale lines between: the space nearest each of a wrapped scatter of points. */
function giraffe(x: number, y: number) {
  const ci = Math.floor(x)
  const cj = Math.floor(y)
  let first = Infinity
  let firstX = 0
  let firstY = 0
  let second = Infinity
  let secondX = 0
  let secondY = 0

  for (let j = cj - 2; j <= cj + 2; j += 1) {
    for (let i = ci - 2; i <= ci + 2; i += 1) {
      const point = GIRAFFE_POINTS[mod(j, GIRAFFE_CELLS) * GIRAFFE_CELLS + mod(i, GIRAFFE_CELLS)]!
      const px = i + point.x
      const py = j + point.y
      const distance = (x - px) ** 2 + (y - py) ** 2

      if (distance < first) {
        second = first
        secondX = firstX
        secondY = firstY
        first = distance
        firstX = px
        firstY = py
      } else if (distance < second) {
        second = distance
        secondX = px
        secondY = py
      }
    }
  }

  // Distance to the line halfway between the two nearest points.
  return (second - first) / (2 * Math.max(1e-6, Math.hypot(secondX - firstX, secondY - firstY))) > 0.085
}

/** One flower drawn as a line: five petals round a ring, `size` bands from middle to tip. */
function flowerLine({ dx, dy, size, turn }: { dx: number; dy: number; size: number; turn: number }) {
  const radius = Math.hypot(dx, dy) / size

  if (radius > 1.08) {
    return false
  }

  const petal = Math.abs(Math.cos((Math.atan2(dy, dx) + turn) * 2.5))
  const rim = 0.5 + 0.5 * Math.sqrt(petal)
  const line = 0.075
  // The petals' edge, the ring at the middle, and a short vein up each petal.
  return Math.abs(radius - rim) < line || Math.abs(radius - 0.22) < line * 0.8 || (petal > 0.985 && radius > 0.4 && radius < 0.7)
}

const FLOWERS = [
  { x: 1, y: 1, size: 0.9, turn: 0.2 },
  { x: 3, y: 3, size: 0.9, turn: 0.9 },
  { x: 3.05, y: 0.95, size: 0.55, turn: 0.5 },
  { x: 0.95, y: 3.05, size: 0.55, turn: 1.3 },
] as const

/** Flowers in outline, large and small, each in its own turn; none reaches the next one's quarter. */
function floral(x: number, y: number) {
  const px = mod(x, 4)
  const py = mod(y, 4)
  const flower = FLOWERS[py < 2 ? (px < 2 ? 0 : 2) : px < 2 ? 3 : 1]
  return flowerLine({ dx: px - flower.x, dy: py - flower.y, size: flower.size, turn: flower.turn })
}

const RULES: Record<MotifId, (x: number, y: number) => boolean> = {
  dots,
  chevron,
  houndstooth,
  honeycomb,
  scales,
  leopard,
  pinstripe,
  'thin-stripe': thinStripe,
  'wide-stripe': wideStripe,
  windowpane,
  gingham,
  tartan,
  argyle,
  herringbone,
  basketweave,
  zigzag,
  waves,
  'pin-dots': (x, y) => dotGrid({ x, y, size: 0.5, radius: 0.22 }),
  'big-dots': (x, y) => dotGrid({ x, y, size: 4, radius: 0.32 }),
  stars,
  camouflage,
  zebra,
  giraffe,
  floral,
}

/** Whether a point of `motif` takes the second (ink) colour. */
export function motifInk({ motif, x, y }: { motif: MotifId; x: number; y: number }) {
  return RULES[motif](x, y)
}

/** A base pattern the Patterns step offers: the two plain ones, or a motif. */
export type ColourPatternId = 'stripe' | 'check' | MotifId

/** The Patterns step's "Patterns in your colours", in themed rows. Every pattern is in exactly one. */
export const COLOUR_PATTERN_GROUPS: readonly { id: string; label: string; patterns: readonly ColourPatternId[] }[] = [
  { id: 'stripes', label: 'Stripes', patterns: ['stripe', 'thin-stripe', 'wide-stripe', 'pinstripe'] },
  { id: 'checks', label: 'Checks', patterns: ['check', 'gingham', 'windowpane', 'tartan', 'argyle', 'houndstooth'] },
  { id: 'dots', label: 'Dots & stars', patterns: ['pin-dots', 'dots', 'big-dots', 'stars'] },
  { id: 'geometric', label: 'Geometric', patterns: ['chevron', 'zigzag', 'herringbone', 'basketweave', 'honeycomb', 'waves', 'scales'] },
  { id: 'nature', label: 'Nature', patterns: ['leopard', 'zebra', 'giraffe', 'camouflage', 'floral'] },
]

export const COLOUR_PATTERN_LABELS: Record<ColourPatternId, string> = { stripe: 'Stripe', check: 'Check', ...MOTIF_LABELS }

/** Whether a point takes the second colour, for any colour pattern; stripes and check as `paint-atlas.ts` draws them. */
export function colourPatternInk({ pattern, x, y }: { pattern: ColourPatternId; x: number; y: number }) {
  if (pattern === 'stripe') {
    return mod(Math.floor(y), 2) === 0
  }

  if (pattern === 'check') {
    return mod(Math.floor(x) + Math.floor(y), 2) === 0
  }

  return motifInk({ motif: pattern, x, y })
}

/** Patterns that only change down the cloth: their repeat is measured that way. */
const DOWNWARD: ReadonlySet<ColourPatternId> = new Set(['thin-stripe', 'wide-stripe'])

/**
 * What one repeat is as a multiple of the saved `period`: the length a
 * maker would measure from a stripe, dot or flower to the next. Leopard,
 * which never repeats, is spaced a period apart.
 */
export function repeatFactor({ pattern }: { pattern: ColourPatternId }) {
  const repeat = pattern === 'stripe' || pattern === 'check' ? null : MOTIF_REPEATS[pattern]
  return repeat ? (DOWNWARD.has(pattern) ? repeat.y : repeat.x) / 2 : 1
}

/** How much of each pattern its thumbnail shows, in bands: fine ones closer, large ones from further off. */
export const THUMBNAIL_BANDS: Record<ColourPatternId, number> = {
  stripe: 6,
  check: 6,
  dots: 6,
  chevron: 6,
  houndstooth: 5,
  honeycomb: 5,
  scales: 5,
  leopard: 6,
  pinstripe: 3,
  'thin-stripe': 5,
  'wide-stripe': 8,
  windowpane: 6,
  gingham: 4,
  tartan: 6,
  argyle: 5,
  herringbone: 2,
  basketweave: 4,
  zigzag: 4,
  waves: 4,
  'pin-dots': 3,
  'big-dots': 9,
  stars: 6,
  camouflage: 8,
  zebra: 7,
  giraffe: 6,
  floral: 5,
}
