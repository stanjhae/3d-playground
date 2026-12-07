import { create } from 'zustand'

import type { CanonicalPattern } from './pattern-document.ts'
import type { EdgePick } from './seam-build.ts'

/**
 * Pattern build's shared state (behind `VITE_FLP_PATTERN_BUILD`): which
 * build tool is open, the edges picked for a seam, and the piece being
 * placed. The editor's sheet routes edge and piece clicks here; the Build
 * panel (lazy) and the 3D stage's placement preview read it.
 */
export type BuildTool = 'draw' | 'sew' | 'place'
export type PickSlot = 'first' | 'second'

type BuildState = {
  tool: BuildTool | null
  first: EdgePick[]
  second: EdgePick[]
  /** Which side the next picked edge joins. */
  slot: PickSlot
  /** The piece the placing tools act on. */
  placing: string | null
  /** A placement not yet committed (nudges settle first), for the 3D preview. */
  pending: CanonicalPattern | null
  setTool: (tool: BuildTool | null) => void
  setSlot: (slot: PickSlot) => void
  /** Adds an edge to the active side, or takes it off whichever side has it. */
  pick: (edge: EdgePick) => void
  clearPicks: () => void
  setPlacing: (pieceId: string | null) => void
  setPending: (pattern: CanonicalPattern | null) => void
}

const same = (p: EdgePick, q: EdgePick) => p.pieceId === q.pieceId && p.index === q.index

export const usePatternBuild = create<BuildState>((set) => ({
  tool: null,
  first: [],
  second: [],
  slot: 'first',
  placing: null,
  pending: null,
  setTool: (tool) => set({ tool, first: [], second: [], slot: 'first', pending: null }),
  setSlot: (slot) => set({ slot }),
  pick: (edge) =>
    set((state) => {
      if (state.first.some((entry) => same(entry, edge))) {
        return { first: state.first.filter((entry) => !same(entry, edge)) }
      }

      if (state.second.some((entry) => same(entry, edge))) {
        return { second: state.second.filter((entry) => !same(entry, edge)) }
      }

      // The first pick fills the first side; the next ones go to its partner.
      return state.slot === 'first' ? { first: [...state.first, edge], slot: 'second' } : { second: [...state.second, edge] }
    }),
  clearPicks: () => set({ first: [], second: [], slot: 'first' }),
  setPlacing: (placing) => set({ placing, pending: null }),
  setPending: (pending) => set({ pending }),
}))

/** Which side an edge is picked for, if any. */
export function pickedSide({ first, second }: { first: readonly EdgePick[]; second: readonly EdgePick[] }, edge: EdgePick): 'first' | 'second' | null {
  return first.some((entry) => same(entry, edge)) ? 'first' : second.some((entry) => same(entry, edge)) ? 'second' : null
}
