import { create } from 'zustand'

/**
 * Pockets and buttons on a design in Pattern mode, shared between the panel
 * that adds them (`PatternTrimsPanel`, always open on Sewing pattern &
 * pockets) and the pieces sheet (`PatternEditor`, open only while editing
 * pieces). A view state, never saved.
 */
export const usePatternTrimTools = create<{
  /** The pieces sheet: closed, in the panel, or filling the screen (which then holds the pocket tools itself). */
  sheet: 'closed' | 'docked' | 'expanded'
  /** The piece picked on the sheet, which new pockets and buttons go on. */
  pieceId: string | null
  /** A button waits for a click on the sheet. */
  placing: boolean
}>(() => ({ sheet: 'closed', pieceId: null, placing: false }))
