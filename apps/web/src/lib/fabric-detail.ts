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
    return { id: surface, scale: surface === detailId ? (detailScale ?? 1) : 1 }
  }

  return detailId ? { id: detailId, scale: detailScale ?? 1 } : null
}

const SIZE = 256
const TAU = Math.PI * 2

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
  /** Texels from one stitch, wale, yarn or quilted cell to the next, across the tile. */
  unitTexels: number
  /** That unit on real cloth, mm (`fabric-scale.ts`); a fabric may set its own (`FabricPreset.detailMm`). */
  unitMm: number
}

const DETAILS: Record<DetailId, Detail> = {
  /**
   * The tee's cloth: a knit stitch every 16 texels over soft crinkle. Finer
   * stitches averaged away to flat once the texture was minified (tester,
   * 22 Nov: Surface changed nothing). At its real size (10 Dec) a stitch is
   * under a pixel from across the room, so it reads as a fine grain there
   * and as stitches close up, as real jersey does.
   */
  knit: {
    height: ({ x, y }) =>
      Math.sin((TAU * x) / 16) * Math.sin((TAU * y) / 16) * 0.9 + crinkle({ x, y }),
    steepness: 0.5,
    // A fine jersey: about 11 wales a centimetre.
    unitTexels: 16,
    unitMm: 0.9,
  },
  /** Diagonal ribs of a 2/1 twill, as on denim and gabardine. */
  twill: {
    height: ({ x, y }) => {
      const rib = Math.sin((TAU * (x + y)) / 32)
      return Math.sign(rib) * Math.abs(rib) ** 0.6 * 1.9 + crinkle({ x, y, scale: 0.4 })
    },
    steepness: 0.6,
    // A 3/1 denim wale: about 1.4 mm along the weft, 1 mm square to the wale.
    unitTexels: 32,
    unitMm: 1.4,
  },
  /** Diamond quilting: puffed cells between sunken stitch lines. */
  quilting: {
    height: ({ x, y }) => {
      const u = wrap(x + y) % 64
      const v = wrap(x - y) % 64
      const puff = Math.sin((Math.PI * u) / 64) * Math.sin((Math.PI * v) / 64)
      return Math.sqrt(Math.max(puff, 0)) * 3
    },
    steepness: 0.5,
    // A quilted diamond about 5 cm across.
    unitTexels: 64,
    unitMm: 50,
  },
  /** Upright ribs of a 1×1 rib knit. */
  rib: {
    height: ({ x, y }) => {
      const rib = Math.sin((TAU * x) / 32)
      return Math.abs(rib) ** 0.5 * 1.6 + crinkle({ x, y, scale: 0.3 })
    },
    steepness: 0.5,
    // One knit-and-purl pair.
    unitTexels: 32,
    unitMm: 2.5,
  },
  /** Satin: smooth long floats, so only a faint horizontal ripple. */
  satin: {
    height: ({ x, y }) =>
      Math.sin((TAU * y) / 32) * 0.35 + (noise({ x, y, cellsX: 8, cellsY: 64, seed: 5 }) - 0.5) * 0.5,
    steepness: 0.4,
    unitTexels: 32,
    unitMm: 1.25,
  },
  /** Canvas duck: coarse over-under yarns with grit. */
  canvas: {
    height: ({ x, y }) => {
      const period = 32
      const cx = wrap(x)
      const cy = wrap(y)
      const over = (Math.floor(cx / period) + Math.floor(cy / period)) % 2 === 0
      const yarn = over ? Math.sin((Math.PI * (cy % period)) / period) : Math.sin((Math.PI * (cx % period)) / period)
      return yarn * 2.4 + (noise({ x, y, cells: 64, seed: 31 }) - 0.5) * 0.6
    },
    steepness: 0.5,
    // One yarn crossing of a plain weave: canvas duck, or linen.
    unitTexels: 32,
    unitMm: 1,
  },
}

/** How many millimetres of cloth one tile of `id` covers, with its unit `unitMm` across (the detail's own when unset). */
export function detailTileMm({ id, unitMm }: { id: DetailId; unitMm?: number }) {
  const detail = DETAILS[id]
  return (SIZE / detail.unitTexels) * (unitMm ?? detail.unitMm)
}

/** RGBA normal-map texels for one tile of `id`, row by row. Same result every time. */
export function detailNormalTexels({ id }: { id: DetailId }) {
  const { height, steepness } = DETAILS[id]
  const texels = new Uint8Array(SIZE * SIZE * 4)

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const dx = (height({ x: x + 1, y }) - height({ x: x - 1, y })) * steepness
      const dy = (height({ x, y: y + 1 }) - height({ x, y: y - 1 })) * steepness
      const scale = 1 / Math.hypot(dx, dy, 1)
      const at = (y * SIZE + x) * 4

      texels[at] = Math.round((-dx * scale * 0.5 + 0.5) * 255)
      texels[at + 1] = Math.round((-dy * scale * 0.5 + 0.5) * 255)
      texels[at + 2] = Math.round((scale * 0.5 + 0.5) * 255)
      texels[at + 3] = 255
    }
  }

  return { size: SIZE, texels }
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
  texture.name = `detail:${id}`
  texture.colorSpace = NoColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  // Trilinear and anisotropic: at its real size a weave is finer than a
  // pixel from across the room, and must average to flat cloth there rather
  // than beat against the pixels as moiré (expert audit P1-5).
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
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
