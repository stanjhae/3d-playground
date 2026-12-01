import { create } from 'zustand'

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

function deviceStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Whether a wide screen shows the flat side panels beside the 3D garment. */
export const FLAT_SIDES_KEY = 'flp-flat-sides'

export function readFlatSides({ storage = deviceStorage() }: { storage?: Storage | null } = {}) {
  try {
    return storage?.getItem(FLAT_SIDES_KEY) !== 'off'
  } catch {
    return true
  }
}

function writeFlatSides({ on, storage = deviceStorage() }: { on: boolean; storage?: Storage | null }) {
  try {
    storage?.setItem(FLAT_SIDES_KEY, on ? 'on' : 'off')
  } catch {
    // A blocked store still switches for this visit.
  }
}

type StudioModeState = {
  flatSides: boolean
  setFlatSides: ({ flatSides }: { flatSides: boolean }) => void
  /** Whether the open rail entry's panel shows; folded away, the garment takes its room. Per visit. */
  panelOpen: boolean
  setPanelOpen: ({ panelOpen }: { panelOpen: boolean }) => void
}

export const useStudioMode = create<StudioModeState>((set) => ({
  flatSides: readFlatSides(),
  setFlatSides: ({ flatSides }) => {
    writeFlatSides({ on: flatSides })
    set({ flatSides })
  },
  panelOpen: true,
  setPanelOpen: ({ panelOpen }) => {
    set({ panelOpen })
  },
}))

/**
 * Where a design made in My Studio opens: on Draw, ready to design. Its
 * garment was picked there (UX review 26 Nov, item 1), and Colour is one
 * press away on the rail.
 */
export const FIRST_CREATE_STEP = 'design' as const
