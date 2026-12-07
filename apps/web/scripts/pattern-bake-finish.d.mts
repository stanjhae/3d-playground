// Typings for the helpers the unit tests use (src/lib/pattern-bake-finish.test.ts).
import type { Capsule } from '../src/lib/cloth/colliders.ts'

type Numbers = ArrayLike<number>
// Stitches as flat pairs: a0, b0, a1, b1, …
type Pairs = ArrayLike<number>
type Partners = Map<number, { piece: number; map: [number, number, number, number, number, number] }>

export function closeSeams(input: { positions: Numbers; stitches: Pairs }): { positions: Float64Array; widestGap: number }
export function clothNormals(input: { positions: Numbers; indices: Numbers }): Float32Array
export function mirrorPartners(input: { start: Numbers; flat: Numbers; pieceOf: Numbers; indices: Numbers; tolerance?: number; sample?: number }): Partners
export function symmetrize(input: { positions: Numbers; flat: Numbers; indices: Numbers; pieceOf: Numbers; partners: Partners }): {
  positions: Float64Array
  moved: number
}
export function trimBelow(input: { positions: Numbers; flat: Numbers; indices: Numbers; pieceOf: Numbers; height: number }): {
  positions: Float64Array
  flat: Float64Array
  pieceOf: Uint16Array
  indices: Uint32Array
  remap: Int32Array
}
export const WRAP_ANCHORS: Record<'front' | 'back' | 'hip-front' | 'hip-back', 1 | -1>
export function wrapAroundBody(input: { positions: Numbers; pieceOf: Numbers; facing: Map<number, number>; rowMm?: number }): Float64Array
export function bakeColliders(input: { colliders: readonly Capsule[] }): Capsule[]
