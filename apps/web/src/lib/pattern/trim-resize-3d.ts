import { create } from 'zustand'

import type { CanonicalPattern, PatternButton, PatternPocket } from './pattern-document.ts'
import { type Bary, locate } from './trim-cloth.ts'
import { editTrim, resizePocket, setButtonSize } from './trims.ts'

/**
 * Corner handles on a drawn (pattern) garment's 3D drape for the pocket or
 * button picked in the Pattern editor (rough edges, 15 Dec: the handles
 * showed on ready-made garments only). Its trims are cloth sewn into the
 * drape, in millimetres on their piece, so the handles sit on the drape
 * where the piece's point drapes (`pieceSurface`) and a drag lands as one
 * pattern edit, one re-drape and one undo step, when the finger lifts.
 *
 * As on the Pattern editor's sheet: a pocket's corner resizes it freely,
 * the corner across staying put; a button grows or shrinks about its
 * centre (it is round).
 */

/** The Pattern editor's picked pocket or button, shared with the 3D drape; null when none. */
export const usePatternTrimPick = create<{ id: string | null }>(() => ({ id: null }))

type Point = { x: number; y: number }

/** A piece's frame, millimetres: its flat extent, for its points as shares (0 to 1) of it. */
export type PieceFrame = { minX: number; minY: number; width: number; height: number }

/** The flat extent of a piece of a draped mesh (its own frame, millimetres). */
export function pieceFrame({ flat, pieceOf, piece }: { flat: ArrayLike<number>; pieceOf: ArrayLike<number>; piece: number }): PieceFrame | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (let i = 0; i < pieceOf.length; i += 1) {
    if (pieceOf[i] !== piece) continue
    minX = Math.min(minX, flat[i * 2]!)
    maxX = Math.max(maxX, flat[i * 2]!)
    minY = Math.min(minY, flat[i * 2 + 1]!)
    maxY = Math.max(maxY, flat[i * 2 + 1]!)
  }

  return Number.isFinite(minX) && maxX > minX && maxY > minY ? { minX, minY, width: maxX - minX, height: maxY - minY } : null
}

export const toShare = (frame: PieceFrame, x: number, y: number): Point => ({ x: (x - frame.minX) / frame.width, y: (y - frame.minY) / frame.height })
export const fromShare = (frame: PieceFrame, x: number, y: number): [number, number] => [frame.minX + x * frame.width, frame.minY + y * frame.height]

/**
 * A flat point on a piece found on the drape: its triangle and weights,
 * only where the piece's cloth is (`locate` clamps a point just outside
 * onto the nearest triangle; here a point further out than `slackMm` from
 * it is off the cloth).
 */
export function locateOnPiece({ mesh, piece, x, y, slackMm = 1 }: { mesh: { flat: ArrayLike<number>; pieceOf: ArrayLike<number>; indices: ArrayLike<number> }; piece: number; x: number; y: number; slackMm?: number }): Bary | null {
  const hit = locate({ flat: mesh.flat, pieceOf: mesh.pieceOf, triangles: mesh.indices }, piece, [x, y])

  if (!hit) {
    return null
  }

  // Where the clamped weights put it, against where it was asked.
  let fx = 0
  let fy = 0

  for (let k = 0; k < 3; k += 1) {
    fx += hit.weights[k] * mesh.flat[hit.tri[k] * 2]!
    fy += hit.weights[k] * mesh.flat[hit.tri[k] * 2 + 1]!
  }

  return Math.hypot(fx - x, fy - y) <= slackMm ? hit : null
}

/** A picked pocket's or button's corners on its piece (millimetres, y up): top-left, top-right, bottom-right, bottom-left. */
export function patternTrimCorners(trim: PatternPocket | PatternButton): [[number, number], [number, number], [number, number], [number, number]] {
  const [hx, hy] = 'w' in trim ? [trim.w / 2, trim.h / 2] : [trim.size / 2, trim.size / 2]
  return [
    [trim.x - hx, trim.y + hy],
    [trim.x + hx, trim.y + hy],
    [trim.x + hx, trim.y - hy],
    [trim.x - hx, trim.y - hy],
  ]
}

export function patternTrimById({ pattern, id }: { pattern: CanonicalPattern; id: string | null }): PatternPocket | PatternButton | null {
  if (!id) return null
  return pattern.trims?.pockets?.find((entry) => entry.id === id) ?? pattern.trims?.buttons?.find((entry) => entry.id === id) ?? null
}

/**
 * A picked pocket or button resized from a 3D corner. A pocket: width and
 * height apart (`ratioX`, `ratioY`), kept in range by `resizePocket`, the
 * corner across from `corner` (a `patternTrimCorners` index) staying where
 * it was, as the sheet's own corner drag keeps its other corner. A button:
 * `ratio` times its size, about its centre.
 */
export function resizePatternTrimFromCorner({
  pattern,
  id,
  corner,
  ratio,
  ratioX = ratio,
  ratioY = ratio,
}: {
  pattern: CanonicalPattern
  id: string
  corner: number
  ratio: number
  ratioX?: number
  ratioY?: number
}): CanonicalPattern {
  const trim = patternTrimById({ pattern, id })
  const k = (value: number) => (Number.isFinite(value) ? Math.max(0, value) : 1)

  if (!trim) {
    return pattern
  }

  if (!('w' in trim)) {
    return setButtonSize({ pattern, id, size: trim.size * k(ratio) })
  }

  const sized = resizePocket({ pattern, id, w: trim.w * k(ratioX), h: trim.h * k(ratioY) })
  const after = patternTrimById({ pattern: sized, id }) as PatternPocket
  // The corner across stays put: the middle moves by half the growth, toward the corner held.
  const sx = corner === 1 || corner === 2 ? 1 : -1
  const sy = corner === 0 || corner === 1 ? 1 : -1
  const x = Math.round(trim.x - (sx * trim.w) / 2 + (sx * after.w) / 2)
  const y = Math.round(trim.y - (sy * trim.h) / 2 + (sy * after.h) / 2)
  return editTrim({
    pattern: sized,
    id,
    change: (entry) => {
      entry.x = x
      entry.y = y
    },
  })
}
