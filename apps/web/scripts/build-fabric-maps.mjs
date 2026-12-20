// Draws every render fabric's surface maps into public/fabrics/. Run
// `pnpm fabric-maps` after changing a map here.
//
// For each map id (a cloth's texture, shared by its colourways):
// - `<id>.png`: the colour map. Near-white: the preset's colour tints it, so
//   one map serves every colourway, and a print laid over it keeps its own
//   colours.
// - `<id>-rough.png`: a greyscale roughness map. three.js multiplies the
//   preset's `roughness` by it, so threads, floats and pores catch the light
//   differently while the preset still sets the overall finish.
// - `<id>-normal.png` (only for a map with `normal`): a tangent-space normal
//   map of the yarn or grain, from the same height field as the colour, so
//   relief and colour line up. Cloths whose relief is one of the in-browser
//   details (`src/lib/fabric-detail.ts`: knit, twill, satin, canvas) leave it
//   out; the detail is their relief.
//
// A colour map carries what shows between a yarn and a whole garment: slubs,
// marl, flecks, the fade of denim. Its tile covers up to a hand's width of
// cloth (`FABRIC_MAP_TILE_MM`), so those read with the garment in view; the
// yarns themselves are the relief's job.
//
// Every map is computed from a formula in this file, so it is original to
// this project and carries no third-party rights (docs/asset-rights.md). Each
// tile repeats without a seam (every period divides SIZE) and stays at or
// under MAX_BYTES (checked here and in src/lib/fabrics.test.ts).
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const SIZE = 128
const MAX_BYTES = 64 * 1024
const TAU = Math.PI * 2

const wrap = (value) => ((value % SIZE) + SIZE) % SIZE

/** Deterministic 0–1 hash of a lattice point, wrapped to `period`. */
function hash({ x, y, period, seed }) {
  const wx = ((x % period) + period) % period
  const wy = ((y % period) + period) % period
  let h = (wx * 374761393 + wy * 668265263 + seed * 2246822519) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Smooth value noise that tiles: `cells` lattice cells across the map (`cellsX` by `cellsY` for a stretched grain). */
function noise({ x, y, cells = 1, cellsX = cells, cellsY = cells, seed }) {
  const fx = (wrap(x) / SIZE) * cellsX
  const fy = (wrap(y) / SIZE) * cellsY
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const tx = fx - x0
  const ty = fy - y0
  const sx = tx * tx * (3 - 2 * tx)
  const sy = ty * ty * (3 - 2 * ty)
  const at = (dx, dy) => hash({ x: ((x0 + dx) % cellsX) * 7919 + ((y0 + dy) % cellsY), y: 0, period: 2 ** 31, seed })
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * sx
  return top + (bottom - top) * sy
}

/** Two octaves of value noise, 0–1. */
function fbm({ x, y, cells, seed }) {
  return noise({ x, y, cells, seed }) * 0.65 + noise({ x, y, cells: cells * 2, seed: seed + 1 }) * 0.35
}

/**
 * Tiling cellular noise: the distance from (x, y) to the nearest of one
 * jittered point per cell, 0 at a point and about 1 at a cell's edge. Leather
 * grain and crêpe pebbles.
 */
function cellular({ x, y, cells, seed }) {
  const step = SIZE / cells
  const cx = Math.floor(wrap(x) / step)
  const cy = Math.floor(wrap(y) / step)
  let nearest = Infinity
  let second = Infinity

  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const gx = cx + dx
      const gy = cy + dy
      const px = (gx + 0.15 + hash({ x: gx, y: gy, period: cells, seed }) * 0.7) * step
      const py = (gy + 0.15 + hash({ x: gx, y: gy, period: cells, seed: seed + 7 }) * 0.7) * step
      const distance = Math.hypot(wrap(x) - px, wrap(y) - py) / step

      if (distance < nearest) {
        second = nearest
        nearest = distance
      } else if (distance < second) {
        second = distance
      }
    }
  }

  return { nearest, edge: second - nearest }
}

/** Per-thread variation: one value per row (or column) of `period` texels. */
function thread({ index, period, seed }) {
  return hash({ x: Math.floor(wrap(index) / period), y: 0, period: SIZE / period, seed })
}

const clamp = (value) => Math.min(1, Math.max(0, value))

/** Plain weave: over-under yarns, each `period` texels wide. 0 in a gap, 1 on a yarn's crown. */
function plainWeave({ x, y, period }) {
  const over = (Math.floor(wrap(x) / period) + Math.floor(wrap(y) / period)) % 2 === 0
  const across = over ? wrap(y) % period : wrap(x) % period
  return { over, yarn: Math.sin((Math.PI * (across + 0.5)) / period) }
}

// Each map: `shade` is the colour value (0–1, near white), `rough` the
// roughness multiplier (0–1), and `height` the relief for the normal map
// (any units; `normal` scales its slope). All of them tile.

/** Cotton poplin: a fine, even plain weave with a little yarn variation. */
const cottonWeave = {
  shade: ({ x, y }) => {
    const { yarn } = plainWeave({ x, y, period: 2 })
    return 0.86 + yarn * 0.06 + (thread({ index: y, period: 2, seed: 41 }) - 0.5) * 0.05
  },
  rough: ({ x, y }) => 0.92 + plainWeave({ x, y, period: 2 }).yarn * 0.08,
}

/** Silk charmeuse: long smooth floats, faint slub streaks along the weft. */
const silkShine = {
  shade: ({ x, y }) => 0.93 + (noise({ x, y, cellsX: 4, cellsY: 64, seed: 51 }) - 0.5) * 0.03,
  rough: ({ x, y }) => 0.88 + noise({ x, y, cellsX: 2, cellsY: 32, seed: 53 }) * 0.12,
}

/** Brushed wool: a fuzzy, heathered nap of short fibres. */
const woolNap = {
  shade: ({ x, y }) => {
    const heather = noise({ x, y, cells: 32, seed: 61 })
    const fleck = hash({ x, y, period: SIZE, seed: 63 }) > 0.985 ? 0.08 : 0
    return 0.8 + (heather - 0.5) * 0.24 + (fbm({ x, y, cells: 8, seed: 65 }) - 0.5) * 0.12 + fleck
  },
  rough: ({ x, y }) => 0.9 + noise({ x, y, cells: 64, seed: 67 }) * 0.1,
}

/**
 * Denim: a 3/1 twill, so diagonal wales of indigo warp with the white weft
 * peeking through, and the slubby, uneven warp of ring-spun yarn.
 */
const denimTwill = {
  shade: ({ x, y }) => {
    const weftShows = wrap(x + y) % 4 === 0 ? 1 : 0
    // Ring-spun warp: streaks a yarn or two wide running down the cloth.
    const slub = noise({ x, y, cellsX: 64, cellsY: 8, seed: 71 })
    const fade = fbm({ x, y, cells: 4, seed: 73 })
    return 0.79 + weftShows * 0.08 + (slub - 0.5) * 0.34 + (fade - 0.5) * 0.12
  },
  rough: ({ x, y }) => 0.92 + (wrap(x + y) % 4 === 0 ? 0.08 : 0) + (noise({ x, y, cells: 32, seed: 75 }) - 0.5) * 0.06,
}

/** Full-grain leather: pebbled cells divided by fine creases, with pores. */
const leatherGrain = {
  shade: ({ x, y }) => {
    const { edge } = cellular({ x, y, cells: 32, seed: 81 })
    const crease = Math.exp(-edge * 10)
    const mottle = fbm({ x, y, cells: 4, seed: 83 })
    return 0.9 - crease * 0.06 + (mottle - 0.5) * 0.1
  },
  rough: ({ x, y }) => {
    const { edge } = cellular({ x, y, cells: 32, seed: 81 })
    const pore = hash({ x, y, period: SIZE, seed: 85 }) > 0.97 ? 0.1 : 0
    // The crowns are buffed smooth; creases and pores stay dry.
    return 0.8 + Math.exp(-edge * 8) * 0.2 + pore
  },
  height: ({ x, y }) => {
    const { edge } = cellular({ x, y, cells: 32, seed: 81 })
    return Math.min(edge, 0.35) * 1.2 + (fbm({ x, y, cells: 16, seed: 87 }) - 0.5) * 0.12
  },
  normal: 1,
}

/** Linen: plain weave with slubs, uneven thick-and-thin yarns. */
const linenSlub = {
  shade: ({ x, y }) => {
    const period = 4
    const over = (Math.floor(x / period) + Math.floor(y / period)) % 2 === 0
    const warp = Math.sin((TAU * x) / period) * 0.5 + 0.5
    const weft = Math.sin((TAU * y) / period) * 0.5 + 0.5
    const yarn = over ? weft : warp
    // Thick and thin yarns both ways: long streaks crossing.
    const slub = noise({ x, y, cellsX: 8, cellsY: 64, seed: 11 }) * 0.6 + noise({ x, y, cellsX: 64, cellsY: 8, seed: 13 }) * 0.4
    return 0.8 + yarn * 0.06 + (slub - 0.5) * 0.34
  },
  rough: ({ x, y }) => 0.9 + plainWeave({ x, y, period: 4 }).yarn * 0.06 + (thread({ index: y, period: 4, seed: 3 }) - 0.5) * 0.08,
}

/** Satin: long weft floats, smooth and bright, with faint horizontal streaks. */
const satinSheen = {
  shade: ({ x, y }) => {
    const float = Math.sin((TAU * (y + Math.floor(x / 16) * 0.5)) / 2) * 0.5 + 0.5
    const streak = noise({ x, y: y * 8, cellsX: 16, cellsY: 128, seed: 5 })
    return 0.9 + float * 0.03 + (streak - 0.5) * 0.08
  },
  // The floats are glassy; only where one ends does the weave show.
  rough: ({ x, y }) => 0.8 + (wrap(x) % 16 === 0 ? 0.2 : 0) + (noise({ x, y, cellsX: 4, cellsY: 64, seed: 7 }) - 0.5) * 0.1,
}

/** Jersey: columns of V-shaped knit loops. */
const jerseyKnit = {
  shade: ({ x, y }) => {
    const column = 4
    const row = 4
    const cx = (x % column) - column / 2 + 0.5
    const loop = Math.abs(cx) / (column / 2)
    const v = ((y + Math.abs(cx) * 1.2) % row) / row
    const stitch = Math.sin(v * Math.PI)
    // Marl: mixed light and dark fibres, drawn out a little along the rows.
    const heather = noise({ x, y, cellsX: 32, cellsY: 64, seed: 9 })
    return 0.79 + stitch * 0.06 * (1 - loop * 0.4) + (heather - 0.5) * 0.2
  },
  rough: ({ x }) => 0.9 + Math.abs((x % 4) - 1.5) / 1.5 * 0.1,
}

/** Gauze: fine crossed threads with open gaps between them. */
function gauze({ x, y, period }) {
  const warp = Math.abs(Math.cos((Math.PI * x) / (period / 2)))
  const weft = Math.abs(Math.cos((Math.PI * y) / (period / 2)))
  return Math.max(warp, weft) ** 3
}

/** Chiffon: crêpe-twisted gauze, soft and a little pebbled. */
const chiffonGauze = {
  shade: ({ x, y }) => 0.82 + gauze({ x, y, period: 4 }) * 0.14 + (noise({ x, y, cells: 8, seed: 21 }) - 0.5) * 0.06,
  rough: ({ x, y }) => 0.85 + gauze({ x, y, period: 4 }) * 0.15,
  height: ({ x, y }) => gauze({ x, y, period: 4 }) * 0.5 + (noise({ x, y, cells: 32, seed: 23 }) - 0.5) * 0.6,
  normal: 0.8,
}

/** Canvas duck: a coarse plain weave of heavy, uneven yarns. */
const canvasDuck = {
  shade: ({ x, y }) => {
    const period = 4
    const over = (Math.floor(x / period) + Math.floor(y / period)) % 2 === 0
    const warp = Math.sin((Math.PI * (x % period + 0.5)) / period)
    const weft = Math.sin((Math.PI * (y % period + 0.5)) / period)
    const yarn = over ? weft : warp
    const grit = hash({ x, y, period: SIZE, seed: 31 })
    const slub = thread({ index: over ? y : x, period: 2, seed: 17 })
    return 0.68 + yarn * 0.22 + (grit - 0.5) * 0.1 + (slub - 0.5) * 0.08
  },
  rough: ({ x, y }) => 0.94 + (hash({ x, y, period: SIZE, seed: 33 }) - 0.5) * 0.12,
}

/**
 * Velvet: a dense cut pile. Brushed one way and crushed another, so broad
 * patches catch the light differently; the pile itself scatters (sheen).
 */
const velvetPile = {
  shade: ({ x, y }) => {
    const crush = fbm({ x, y, cells: 4, seed: 91 })
    const pile = hash({ x, y, period: SIZE, seed: 93 })
    return 0.82 + (crush - 0.5) * 0.22 + (pile - 0.5) * 0.04
  },
  rough: ({ x, y }) => 0.85 + fbm({ x, y, cells: 4, seed: 91 }) * 0.15,
  height: ({ x, y }) => fbm({ x, y, cells: 4, seed: 91 }) * 1.2 + (hash({ x, y, period: SIZE, seed: 95 }) - 0.5) * 0.08,
  normal: 1.4,
}

/** Corduroy: raised pile wales running down the cloth, with sunken channels between. */
const WALE = 8
const corduroyWale = {
  shade: ({ x, y }) => {
    const wale = Math.sin((Math.PI * (wrap(x) % WALE + 0.5)) / WALE)
    const pile = noise({ x, y, cellsX: 128, cellsY: 32, seed: 101 })
    return 0.66 + wale ** 0.5 * 0.26 + (pile - 0.5) * 0.06
  },
  rough: ({ x }) => 0.8 + (1 - Math.sin((Math.PI * (wrap(x) % WALE + 0.5)) / WALE)) * 0.2,
  height: ({ x, y }) => {
    const wale = Math.sin((Math.PI * (wrap(x) % WALE + 0.5)) / WALE)
    return wale ** 0.5 * 2.6 + (noise({ x, y, cellsX: 128, cellsY: 32, seed: 101 }) - 0.5) * 0.3
  },
  normal: 1.1,
}

/**
 * Tweed: a herringbone of coarse, hairy yarns, flecked with lighter and
 * darker fibres (the "Donegal" nep).
 */
function herringbone({ x, y }) {
  const band = Math.floor(wrap(x) / 16) % 2 === 0 ? 1 : -1
  return Math.sin((TAU * (wrap(x) * band + wrap(y))) / 8)
}

const tweedHerringbone = {
  shade: ({ x, y }) => {
    const fleck = hash({ x: Math.floor(x / 2), y: Math.floor(y / 2), period: SIZE / 2, seed: 111 })
    const nep = fleck > 0.96 ? 0.2 : fleck < 0.04 ? -0.22 : 0
    const heather = noise({ x, y, cells: 32, seed: 113 })
    return 0.72 + herringbone({ x, y }) * 0.09 + (heather - 0.5) * 0.14 + nep
  },
  rough: ({ x, y }) => 0.92 + noise({ x, y, cells: 64, seed: 115 }) * 0.08,
  height: ({ x, y }) => herringbone({ x, y }) * 0.6 + (noise({ x, y, cells: 32, seed: 117 }) - 0.5) * 0.5,
  normal: 0.9,
}

/** Organza: a crisp, open gauze of fine, hard-twisted filament. */
const organzaNet = {
  shade: ({ x, y }) => 0.86 + gauze({ x, y, period: 2 }) * 0.1 + (noise({ x, y, cells: 4, seed: 121 }) - 0.5) * 0.04,
  rough: ({ x, y }) => 0.7 + (1 - gauze({ x, y, period: 2 })) * 0.3,
  height: ({ x, y }) => gauze({ x, y, period: 2 }) * 0.6 + (noise({ x, y, cells: 8, seed: 123 }) - 0.5) * 0.4,
  normal: 0.6,
}

/** Crêpe: a dry, pebbled face from hard-twisted yarns. */
const crepePebble = {
  shade: ({ x, y }) => 0.84 + (cellular({ x, y, cells: 32, seed: 131 }).nearest - 0.5) * 0.08 + (noise({ x, y, cells: 16, seed: 133 }) - 0.5) * 0.06,
  rough: ({ x, y }) => 0.9 + cellular({ x, y, cells: 32, seed: 131 }).nearest * 0.1,
  height: ({ x, y }) => (1 - cellular({ x, y, cells: 32, seed: 131 }).nearest) * 0.8 + (noise({ x, y, cells: 64, seed: 135 }) - 0.5) * 0.3,
  normal: 1.2,
}

/** Vinyl: a smooth coated face with a faint orange-peel and a fine embossed grain. */
const vinylGloss = {
  shade: ({ x, y }) => 0.92 + (fbm({ x, y, cells: 8, seed: 141 }) - 0.5) * 0.03,
  rough: ({ x, y }) => 0.85 + fbm({ x, y, cells: 16, seed: 143 }) * 0.15,
  height: ({ x, y }) => fbm({ x, y, cells: 16, seed: 141 }) * 0.4 + Math.min(cellular({ x, y, cells: 32, seed: 145 }).edge, 0.3) * 0.5,
  normal: 0.7,
}

/** Each map: its formulas and a slight warm or cool cast for the white. */
export const FABRIC_MAPS = [
  { id: 'cotton-weave', ...cottonWeave, tint: [1, 0.99, 0.97] },
  { id: 'silk-shine', ...silkShine, tint: [1, 0.99, 0.97] },
  { id: 'wool-nap', ...woolNap, tint: [1, 0.985, 0.96] },
  { id: 'denim-twill', ...denimTwill, tint: [1, 1, 1] },
  { id: 'leather-grain', ...leatherGrain, tint: [1, 0.98, 0.96] },
  { id: 'linen-slub', ...linenSlub, tint: [1, 0.985, 0.955] },
  { id: 'satin-sheen', ...satinSheen, tint: [1, 1, 1] },
  { id: 'jersey-knit', ...jerseyKnit, tint: [1, 1, 1] },
  { id: 'chiffon-gauze', ...chiffonGauze, tint: [1, 1, 1] },
  { id: 'canvas-duck', ...canvasDuck, tint: [1, 0.98, 0.94] },
  { id: 'velvet-pile', ...velvetPile, tint: [1, 1, 1] },
  { id: 'corduroy-wale', ...corduroyWale, tint: [1, 0.99, 0.97] },
  { id: 'tweed-herringbone', ...tweedHerringbone, tint: [1, 0.98, 0.95] },
  { id: 'organza-net', ...organzaNet, tint: [1, 1, 1] },
  { id: 'crepe-pebble', ...crepePebble, tint: [1, 1, 1] },
  { id: 'vinyl-gloss', ...vinylGloss, tint: [1, 1, 1] },
]

let crcTable

function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)

    for (let n = 0; n < 256; n += 1) {
      let c = n

      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      }

      crcTable[n] = c >>> 0
    }
  }

  let crc = 0xffffffff

  for (const byte of bytes) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }

  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * An 8-bit greyscale (1 channel) or RGB (3) PNG. Each row takes whichever
 * filter leaves the smallest residuals, the usual heuristic.
 */
function encodePng({ pixels, channels }) {
  const stride = SIZE * channels
  const raw = Buffer.alloc((stride + 1) * SIZE)

  for (let y = 0; y < SIZE; y += 1) {
    let best = null
    let bestScore = Infinity

    for (let filter = 0; filter <= 4; filter += 1) {
      const row = Buffer.alloc(stride)
      let score = 0

      for (let i = 0; i < stride; i += 1) {
        const value = pixels[y * stride + i]
        const left = i >= channels ? pixels[y * stride + i - channels] : 0
        const up = y > 0 ? pixels[(y - 1) * stride + i] : 0
        const upLeft = y > 0 && i >= channels ? pixels[(y - 1) * stride + i - channels] : 0
        const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter]
        row[i] = (value - predicted) & 0xff
        score += row[i] < 128 ? row[i] : 256 - row[i]
      }

      if (score < bestScore) {
        bestScore = score
        best = { filter, row }
      }
    }

    raw[y * (stride + 1)] = best.filter
    best.row.copy(raw, y * (stride + 1) + 1)
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(SIZE, 0)
  header.writeUInt32BE(SIZE, 4)
  header[8] = 8
  header[9] = channels === 1 ? 0 : 2

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const byte = (value) => Math.round(clamp(value) * 255)

/** The colour map: the shade, tinted. */
export function renderColor({ shade, tint }) {
  const pixels = new Uint8Array(SIZE * SIZE * 3)

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const value = clamp(shade({ x, y }))

      for (let c = 0; c < 3; c += 1) {
        pixels[(y * SIZE + x) * 3 + c] = byte(value * tint[c])
      }
    }
  }

  return encodePng({ pixels, channels: 3 })
}

/** The roughness map, greyscale. */
export function renderRough({ rough }) {
  const pixels = new Uint8Array(SIZE * SIZE)

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      pixels[y * SIZE + x] = byte(rough({ x, y }))
    }
  }

  return encodePng({ pixels, channels: 1 })
}

/** The normal map: the height field's slope, tangent space, +Y up (OpenGL). */
export function renderNormal({ height, normal }) {
  const pixels = new Uint8Array(SIZE * SIZE * 3)
  const heights = new Float64Array(SIZE * SIZE)

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      heights[y * SIZE + x] = height({ x, y })
    }
  }

  const at = (x, y) => heights[wrap(y) * SIZE + wrap(x)]

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const dx = ((at(x + 1, y) - at(x - 1, y)) / 2) * normal
      // Image rows run down, texture v runs up: flip the y slope.
      const dy = (-(at(x, y + 1) - at(x, y - 1)) / 2) * normal
      const scale = 1 / Math.hypot(dx, dy, 1)
      const out = (y * SIZE + x) * 3
      pixels[out] = byte(-dx * scale * 0.5 + 0.5)
      pixels[out + 1] = byte(-dy * scale * 0.5 + 0.5)
      pixels[out + 2] = byte(scale * 0.5 + 0.5)
    }
  }

  return encodePng({ pixels, channels: 3 })
}

const outDir = new URL('../public/fabrics/', import.meta.url)

function write({ name, png }) {
  if (png.length > MAX_BYTES) {
    throw new Error(`${name} is ${png.length} bytes, over the ${MAX_BYTES}-byte cap`)
  }

  writeFileSync(new URL(name, outDir), png)
  console.log(`public/fabrics/${name}  ${png.length} bytes`)
  return png.length
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let total = 0

  for (const map of FABRIC_MAPS) {
    total += write({ name: `${map.id}.png`, png: renderColor(map) })
    total += write({ name: `${map.id}-rough.png`, png: renderRough(map) })

    if (map.height) {
      total += write({ name: `${map.id}-normal.png`, png: renderNormal(map) })
    }
  }

  console.log(`total ${(total / 1024).toFixed(1)} KiB`)
}
