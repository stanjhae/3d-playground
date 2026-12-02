import { useEffect } from 'react'
import { create } from 'zustand'

import { useEditorStore } from './editor-store'
import { getMoodBoard } from './flp-api/mood-board-client'

/**
 * The little of the mood board the studio needs before the board itself
 * loads (it is a lazy chunk): whether its panel is open, and the board's
 * colours, which every colour picker offers as "From your mood board".
 * The colours are read once per design, the first time a picker shows.
 */

type MoodBoardShared = {
  open: boolean
  setOpen: ({ open }: { open: boolean }) => void
  /** The design whose colours are held; a picker for another design shows none. */
  designId: string | null
  colours: string[]
  setColours: ({ designId, colours }: { designId: string; colours: string[] }) => void
}

export const useMoodBoard = create<MoodBoardShared>()((set) => ({
  open: false,
  setOpen: ({ open }) => set({ open }),
  designId: null,
  colours: [],
  setColours: ({ designId, colours }) => set({ designId, colours }),
}))

/** Colours a picker offers, at most this many. */
export const MOOD_BOARD_PICKER_LIMIT = 12

/** A board's swatch colours, each once (the board's own copy is `moodBoardColours`). */
export function swatchColours({ content }: { content: unknown }) {
  const items = (content as { items?: unknown } | null)?.items
  const colours = Array.isArray(items)
    ? items.flatMap((item: { kind?: unknown; color?: unknown }) =>
        item?.kind === 'swatch' && typeof item.color === 'string' && /^#[0-9a-f]{6}$/.test(item.color) ? [item.color] : [],
      )
    : []
  return [...new Set(colours)]
}

const requested = new Set<string>()

/** Reads the board's colours for `designId` once (the open board keeps them current after that). */
export async function loadMoodBoardColours({ designId }: { designId: string }) {
  if (requested.has(designId)) {
    return
  }

  requested.add(designId)
  const result = await getMoodBoard({ designId })

  if (!result.ok) {
    // Try again the next time a picker shows.
    requested.delete(designId)
    return
  }

  // The board may have opened (and changed) meanwhile: it wins.
  if (useMoodBoard.getState().designId !== designId) {
    useMoodBoard.getState().setColours({ designId, colours: swatchColours({ content: result.data.content }) })
  }
}

/** The open design's mood board colours, for a colour picker. */
export function useMoodBoardColours() {
  const designId = useEditorStore((state) => state.cloud?.designId ?? null)
  const heldFor = useMoodBoard((state) => state.designId)
  const colours = useMoodBoard((state) => state.colours)

  useEffect(() => {
    if (designId && heldFor !== designId) {
      void loadMoodBoardColours({ designId })
    }
  }, [designId, heldFor])

  return designId && heldFor === designId ? colours.slice(0, MOOD_BOARD_PICKER_LIMIT) : []
}
