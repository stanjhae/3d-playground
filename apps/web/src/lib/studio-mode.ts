import { create } from 'zustand'

import { STUDIO_LAYOUT } from './studio-flags'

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

/**
 * Whether the flat sides show beside the garment: as last chosen on this
 * device, or, never chosen, only where there is room for both. With the
 * 11 Dec layout a tablet takes the wide layout from 768 px, where flat
 * sides, rail and panel would squeeze the garment, so below xl (1280 px)
 * they start hidden; "Show flat sides" over the stage brings them.
 */
export function readFlatSides({ storage = deviceStorage(), roomy = true }: { storage?: Storage | null; roomy?: boolean } = {}) {
  try {
    const stored = storage?.getItem(FLAT_SIDES_KEY)
    return stored === 'on' || stored === 'off' ? stored === 'on' : roomy
  } catch {
    return roomy
  }
}

/** Room for flat sides by default (`readFlatSides`): always without the 11 Dec layout, else from xl. */
export function flatSidesRoomy({ layout = STUDIO_LAYOUT }: { layout?: boolean } = {}) {
  return !layout || (typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(min-width: 1280px)').matches)
}

function writeFlatSides({ on, storage = deviceStorage() }: { on: boolean; storage?: Storage | null }) {
  try {
    storage?.setItem(FLAT_SIDES_KEY, on ? 'on' : 'off')
  } catch {
    // A blocked store still switches for this visit.
  }
}

/**
 * How the flat sides show at lg (studio workspace, 2 Dec): one side large,
 * with the others as thumbnails to switch to, or every side at once in a
 * grid. One side is the default: in the grid the front was about 240 px
 * wide at 1440, too small to work on.
 */
export type SideView = 'one' | 'all'
export const SIDE_VIEW_KEY = 'flp-side-view'

export function readSideView({ storage = deviceStorage() }: { storage?: Storage | null } = {}): SideView {
  try {
    return storage?.getItem(SIDE_VIEW_KEY) === 'all' ? 'all' : 'one'
  } catch {
    return 'one'
  }
}

/**
 * The flat sides' share of the stage's width at lg, beside the 3D garment.
 * Dragged by the splitter between them; kept per device.
 */
export const SIDES_SPLIT_KEY = 'flp-sides-split'
export const SIDES_SPLIT_MIN = 0.3
export const SIDES_SPLIT_MAX = 0.75
export const SIDES_SPLIT_DEFAULT = 0.6

export function clampSidesSplit({ split }: { split: number }) {
  if (!Number.isFinite(split)) {
    return SIDES_SPLIT_DEFAULT
  }

  return Math.min(SIDES_SPLIT_MAX, Math.max(SIDES_SPLIT_MIN, split))
}

export function readSidesSplit({ storage = deviceStorage() }: { storage?: Storage | null } = {}) {
  try {
    const stored = storage?.getItem(SIDES_SPLIT_KEY)
    return stored ? clampSidesSplit({ split: Number(stored) }) : SIDES_SPLIT_DEFAULT
  } catch {
    return SIDES_SPLIT_DEFAULT
  }
}

function writeSetting({ key, value, storage = deviceStorage() }: { key: string; value: string; storage?: Storage | null }) {
  try {
    storage?.setItem(key, value)
  } catch {
    // A blocked store still switches for this visit.
  }
}

type StudioModeState = {
  sideView: SideView
  setSideView: ({ sideView }: { sideView: SideView }) => void
  sidesSplit: number
  setSidesSplit: ({ split }: { split: number }) => void
  /**
   * Below lg, the tool sheet's height in pixels once it has been dragged;
   * null keeps its resting height. Per visit: a phone turned or a new
   * design starts from the resting height.
   */
  sheetHeight: number | null
  setSheetHeight: ({ height }: { height: number | null }) => void
  flatSides: boolean
  setFlatSides: ({ flatSides }: { flatSides: boolean }) => void
  /** Whether the open rail entry's panel shows; folded away, the garment takes its room. Per visit. */
  panelOpen: boolean
  setPanelOpen: ({ panelOpen }: { panelOpen: boolean }) => void
}

export const useStudioMode = create<StudioModeState>((set) => ({
  sideView: readSideView(),
  setSideView: ({ sideView }) => {
    writeSetting({ key: SIDE_VIEW_KEY, value: sideView })
    set({ sideView })
  },
  sidesSplit: readSidesSplit(),
  setSidesSplit: ({ split }) => {
    const next = clampSidesSplit({ split })
    writeSetting({ key: SIDES_SPLIT_KEY, value: String(next) })
    set({ sidesSplit: next })
  },
  sheetHeight: null,
  setSheetHeight: ({ height }) => {
    set({ sheetHeight: height })
  },
  flatSides: readFlatSides({ roomy: flatSidesRoomy() }),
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
 * Where a design made in My Studio opens: on Garment, with no tool picked
 * (client photo 3, 11 Dec). It used to open on Draw, and showed whichever
 * tool the last design was left on (Text, for the client): the first thing
 * seen is now the garment chosen, and the rail's next step.
 */
export const FIRST_CREATE_STEP = 'select' as const
