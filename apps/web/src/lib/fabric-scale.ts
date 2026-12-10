import { type BufferGeometry, Matrix4, Vector3 } from 'three'

import { FABRIC_REPEAT_MM } from './pattern/pattern-document.ts'

/**
 * Cloth textures at the cloth's real size (expert audit P1-5, 10 Dec). Each
 * weave, knit or grain says how many millimetres one tile of it covers, and
 * each garment piece how many millimetres one unit of its fabric UVs (`uv`)
 * spans, so a tile repeats `uvMm / tileMm` times a unit. Before, every map
 * repeated a fixed number of times per UV unit, and a seated model's UVs
 * carry no unit: denim's wales came out about 2 cm apart on the tee's body
 * and finer on its sleeves, a printed stripe rather than a weave.
 */

/**
 * Millimetres per fabric UV unit for a piece that says nothing: Pattern
 * mode lays its fabric UVs at this scale (`pattern-scene.ts`).
 */
export const DEFAULT_FABRIC_UV_MM = FABRIC_REPEAT_MM

/** Below or above this, a measured scale is a broken UV set, not cloth. */
const MIN_UV_MM = 10
const MAX_UV_MM = 20_000

const cache = new WeakMap<BufferGeometry, Map<string, number | undefined>>()

/**
 * How many millimetres one unit of `geometry`'s fabric UVs spans on the
 * cloth: the square root of its surface area over its UV area, both summed
 * over every triangle, with positions taken through `matrix` into the
 * garment's own frame, in metres. Undefined without UVs, or when the UVs
 * are collapsed (a hardware part) or absurd.
 */
export function measureFabricUvMm({ geometry, matrix = new Matrix4() }: { geometry: BufferGeometry; matrix?: Matrix4 }) {
  const key = matrix.elements.join(',')
  const known = cache.get(geometry)

  if (known?.has(key)) {
    return known.get(key)
  }

  const value = measure({ geometry, matrix })
  const map = known ?? new Map<string, number | undefined>()
  map.set(key, value)
  cache.set(geometry, map)
  return value
}

function measure({ geometry, matrix }: { geometry: BufferGeometry; matrix: Matrix4 }) {
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')

  if (!position || !uv) {
    return undefined
  }

  const index = geometry.getIndex()
  const count = index ? index.count : position.count
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  let surface = 0
  let flat = 0

  for (let at = 0; at + 2 < count; at += 3) {
    const i = index ? index.getX(at) : at
    const j = index ? index.getX(at + 1) : at + 1
    const k = index ? index.getX(at + 2) : at + 2
    a.fromBufferAttribute(position, i).applyMatrix4(matrix)
    b.fromBufferAttribute(position, j).applyMatrix4(matrix)
    c.fromBufferAttribute(position, k).applyMatrix4(matrix)
    surface += b.sub(a).cross(c.sub(a)).length() / 2
    const u0 = uv.getX(i)
    const v0 = uv.getY(i)
    flat += Math.abs((uv.getX(j) - u0) * (uv.getY(k) - v0) - (uv.getX(k) - u0) * (uv.getY(j) - v0)) / 2
  }

  if (flat <= 0 || surface <= 0) {
    return undefined
  }

  const mm = Math.sqrt(surface / flat) * 1000
  return mm >= MIN_UV_MM && mm <= MAX_UV_MM ? mm : undefined
}

/**
 * How often a tile `tileMm` across repeats per fabric UV unit, on a piece
 * whose UVs span `uvMm` a unit. Rounded to three figures, so the pieces of
 * one garment share a handful of texture clones rather than one each.
 */
export function physicalRepeat({ uvMm = DEFAULT_FABRIC_UV_MM, tileMm }: { uvMm?: number; tileMm: number }) {
  const repeat = uvMm / tileMm
  const digits = 10 ** (2 - Math.floor(Math.log10(repeat)))
  return Math.round(repeat * digits) / digits
}
