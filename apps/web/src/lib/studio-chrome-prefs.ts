import { create } from 'zustand'

/**
 * Studio chrome kept per device (collaborator feedback, 5 Dec): whether the
 * lg "Layers & history" dock is folded (point 6), and whether Graphics has
 * been opened yet, which takes its "new" dot away (point 7).
 */

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

function deviceStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function read({ key, storage }: { key: string; storage: Storage | null }) {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function write({ key, value, storage }: { key: string; value: string; storage: Storage | null }) {
  try {
    storage?.setItem(key, value)
  } catch {
    // A blocked store still switches for this visit.
  }
}

export const LAYERS_DOCK_KEY = 'flv.studio.layersDock'
export const GRAPHICS_SEEN_KEY = 'flv.studio.graphicsSeen'

/**
 * The dock as kept: never touched (open), folded by itself on the first
 * Graphics visit, or opened or folded by hand. A hand toggle wins: once the
 * dock was toggled, Graphics never folds it again.
 */
export type LayersDock = 'untouched' | 'auto' | 'open' | 'closed'

export function parseLayersDock({ value }: { value: string | null }): LayersDock {
  return value === 'auto' || value === 'open' || value === 'closed' ? value : 'untouched'
}

export function layersDockCollapsed({ dock }: { dock: LayersDock }) {
  return dock === 'auto' || dock === 'closed'
}

export function layersDockAfter({ dock, event }: { dock: LayersDock; event: 'toggle' | 'graphics' }): LayersDock {
  if (event === 'toggle') {
    return layersDockCollapsed({ dock }) ? 'open' : 'closed'
  }

  // Graphics folds it once, the first time, so the tiles get the room.
  return dock === 'untouched' ? 'auto' : dock
}

export function readLayersDock({ storage = deviceStorage() }: { storage?: Storage | null } = {}) {
  return parseLayersDock({ value: read({ key: LAYERS_DOCK_KEY, storage }) })
}

export function readGraphicsSeen({ storage = deviceStorage() }: { storage?: Storage | null } = {}) {
  return read({ key: GRAPHICS_SEEN_KEY, storage }) === 'yes'
}

type StudioChromePrefs = {
  layersDock: LayersDock
  toggleLayersDock: () => void
  graphicsSeen: boolean
  /** Graphics opened: its dot goes and, at lg, the dock folds the first time. */
  noteGraphicsOpened: ({ lgUp }: { lgUp: boolean }) => void
}

export const useStudioChromePrefs = create<StudioChromePrefs>((set, get) => ({
  layersDock: readLayersDock(),
  toggleLayersDock: () => {
    const next = layersDockAfter({ dock: get().layersDock, event: 'toggle' })
    write({ key: LAYERS_DOCK_KEY, value: next, storage: deviceStorage() })
    set({ layersDock: next })
  },
  graphicsSeen: readGraphicsSeen(),
  noteGraphicsOpened: ({ lgUp }) => {
    const { graphicsSeen, layersDock } = get()

    if (!graphicsSeen) {
      write({ key: GRAPHICS_SEEN_KEY, value: 'yes', storage: deviceStorage() })
      set({ graphicsSeen: true })
    }

    const next = lgUp ? layersDockAfter({ dock: layersDock, event: 'graphics' }) : layersDock

    if (next !== layersDock) {
      write({ key: LAYERS_DOCK_KEY, value: next, storage: deviceStorage() })
      set({ layersDock: next })
    }
  },
}))

/**
 * The Materials panel's tabs (collaborator, 5 Dec, point 15): Colour (the
 * cloth colour, pattern fill and colourways), Fabric and Surface. The last
 * one open is kept per device.
 */
export const MATERIALS_TABS = ['colour', 'fabric', 'surface'] as const
export type MaterialsTab = (typeof MATERIALS_TABS)[number]
export const MATERIALS_TAB_KEY = 'flv.studio.materialsTab'

export function parseMaterialsTab({ value }: { value: string | null }): MaterialsTab {
  return MATERIALS_TABS.find((tab) => tab === value) ?? 'colour'
}

export function readMaterialsTab({ storage = deviceStorage() }: { storage?: Storage | null } = {}) {
  return parseMaterialsTab({ value: read({ key: MATERIALS_TAB_KEY, storage }) })
}

export function writeMaterialsTab({ tab, storage = deviceStorage() }: { tab: MaterialsTab; storage?: Storage | null }) {
  write({ key: MATERIALS_TAB_KEY, value: tab, storage })
}

/** The tab a key moves to, as in any tab list: arrows wrap, Home and End jump. */
export function materialsTabForKey({ tab, key }: { tab: MaterialsTab; key: string }): MaterialsTab | null {
  const at = MATERIALS_TABS.indexOf(tab)
  const last = MATERIALS_TABS.length - 1

  if (key === 'ArrowRight') {
    return MATERIALS_TABS[at === last ? 0 : at + 1]!
  }

  if (key === 'ArrowLeft') {
    return MATERIALS_TABS[at === 0 ? last : at - 1]!
  }

  if (key === 'Home') {
    return MATERIALS_TABS[0]
  }

  if (key === 'End') {
    return MATERIALS_TABS[last]!
  }

  return null
}

/**
 * Option groups (client mockups, 11 Dec: "group options under one button"):
 * each tool shows a few titled groups, one open by default. A group opened
 * or closed by hand stays that way on this device, so a designer who keeps
 * Rotate open finds it open on the next item too.
 */
export const OPTION_GROUPS_KEY = 'flv.studio.optionGroups'

export type OptionGroupsSaved = Record<string, boolean>

export function parseOptionGroups({ value }: { value: string | null }): OptionGroupsSaved {
  if (!value) {
    return {}
  }

  try {
    const parsed: unknown = JSON.parse(value)

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }

    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
    )
  } catch {
    return {}
  }
}

/**
 * Whether a group shows its options: as last left by hand, else its default.
 * `*` stands for every group not set one by one (the browser tests open them
 * all, as they hold the Layers dock open).
 */
export function optionGroupOpen({ saved, id, defaultOpen }: { saved: OptionGroupsSaved; id: string; defaultOpen: boolean }) {
  return saved[id] ?? saved['*'] ?? defaultOpen
}

type OptionGroupsPrefs = {
  saved: OptionGroupsSaved
  setOpen: ({ id, open }: { id: string; open: boolean }) => void
}

export const useOptionGroups = create<OptionGroupsPrefs>((set, get) => ({
  saved: parseOptionGroups({ value: read({ key: OPTION_GROUPS_KEY, storage: deviceStorage() }) }),
  setOpen: ({ id, open }) => {
    const saved = { ...get().saved, [id]: open }
    write({ key: OPTION_GROUPS_KEY, value: JSON.stringify(saved), storage: deviceStorage() })
    set({ saved })
  },
}))
