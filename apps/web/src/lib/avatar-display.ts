import { create } from 'zustand'

import type { AvatarBuild } from './avatars'

/**
 * How the figure is shown under the garment. "Figure" draws the styled
 * mannequin; "Ghost" is the invisible mannequin of shop photography: the
 * garment keeps the shape the body gives it, and nothing else is drawn.
 * A viewing choice, kept on this device, not saved with the design.
 */
export type AvatarDisplay = 'figure' | 'ghost'

const STORAGE_KEY = 'flv.studio.avatarDisplay'

function readStored(): AvatarDisplay {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === 'ghost' ? 'ghost' : 'figure'
  } catch {
    return 'figure'
  }
}

export const useAvatarDisplay = create<{
  display: AvatarDisplay
  setDisplay: (display: AvatarDisplay) => void
}>((set) => ({
  display: readStored(),
  setDisplay: (display) => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, display)
    } catch {
      // Private mode: the choice lasts this visit.
    }

    set({ display })
  },
}))

/** Which styled figure a build wears: the neutral house preset wears the male one. */
export function styledBuild(build?: AvatarBuild | null): 'male' | 'female' {
  return build === 'female' ? 'female' : 'male'
}

/**
 * Whether the procedural figure is drawn: while the styled one loads, if it
 * fails, and never in ghost mode. It is always built (the fit map and the
 * still framing measure it), only its meshes are hidden.
 */
export function proceduralFigureShown({ styledReady, ghost }: { styledReady: boolean; ghost: boolean }) {
  return !ghost && !styledReady
}
