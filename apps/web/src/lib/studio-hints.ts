import type { CreateStepId } from './create-steps'

/** Brief help for a first design (E13 #214). Each goes once dismissed. */
export const STUDIO_HINTS = [
  {
    id: 'panels',
    steps: ['design'],
    title: 'Pick a side',
    text: 'Press a panel to work on it. Sleeves are named as worn: the right sleeve is on the wearer’s right.',
    // A gown, a slip or a dress has no sleeves to name (2 Dec audit).
    sleevelessText: 'Press a panel to work on it. The back reads as you see it from behind.',
  },
  {
    id: 'drawing',
    steps: ['design'],
    // About the Draw tool, so only while it is open (beta audit: it showed over Text).
    tools: ['draw'],
    title: 'Draw',
    text: 'Draw on a panel or on the garment itself. Every change shows on it straight away.',
    // A phone: one finger draws, two fingers turn (client clip 2, 11 Dec).
    touchText: 'One finger draws on a panel or on the garment. Two fingers turn the garment.',
  },
  {
    id: 'precise',
    steps: ['design'],
    title: 'Add words and graphics',
    text: 'Choose Text, Graphics or Upload, or start from a layout. Drag a piece to move it, and use its handles to size and rotate it.',
    // One rule on touch: tap to add, drag to move (client clip 4, 11 Dec).
    touchText: 'Choose Text, Graphics or Upload, or start from a layout. Tap to add a piece, then drag it to move it.',
  },
  {
    id: 'saving',
    steps: ['design'],
    title: 'It saves itself',
    text: 'Changes save to your account as you work. History lets you go back to an earlier version.',
  },
  {
    // The step from beginner to quick (2 Dec): every action by name, and several items at once.
    id: 'commands',
    steps: ['design'],
    title: 'Find any action',
    text: 'Search (or ⌘K, Ctrl+K) finds any action by name. Shift-click, or drag a box over bare cloth, to pick several items and move, line up or group them.',
    // No keys on touch (client clip 7, 11 Dec).
    touchText: 'Search finds any action by name, from adding a word to lining items up.',
  },
  {
    id: 'publishing',
    steps: ['share'],
    title: 'Private until you publish',
    text: 'Publishing shares one saved version by link. Later edits stay private until you publish again.',
  },
] as const satisfies ReadonlyArray<{
  id: string
  steps: readonly CreateStepId[]
  tools?: readonly string[]
  title: string
  text: string
  sleevelessText?: string
  /** A phone or tablet (`useTouchFirst`): no keys, tap to add, one finger draws. */
  touchText?: string
}>

export type StudioHintId = (typeof STUDIO_HINTS)[number]['id']

export type StudioHint = { id: StudioHintId; steps: readonly CreateStepId[]; title: string; text: string }

const STORAGE_KEY = 'flp-hints-dismissed'
const ALL_HIDDEN = 'all'

/** Reads what this browser dismissed; storage may be unavailable. */
export function readDismissedHints({ storage }: { storage: Pick<Storage, 'getItem'> | null }) {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}

export function writeDismissedHints({ storage, dismissed }: { storage: Pick<Storage, 'setItem'> | null; dismissed: string[] }) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(dismissed))
  } catch {
    // Hints just come back next time.
  }
}

/**
 * Brings every hint back ("Show hints again" in the command palette):
 * "Hide all hints" used to be for good, so a beginner who pressed it early
 * had no way to see them again (audit, 11 Dec). An open studio hears
 * `HINTS_RESET_EVENT` and shows the next hint at once.
 */
export const HINTS_RESET_EVENT = 'flv:hints-reset'

export function resetDismissedHints({ storage }: { storage: Pick<Storage, 'setItem'> | null }) {
  writeDismissedHints({ storage, dismissed: [] })

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(HINTS_RESET_EVENT))
  }
}

export function allHintsHidden() {
  return [ALL_HIDDEN]
}

/**
 * Hints whose lesson the design already shows (UX review, 26 Nov): a hint
 * about doing something goes once it's done, rather than staying up over
 * work that proves it was learnt. A stroke means a side was picked and
 * drawn on; a word, graphic or image means pieces were added. A published
 * design has been published: "Private until you publish" stayed up over
 * its live link and read as untrue (beta audit, 10 Dec).
 */
export function hintsDoneBy({
  layers,
  published = false,
}: {
  layers: ReadonlyArray<{ kind: string; strokes?: readonly unknown[] }>
  /** Whether the open design has a live publication (by link or in Vote). */
  published?: boolean
}) {
  const done: StudioHintId[] = []
  const drew = layers.some((layer) => layer.kind === 'paint' && (layer.strokes?.length ?? 0) > 0)
  const placed = layers.some((layer) => layer.kind === 'text' || layer.kind === 'graphic')

  if (drew || placed) {
    done.push('panels')
  }

  if (drew) {
    done.push('drawing')
  }

  if (placed) {
    done.push('precise')
  }

  if (published) {
    done.push('publishing')
  }

  return done
}

/**
 * The next hint for this step, one at a time, in words that fit the garment:
 * on a garment without sleeve panels (`sleevePanels`) none speaks of them.
 * A hint about one tool waits while another tool is open: the next one that
 * fits shows instead, and it comes back when its tool is opened, since it
 * wasn't dismissed. With no `tool` given, tools aren't considered.
 */
export function nextHint({
  step,
  dismissed,
  sleeves = true,
  tool,
  touch = false,
}: {
  step: CreateStepId
  dismissed: readonly string[]
  sleeves?: boolean
  tool?: string | null
  /** Words for a finger rather than a mouse and keys. */
  touch?: boolean
}): StudioHint | null {
  if (dismissed.includes(ALL_HIDDEN)) {
    return null
  }

  const hint = STUDIO_HINTS.find((each) => {
    const tools = 'tools' in each ? (each.tools as readonly string[]) : null
    return (
      (each.steps as readonly CreateStepId[]).includes(step) &&
      !dismissed.includes(each.id) &&
      (!tools || tool === undefined || (tool !== null && tools.includes(tool)))
    )
  })

  if (!hint) {
    return null
  }

  const text =
    touch && 'touchText' in hint ? hint.touchText : !sleeves && 'sleevelessText' in hint ? hint.sleevelessText : hint.text
  return { id: hint.id, steps: hint.steps, title: hint.title, text }
}

/** The control a hint is about carries `data-hint-anchor="<hint id>"` (P3). */
export const HINT_ANCHOR_ATTRIBUTE = 'data-hint-anchor'
/**
 * Places a floating hint must never cover: the work (the 3D stage and the
 * panels), the step buttons, the tools rail, any group of choices, and any
 * control at all (the third outside test pass found "Pick a side" over the
 * Pro tools switch, taking its clicks). With no room it docks in the rail.
 */
export const HINT_KEEP_CLEAR_SELECTOR =
  'canvas, [data-hint-keep-clear], [role="radiogroup"], button, [role="switch"], a[href], input, select, textarea'

export type HintBox = { left: number; top: number; width: number; height: number }
export type HintSide = 'below' | 'above' | 'right' | 'left'
export type HintPlacement = { side: HintSide; left: number; top: number; arrow: number }

const SIDES: readonly HintSide[] = ['below', 'above', 'right', 'left']

export function hintBoxesOverlap(a: HintBox, b: HintBox) {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
}

function clamp({ value, min, max }: { value: number; min: number; max: number }) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/** Where the card goes on one side of the anchor, kept inside the screen. */
export function hintPosition({
  side,
  anchor,
  card,
  viewport,
  gap = 10,
  gutter = 16,
}: {
  side: HintSide
  anchor: HintBox
  card: { width: number; height: number }
  viewport: { width: number; height: number }
  gap?: number
  gutter?: number
}): HintPlacement {
  const vertical = side === 'below' || side === 'above'
  const left = vertical
    ? clamp({ value: anchor.left, min: gutter, max: viewport.width - gutter - card.width })
    : side === 'right'
      ? anchor.left + anchor.width + gap
      : anchor.left - gap - card.width
  const top = vertical
    ? side === 'below'
      ? anchor.top + anchor.height + gap
      : anchor.top - gap - card.height
    : clamp({ value: anchor.top, min: gutter, max: viewport.height - gutter - card.height })
  // The arrow points at the anchor's middle, or its first 2 rem when it is wide.
  const target = vertical
    ? anchor.left + Math.min(anchor.width / 2, 32) - left
    : anchor.top + Math.min(anchor.height / 2, 32) - top
  const span = vertical ? card.width : card.height

  return { side, left, top, arrow: clamp({ value: target, min: 14, max: span - 14 }) }
}

/**
 * The first side where the whole card is on screen and covers neither the
 * anchor nor anything kept clear; null when none does, and then the hint
 * stays in the tools rail instead (E13 #214: never over the work).
 */
export function placeHint({
  anchor,
  card,
  viewport,
  keepClear,
  gutter = 16,
}: {
  anchor: HintBox
  card: { width: number; height: number }
  viewport: { width: number; height: number }
  keepClear: readonly HintBox[]
  gutter?: number
}): HintPlacement | null {
  for (const side of SIDES) {
    const placed = hintPosition({ side, anchor, card, viewport, gutter })
    const box = { left: placed.left, top: placed.top, width: card.width, height: card.height }
    const onScreen =
      box.left >= gutter &&
      box.top >= gutter &&
      box.left + box.width <= viewport.width - gutter &&
      box.top + box.height <= viewport.height - gutter

    if (onScreen && !hintBoxesOverlap(box, anchor) && !keepClear.some((other) => hintBoxesOverlap(box, other))) {
      return placed
    }
  }

  return null
}
