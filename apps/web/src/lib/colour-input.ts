import { create } from 'zustand'

/**
 * Pro colour entry (A5): hex typed by hand, the eyedropper, and the colours
 * used most recently. Recents are a per-browser convenience, never part of a
 * design.
 */

export const RECENT_LIMIT = 10
const STORAGE_KEY = 'flp.recentColours'
const TINTS_KEY = 'flp.paletteTints'

/**
 * Whether the palette shows its tint and shade columns before anyone has
 * chosen: `false` is the compact view (base, standard and recent rows, the
 * columns one tap away), `true` the full Office grid.
 */
export const TINTS_OPEN_BY_DEFAULT = false

/** `#rgb`, `rgb`, `#rrggbb` or `rrggbb` → `#rrggbb` in lower case; anything else → null. */
export function normalizeHex({ text }: { text: string }): string | null {
  const raw = text.trim().replace(/^#/, '').toLowerCase()

  if (/^[0-9a-f]{6}$/.test(raw)) {
    return `#${raw}`
  }

  if (/^[0-9a-f]{3}$/.test(raw)) {
    return `#${[...raw].map((digit) => digit + digit).join('')}`
  }

  return null
}

/** The new colour first, no repeats, at most `RECENT_LIMIT`. */
export function withRecent({ recents, color }: { recents: string[]; color: string }) {
  const hex = normalizeHex({ text: color })

  if (!hex) {
    return recents
  }

  return [hex, ...recents.filter((entry) => entry !== hex)].slice(0, RECENT_LIMIT)
}

function readStored(): string[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed)
      ? parsed.flatMap((entry) => (typeof entry === 'string' && normalizeHex({ text: entry }) ? [normalizeHex({ text: entry })!] : [])).slice(0, RECENT_LIMIT)
      : []
  } catch {
    return []
  }
}

export const useRecentColours = create<{
  recents: string[]
  /** `instead` drops an earlier colour: one visit to the custom picker leaves one recent, not a trail. */
  use: ({ color, instead }: { color: string; instead?: string | null }) => void
}>((set) => ({
  recents: readStored(),
  use: ({ color, instead }) => {
    set((state) => {
      const recents = withRecent({ recents: state.recents.filter((entry) => entry !== instead), color })

      try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(recents))
      } catch {
        // Private windows and blocked storage just forget them.
      }

      return { recents }
    })
  },
}))

function readTintsOpen() {
  try {
    const stored = globalThis.localStorage?.getItem(TINTS_KEY)
    return stored === 'open' || (stored !== 'closed' && TINTS_OPEN_BY_DEFAULT)
  } catch {
    return TINTS_OPEN_BY_DEFAULT
  }
}

/** Whether the palette's tints and shades show: one choice for every colour control, kept on this device. */
export const usePaletteTints = create<{ open: boolean; setOpen: ({ open }: { open: boolean }) => void }>((set) => ({
  open: readTintsOpen(),
  setOpen: ({ open }) => {
    set({ open })

    try {
      globalThis.localStorage?.setItem(TINTS_KEY, open ? 'open' : 'closed')
    } catch {
      // Private windows and blocked storage just forget it.
    }
  },
}))

type EyeDropperResult = { sRGBHex: string }
type EyeDropperConstructor = new () => { open: () => Promise<EyeDropperResult> }

/** The browser's screen colour picker, where there is one (Chromium on desktop). */
export function eyeDropper(): EyeDropperConstructor | null {
  return typeof window !== 'undefined' && 'EyeDropper' in window
    ? ((window as unknown as { EyeDropper: EyeDropperConstructor }).EyeDropper)
    : null
}

/** Picks a colour from anywhere on screen; null when cancelled or unavailable. */
export async function pickScreenColour(): Promise<string | null> {
  const Dropper = eyeDropper()

  if (!Dropper) {
    return null
  }

  try {
    const { sRGBHex } = await new Dropper().open()
    return normalizeHex({ text: sRGBHex })
  } catch {
    // Escape, or the page lost focus.
    return null
  }
}
