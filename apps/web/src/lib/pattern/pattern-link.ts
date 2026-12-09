import { create } from 'zustand'

/**
 * The pattern editor and the draped cloth, linked (Phase D): what the
 * pointer is over or what's selected in 2D lights up on the 3D cloth, and a
 * tap on the cloth picks its piece in 2D. A view state, never saved. Kept
 * free of the pattern code so the editor and the scene can share it
 * cheaply; the mesh lookups are in `pattern-link-mesh.ts`.
 */

/** A piece, a seam (both its sides), or one edge of a piece by its first point's place on the outline. */
export type PatternLink = { kind: 'piece'; pieceId: string } | { kind: 'seam'; seamId: string } | { kind: 'edge'; pieceId: string; index: number }

/** What the 3D cloth is lighting now, for tests and assistive tech (`data-*` in the editor). */
export type PatternLinkLit = { link: PatternLink; pieces: string[]; triangles: number }

export const usePatternLink = create<{
  hover: PatternLink | null
  selected: PatternLink | null
  /** The last piece tapped on the cloth: `seq` counts taps, so the same piece twice still lands. */
  tapped: { pieceId: string; seq: number } | null
  lit: PatternLinkLit | null
  setHover: (hover: PatternLink | null) => void
  setSelected: (selected: PatternLink | null) => void
  tap: (pieceId: string) => void
  setLit: (lit: PatternLinkLit | null) => void
}>((set) => ({
  hover: null,
  selected: null,
  tapped: null,
  lit: null,
  setHover: (hover) => set((state) => (sameLink(state.hover, hover) ? state : { hover })),
  setSelected: (selected) => set((state) => (sameLink(state.selected, selected) ? state : { selected })),
  tap: (pieceId) => set((state) => ({ tapped: { pieceId, seq: (state.tapped?.seq ?? 0) + 1 }, selected: { kind: 'piece', pieceId } })),
  setLit: (lit) => set({ lit }),
}))

export function sameLink(a: PatternLink | null, b: PatternLink | null) {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  if (a.kind === 'seam') return a.seamId === (b as typeof a).seamId
  if (a.kind === 'edge') return a.pieceId === (b as typeof a).pieceId && a.index === (b as typeof a).index
  return a.pieceId === (b as typeof a).pieceId
}

/** A key for a link, for memo and data attributes. */
export function linkKey(link: PatternLink | null) {
  if (!link) return ''
  return link.kind === 'seam' ? `seam:${link.seamId}` : link.kind === 'edge' ? `edge:${link.pieceId}:${link.index}` : `piece:${link.pieceId}`
}
