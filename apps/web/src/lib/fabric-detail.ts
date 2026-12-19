import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three'

import { physicalRepeat } from './fabric-scale.ts'

/**
 * Cloth surface relief, made here rather than sourced, so it carries no
 * third-party rights (docs/asset-rights.md). Each detail is a height field
 * that tiles without a seam (every period divides SIZE), turned into a
 * tangent-space normal map. It only changes how light falls on the cloth:
 * geometry, UVs and the print atlas stay as they are.
 *
 * Two scales in one map (client, 17 Dec: every Surface looked the same). A
 * real weave is about a millimetre across, under a pixel with the whole
 * garment in view, so there it averages to flat cloth, as it should. Each
 * detail also has a `broad` figure, the same structure about a centimetre
 * across (the wales of a heavy twill, the cables of a chunky knit), which
 * is drawn into the map's smaller mip levels and fades out of the largest.
 * The GPU picks the level by distance, so the weave is at its real size up
 * close and the broad figure reads from across the room: no shader, no
 * second texture, no cost per frame. Each level is averaged from the one
 * above, so nothing finer than its texels is left to beat against the
 * pixels while the model turns.
 */

export const DETAIL_IDS = ['knit', 'twill', 'quilting', 'rib', 'satin', 'canvas'] as const

export type DetailId = (typeof DETAIL_IDS)[number]

/**
 * The Surface choice's names. Satin and canvas are named for their weave,
 * not a cloth (expert audit P2-3): the Fabric list has a Satin and a
 * Canvas of its own. The ids stay as stored.
 */
export const DETAIL_LABELS: Record<DetailId, string> = {
  knit: 'Knit',
  twill: 'Twill',
  quilting: 'Quilted',
  rib: 'Rib',
  satin: 'Satin weave',
  canvas: 'Plain weave',
}

/**
 * The studio's Surface choice: the fabric's own relief, none, or a named one.
 * A view setting, not part of the design document (no reader change).
 */
export type SurfaceChoice = 'preset' | 'none' | DetailId

export const SURFACE_CHOICES: readonly SurfaceChoice[] = ['preset', ...DETAIL_IDS, 'none']

/**
 * How strongly a Surface picked by name shows, against a fabric's own
 * relief at 1: it was asked for, so it must be seen on the whole garment.
 */
export const SURFACE_STRENGTH: Record<DetailId, number> = {
  knit: 2.6,
  twill: 2.6,
  quilting: 1.5,
  rib: 2.6,
  satin: 1,
  canvas: 2.6,
}

/** The relief a cloth shows, given its preset and the Surface choice. */
export function resolveDetail({
  detailId,
  detailScale,
  surface = 'preset',
}: {
  detailId?: DetailId
  detailScale?: number
  surface?: SurfaceChoice
}): { id: DetailId; scale: number } | null {
  if (surface === 'none') {
    return null
  }

  if (surface !== 'preset') {
    const strength = SURFACE_STRENGTH[surface]
    return { id: surface, scale: surface === detailId ? Math.max(detailScale ?? 1, strength) : strength }
  }

  return detailId ? { id: detailId, scale: detailScale ?? 1 } : null
}

const TAU = Math.PI * 2

/** Texels across a detail's largest mip level. Every period below divides it. */
const SIZE = 512

/** Wraps a texel coordinate into the tile, so lookups past an edge repeat it. */
const wrap = (value: number) => ((value % SIZE) + SIZE) % SIZE

/** Deterministic 0–1 hash of a lattice point, wrapped to `period`. */
function hash({ x, y, period, seed }: { x: number; y: number; period: number; seed: number }) {
  const wx = ((x % period) + period) % period
  const wy = ((y % period) + period) % period
  let h = (wx * 374761393 + wy * 668265263 + seed * 2246822519) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/**
 * Smooth value noise that tiles: `cells` lattice cells across the tile, or
 * `cellsX` by `cellsY` for a stretched grain.
 */
function noise({
  x,
  y,
  cells = 1,
  cellsX = cells,
  cellsY = cells,
  seed,
}: {
  x: number
  y: number
  cells?: number
  cellsX?: number
  cellsY?: number
  seed: number
}) {
  const fx = (wrap(x) / SIZE) * cellsX
  const fy = (wrap(y) / SIZE) * cellsY
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const sx = (fx - x0) ** 2 * (3 - 2 * (fx - x0))
  const sy = (fy - y0) ** 2 * (3 - 2 * (fy - y0))
  const at = (dx: number, dy: number) =>
    hash({ x: ((x0 + dx) % cellsX) * 7919 + ((y0 + dy) % cellsY), y: 0, period: 2 ** 31, seed })
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * sx
  return top + (bottom - top) * sy
}

/**
 * Whole cycles per tile, mostly upright, as cloth hangs, and shallow: a
 * blotchy surface reads as marble, not cotton. The knit's own drape.
 */
const CRINKLES = [
  { fx: 3, fy: 1, phase: 0.4, depth: 0.5 },
  { fx: -4, fy: 1, phase: 2.1, depth: 0.45 },
  { fx: 5, fy: 2, phase: 4.2, depth: 0.32 },
  { fx: -7, fy: 2, phase: 1.3, depth: 0.22 },
  { fx: 9, fy: -3, phase: 3.3, depth: 0.16 },
  { fx: 2, fy: 5, phase: 5.1, depth: 0.1 },
  { fx: -13, fy: 4, phase: 2.7, depth: 0.08 },
] as const

function crinkle({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  let sum = 0

  for (const { fx, fy, phase, depth } of CRINKLES) {
    sum += Math.sin((TAU * (fx * x + fy * y)) / SIZE + phase) * depth * scale
  }

  return sum
}

type Height = (point: { x: number; y: number }) => number

type Detail = {
  height: Height
  /** Slope multiplier: how strongly the relief tilts the normal. */
  steepness: number
  /** How many texels one stitch, rib, yarn or diamond takes, and how wide it is on real cloth. */
  unitTexels: number
  unitMm: number
  /** The same structure about a centimetre across, for the whole garment in view. None: the relief is that large already. */
  broad?: { height: Height; steepness: number }
}

/** A smooth 0–1 hump across `period` texels: one rib, wale or yarn, with a soft channel either side. */
const hump = ({ at, period }: { at: number; period: number }) => Math.sin((Math.PI * (wrap(at) % period)) / period) ** 0.7

const DETAILS: Record<DetailId, Detail> = {
  /**
   * The tee's cloth: a knit stitch every 8 texels over soft crinkle. From
   * further off, columns of V-shaped loops, as a chunky knit shows.
   */
  knit: {
    height: ({ x, y }) =>
      Math.sin((TAU * x) / 8) * Math.sin((TAU * y) / 8) * 0.45 + crinkle({ x, y }),
    steepness: 0.5,
    // A fine jersey: about 11 wales a centimetre.
    unitTexels: 8,
    unitMm: 0.9,
    // A column of loops 8 stitches wide, each loop slanting down to its middle.
    broad: {
      height: ({ x, y }) => {
        const across = wrap(x) % 64
        const slant = Math.abs(across - 32)
        return (hump({ at: x, period: 64 }) + Math.sin((TAU * (y - slant * 1.4)) / 64) * 0.35) * 5
      },
      steepness: 0.42,
    },
  },
  /** Diagonal ribs of a 2/1 twill, as on denim and gabardine. */
  twill: {
    height: ({ x, y }) => {
      const rib = Math.sin((TAU * (x + y)) / 8)
      return Math.sign(rib) * Math.abs(rib) ** 0.6 * 0.5 + crinkle({ x, y, scale: 0.4 })
    },
    steepness: 0.6,
    // A 3/1 denim wale: about 1.4 mm along the weft, 1 mm square to the wale.
    unitTexels: 8,
    unitMm: 1.4,
    broad: { height: ({ x, y }) => hump({ at: x + y, period: 64 }) * 6, steepness: 0.5 },
  },
  /** Diamond quilting: puffed cells between sunken stitch lines. Centimetres across already. */
  quilting: {
    height: ({ x, y }) => {
      const u = wrap(x + y) % 128
      const v = wrap(x - y) % 128
      const puff = Math.sin((Math.PI * u) / 128) * Math.sin((Math.PI * v) / 128)
      return Math.sqrt(Math.max(puff, 0)) * 6
    },
    steepness: 0.5,
    // A quilted diamond about 5 cm across.
    unitTexels: 128,
    unitMm: 50,
  },
  /** Upright ribs of a 1×1 rib knit. */
  rib: {
    height: ({ x, y }) => {
      const rib = Math.sin((TAU * x) / 8)
      return Math.abs(rib) ** 0.5 * 0.4 + crinkle({ x, y, scale: 0.3 })
    },
    steepness: 0.5,
    // One knit-and-purl pair.
    unitTexels: 8,
    unitMm: 2.5,
    broad: { height: ({ x }) => hump({ at: x, period: 32 }) * 3.4, steepness: 0.5 },
  },
  /** Satin: smooth long floats, so only a faint horizontal ripple, near or far. */
  satin: {
    height: ({ x, y }) =>
      Math.sin((TAU * y) / 8) * 0.1 + (noise({ x, y, cellsX: 16, cellsY: 128, seed: 5 }) - 0.5) * 0.5,
    steepness: 0.4,
    unitTexels: 8,
    unitMm: 1.25,
  },
  /** Canvas duck: coarse over-under yarns with grit. From further off, a basket weave. */
  canvas: {
    height: ({ x, y }) => weave({ x, y, period: 8 }) * 0.6 + (noise({ x, y, cells: 128, seed: 31 }) - 0.5) * 0.6,
    steepness: 0.5,
    // One yarn crossing of a plain weave: canvas duck, or linen.
    unitTexels: 8,
    unitMm: 1,
    broad: { height: ({ x, y }) => weave({ x, y, period: 128 }) * 9, steepness: 0.42 },
  },
}

/** Plain weave: over-under yarns `period` texels wide, 1 on a yarn's crown. */
function weave({ x, y, period }: { x: number; y: number; period: number }) {
  const over = (Math.floor(wrap(x) / period) + Math.floor(wrap(y) / period)) % 2 === 0
  return hump({ at: over ? y : x, period })
}

/** How many millimetres of cloth one tile of `id` covers, with its unit `unitMm` across (the detail's own when unset). */
export function detailTileMm({ id, unitMm }: { id: DetailId; unitMm?: number }) {
  const detail = DETAILS[id]
  return (SIZE / detail.unitTexels) * (unitMm ?? detail.unitMm)
}

/** The broad figure fades in over these texel sizes, mm: absent from a close-up, whole once a weave is under a pixel. */
const BROAD_FROM_MM = 0.08
const BROAD_FULL_MM = 0.45

/** How much of the broad figure a mip level with texels `texelMm` across shows, 0–1. */
export function broadShare({ texelMm }: { texelMm: number }) {
  const t = Math.log(texelMm / BROAD_FROM_MM) / Math.log(BROAD_FULL_MM / BROAD_FROM_MM)
  const clamped = Math.min(1, Math.max(0, t))
  return clamped * clamped * (3 - 2 * clamped)
}

/** A height field's slopes, two a texel, across the tile. */
function slopesOf({ height, steepness }: { height: Height; steepness: number }) {
  const heights = new Float32Array(SIZE * SIZE)

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      heights[y * SIZE + x] = height({ x, y })
    }
  }

  const slopes = new Float32Array(SIZE * SIZE * 2)

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const at = (y * SIZE + x) * 2
      slopes[at] = (heights[y * SIZE + wrap(x + 1)]! - heights[y * SIZE + wrap(x - 1)]!) * steepness
      slopes[at + 1] = (heights[wrap(y + 1) * SIZE + x]! - heights[wrap(y - 1) * SIZE + x]!) * steepness
    }
  }

  return slopes
}

/** The next mip level down: each texel the mean of the four above it. */
function halved({ slopes, size }: { slopes: Float32Array; size: number }) {
  const half = size / 2
  const out = new Float32Array(half * half * 2)

  for (let y = 0; y < half; y += 1) {
    for (let x = 0; x < half; x += 1) {
      for (let axis = 0; axis < 2; axis += 1) {
        const at = (y * 2 * size + x * 2) * 2 + axis
        out[(y * half + x) * 2 + axis] = (slopes[at]! + slopes[at + 2]! + slopes[at + size * 2]! + slopes[at + size * 2 + 2]!) / 4
      }
    }
  }

  return out
}

type Level = { size: number; texels: Uint8Array<ArrayBuffer> }

const levels = new Map<DetailId, Level[]>()

/** Every mip level of `id`'s normal map, largest first, down to one texel. Same result every time. */
export function detailNormalLevels({ id }: { id: DetailId }): readonly Level[] {
  const known = levels.get(id)

  if (known) {
    return known
  }

  const { height, steepness, broad } = DETAILS[id]
  const out: Level[] = []
  let fine = slopesOf({ height, steepness })
  let wide = broad ? slopesOf(broad) : null

  for (let size = SIZE; size >= 1; size /= 2) {
    const texels = new Uint8Array(size * size * 4)
    const share = broadShare({ texelMm: detailTileMm({ id }) / size })

    for (let at = 0; at < size * size; at += 1) {
      const dx = fine[at * 2]! + (wide ? wide[at * 2]! * share : 0)
      const dy = fine[at * 2 + 1]! + (wide ? wide[at * 2 + 1]! * share : 0)
      const scale = 1 / Math.hypot(dx, dy, 1)

      texels[at * 4] = Math.round((-dx * scale * 0.5 + 0.5) * 255)
      texels[at * 4 + 1] = Math.round((-dy * scale * 0.5 + 0.5) * 255)
      texels[at * 4 + 2] = Math.round((scale * 0.5 + 0.5) * 255)
      texels[at * 4 + 3] = 255
    }

    out.push({ size, texels })

    if (size > 1) {
      fine = halved({ slopes: fine, size })
      wide = wide ? halved({ slopes: wide, size }) : null
    }
  }

  levels.set(id, out)
  return out
}

/**
 * RGBA normal-map texels for one tile of `id`, row by row: the second mip
 * level, which holds both scales. It stands for the texture wherever only
 * one picture fits (the GLB export), at the size it always had there.
 */
export function detailNormalTexels({ id }: { id: DetailId }) {
  return detailNormalLevels({ id })[1]!
}

export function isDetailId(value: unknown): value is DetailId {
  return typeof value === 'string' && (DETAIL_IDS as readonly string[]).includes(value)
}

const cache = new Map<DetailId, DataTexture>()
const repeats = new Map<string, DataTexture>()

function baseTexture({ id }: { id: DetailId }) {
  const cached = cache.get(id)

  if (cached) {
    return cached
  }

  const { size, texels } = detailNormalTexels({ id })
  const texture = new DataTexture(texels, size, size, RGBAFormat, UnsignedByteType)
  // three.js uploads these and not the picture above, which the export reads.
  texture.mipmaps = detailNormalLevels({ id }).map((level) => ({ data: level.texels, width: level.size, height: level.size })) as never
  texture.name = `detail:${id}`
  texture.colorSpace = NoColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  // Trilinear and anisotropic: at its real size a weave is finer than a
  // pixel from across the room, and must average out there rather than beat
  // against the pixels as moiré (expert audit P1-5), leaving the broad figure.
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = false
  texture.anisotropy = 8
  texture.needsUpdate = true
  cache.set(id, texture)
  return texture
}

/**
 * The normal map of `id`, tiled `repeat` times a fabric UV unit
 * (`physicalRepeat` in fabric-scale.ts). One texture per detail and repeat
 * for the whole page, all sharing one image, so the GPU holds one copy.
 */
export function detailNormalMap({ id, repeat = 1 }: { id: DetailId; repeat?: number }) {
  const key = `${id}:${repeat}`
  const cached = repeats.get(key)

  if (cached) {
    return cached
  }

  const base = baseTexture({ id })
  const texture = repeat === 1 ? base : (base.clone() as DataTexture)
  texture.repeat.set(repeat, repeat)
  repeats.set(key, texture)
  return texture
}

/**
 * The normal map of `id` at its real size, on a piece whose fabric UVs span
 * `uvMm` millimetres a unit (`measureFabricUvMm`), with a unit `unitMm`
 * across when the fabric sets its own.
 */
export function detailNormalMapAt({ id, uvMm, unitMm }: { id: DetailId; uvMm?: number; unitMm?: number }) {
  return detailNormalMap({ id, repeat: physicalRepeat({ uvMm, tileMm: detailTileMm({ id, unitMm }) }) })
}
