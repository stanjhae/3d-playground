import {
  STUDIO_ENTRIES,
  STUDIO_ENTRY_IDS,
  type StudioEntryFlags,
  type StudioEntryId,
  buildEntryFlags,
  nextEntry,
  studioEntries,
} from './studio-entries'

/**
 * The studio's tools, by their rail ids: the step bar's entries
 * (`studio-entries.ts`), what the guided first run walks and what each tip
 * and intro is about (client feedback Phase 3, 12 Dec: "it takes me a while
 * to figure out what I can do").
 */
export const STUDIO_TOOL_IDS = STUDIO_ENTRY_IDS

export type StudioToolId = StudioEntryId

/** The names the rail shows, which Next repeats ("Next: Text"). */
export const STUDIO_TOOL_NAMES: Readonly<Record<StudioToolId, string>> = Object.fromEntries(
  STUDIO_ENTRIES.map((entry) => [entry.id, entry.label]),
) as Record<StudioToolId, string>

/**
 * The order a design is made in: the step bar's own order, every entry this
 * build shows, the advanced ones included (Next walks past those:
 * `nextStudioTool`). One list for the rail, the phone bar and Next (client,
 * 15 Dec: Next went from Graphics to Pockets and skipped Upload).
 */
export function designOrder({ flags = buildEntryFlags() }: { flags?: StudioEntryFlags } = {}): readonly StudioToolId[] {
  return studioEntries({ flags }).map((entry) => entry.id)
}

/** The tool Next opens from `from`: the next basic entry (`nextEntry`); null on the last (Publish). */
export function nextStudioTool({ from, flags = buildEntryFlags() }: { from: StudioToolId; flags?: StudioEntryFlags }): StudioToolId | null {
  return nextEntry({ from, flags })
}

export function nextToolLabel({ to }: { to: StudioToolId }) {
  return `Next: ${STUDIO_TOOL_NAMES[to]}`
}

/** One line under each panel's title: what the tool is for. */
export const STUDIO_TOOL_INTROS: Readonly<Record<StudioToolId, string>> = {
  garment: 'Choose what you are designing and how it fits.',
  cloth: 'Choose the colour, the fabric and how the surface looks.',
  draw: 'Draw freehand on the garment, in any colour.',
  text: 'Put words on the garment: a name, a slogan, a date.',
  graphics: 'Add ready-made graphics from the library.',
  upload: 'Put your own picture or logo on the garment.',
  patterns: 'Put a pattern or a ready-made print on the cloth.',
  sketch: 'Change the drawing the garment is cut from, and it drapes again.',
  sewing: 'Sew on pockets, buttons, a collar, zips and drawstrings.',
  publish: 'Share your design by link, or enter it in the Vote.',
}

/** What a tool shows before anything of its kind is on the garment: the first thing to do. */
export function toolEmptyState({ tool, touch }: { tool: StudioToolId; touch: boolean }) {
  switch (tool) {
    case 'draw':
      return touch ? 'Nothing drawn yet. Pick a colour, then draw on the garment with one finger.' : 'Nothing drawn yet. Pick a colour, then draw on the garment.'
    case 'text':
      return 'No words yet. Type one in the box, then press Add text.'
    case 'graphics':
      return touch ? 'No graphics yet. Tap one below to add it.' : 'No graphics yet. Click one below to add it.'
    case 'upload':
      // On the guided walk (15 Dec): someone with no picture to hand is told how to go on.
      return 'No pictures yet. Press Upload image to choose one. No picture to hand? Press Next to go on.'
    case 'sewing':
      return 'Nothing sewn on yet. Press Add pocket to start.'
    default:
      return null
  }
}

type GuideLayer = { kind: string; strokes?: readonly unknown[]; src?: string }

/** Whether the garment has nothing yet of what `tool` adds (its empty state shows). */
export function toolIsEmpty({
  tool,
  layers,
  trims,
}: {
  tool: StudioToolId
  layers: ReadonlyArray<GuideLayer>
  trims?: { pockets?: readonly unknown[]; buttons?: readonly unknown[]; fittings?: readonly unknown[]; collar?: unknown } | null
}) {
  const library = (layer: GuideLayer) => layer.kind === 'graphic' && (layer.src ?? '').startsWith('/graphics/')

  switch (tool) {
    case 'draw':
      return !layers.some((layer) => layer.kind === 'paint' && (layer.strokes?.length ?? 0) > 0)
    case 'text':
      return !layers.some((layer) => layer.kind === 'text')
    case 'graphics':
      return !layers.some(library)
    case 'upload':
      return !layers.some((layer) => layer.kind === 'graphic' && !library(layer))
    case 'sewing':
      return !(trims?.pockets?.length || trims?.buttons?.length || trims?.fittings?.length || trims?.collar)
    default:
      return false
  }
}

/**
 * One short tip per tool (E13 #214, cut to one each on 12 Dec), shown with
 * that tool's panel, in full on a phone. On touch (`touchText`) a tip never
 * names a key or the mouse. Each goes once dismissed.
 */
export const STUDIO_HINTS = [
  {
    id: 'garment',
    title: 'Sides by name',
    text: 'Sleeves are named as worn: the right sleeve is on the wearer’s right.',
    // A gown, a slip or a dress has no sleeves to name (2 Dec audit).
    sleevelessText: 'The back reads as you see it from behind.',
  },
  {
    id: 'cloth',
    title: 'Try before you choose',
    text: 'Every colour and fabric shows on the garment at once, and Undo takes it back.',
  },
  {
    id: 'patterns',
    title: 'Both at once',
    text: 'A ready-made print on the front can go with a pattern in your colours on the rest. Each has its own None.',
  },
  {
    id: 'draw',
    title: 'Draw',
    text: 'Draw on a flat side or on the garment itself. Every change shows on it straight away.',
    // A phone: one finger draws, two fingers turn (client clip 2, 11 Dec).
    touchText: 'One finger draws on the garment. Two fingers turn it.',
  },
  {
    id: 'text',
    title: 'Move a word',
    text: 'Drag a word to move it; its handles size and rotate it.',
    touchText: 'Drag a word on the garment to move it.',
  },
  {
    id: 'graphics',
    title: 'Find a graphic',
    text: 'Search by name: try rose, skull or stars.',
  },
  {
    id: 'upload',
    title: 'A clean edge',
    text: 'A photo with a background? Pick it on the garment and press Remove background.',
  },
  {
    id: 'sewing',
    title: 'Change one',
    text: 'Pick a pocket, button or zip on the garment to change its look or take it off.',
  },
  {
    id: 'publish',
    title: 'Private until you publish',
    text: 'Publishing shares one saved version by link. Later edits stay private until you publish again.',
  },
] as const satisfies ReadonlyArray<{
  id: StudioToolId
  title: string
  text: string
  sleevelessText?: string
  /** A phone or tablet (`useTouchFirst`): no keys, no mouse, one finger draws. */
  touchText?: string
}>

export type StudioHintId = (typeof STUDIO_HINTS)[number]['id']

export type StudioHint = { id: StudioHintId; title: string; text: string }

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
 * Tips whose lesson the design already shows (UX review, 26 Nov): a stroke
 * means Draw was learnt. A published design has been published: "Private
 * until you publish" stayed up over its live link and read as untrue (beta
 * audit, 10 Dec).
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

  if (layers.some((layer) => layer.kind === 'paint' && (layer.strokes?.length ?? 0) > 0)) {
    done.push('draw')
  }

  if (published) {
    done.push('publish')
  }

  return done
}

/**
 * The open tool's one tip, in words that fit the garment and the pointer:
 * on a garment without sleeve panels (`sleeves`) none speaks of them, and on
 * touch none names a key or the mouse. Null once dismissed or all hidden.
 */
export function nextHint({
  tool,
  dismissed,
  sleeves = true,
  touch = false,
}: {
  tool: StudioToolId
  dismissed: readonly string[]
  sleeves?: boolean
  /** Words for a finger rather than a mouse and keys. */
  touch?: boolean
}): StudioHint | null {
  if (dismissed.includes(ALL_HIDDEN)) {
    return null
  }

  const hint = STUDIO_HINTS.find((each) => each.id === tool && !dismissed.includes(each.id))

  if (!hint) {
    return null
  }

  const text =
    touch && 'touchText' in hint ? hint.touchText : !sleeves && 'sleevelessText' in hint ? hint.sleevelessText : hint.text
  return { id: hint.id, title: hint.title, text }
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
