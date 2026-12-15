/**
 * Studio keyboard alternatives (FLP E12 #163, toward #191). The window
 * listener in DualStudio asks `studioKeyAction` what a key means; this file
 * stays free of the DOM beyond duck-typed targets so it can be unit tested.
 */

/** A nudge moves the selected object this share of its panel. */
export const NUDGE_STEP = 0.01
export const NUDGE_STEP_LARGE = 0.05

/**
 * A keyboard resize (⌘/Ctrl + arrow) grows or shrinks the selected object's
 * size by this share of its panel, the same unit as the Size field.
 */
export const RESIZE_STEP = 0.01
export const RESIZE_STEP_LARGE = 0.05

/** Nudges (or resizes) of one object closer together than this are one undo step. */
export const NUDGE_MERGE_MS = 800

export type StudioKeyAction =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'nudge'; dx: number; dy: number }
  /** Grow (`delta` > 0) or shrink the selected object, keeping its proportions. */
  | { type: 'resize'; delta: number }
  | { type: 'delete' }
  | { type: 'deselect' }
  | { type: 'duplicate' }
  | { type: 'copy' }
  /** Copy, then remove (⌘X). */
  | { type: 'cut' }
  | { type: 'paste' }
  /** Save now (⌘S): the browser's "Save page" is no use in a studio that autosaves. */
  | { type: 'save' }
  | { type: 'cancelStroke' }
  | { type: 'tool'; tool: StudioToolKey }
  /** Restack the selected item in its panel (A5). */
  | { type: 'arrange'; direction: 'up' | 'down' | 'front' | 'back' }
  /** Lock or unlock the selected item (W3). */
  | { type: 'lock' }
  /** Zoom the active flat panel in or out, or fit it (`panel-zoom.ts`). */
  | { type: 'zoom'; direction: 'in' | 'out' | 'fit' }
  /** Save a PNG of the design (`design-export.ts`). */
  | { type: 'export' }
  /** Open or close the keyboard shortcuts (`?`). */
  | { type: 'help' }
  /** Select every item on the side being worked on (multi-select). */
  | { type: 'selectAll' }
  /** Group the picked items (⌘G), or take them out of their group (⇧⌘G). */
  | { type: 'group'; ungroup: boolean }

/** Single-letter tools, as in most drawing apps. */
export type StudioToolKey = 'brush' | 'eraser' | 'text' | 'graphics'

const TOOL_KEYS: Record<string, StudioToolKey> = {
  b: 'brush',
  e: 'eraser',
  t: 'text',
  g: 'graphics',
}

/** `+` comes with Shift on most layouts, `=` without; `_` is Shift + `-`. */
const PANEL_ZOOM_KEYS: Record<string, 'in' | 'out' | 'fit'> = {
  '+': 'in',
  '=': 'in',
  '-': 'out',
  _: 'out',
  '0': 'fit',
}

type KeyTarget = {
  tagName?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
} | null

/** Widgets whose own arrow keys must not also nudge the object. */
const ARROW_OWNERS =
  '[role="radiogroup"],[role="tablist"],[role="listbox"],[role="menu"],[role="menubar"],[role="slider"],[role="tree"],[role="grid"]'

/** Inputs, textareas, selects and contenteditable keep their own keys. */
export function isTypingTarget({ target }: { target: unknown }) {
  if (!target || typeof target !== 'object') {
    return false
  }

  const node = target as NonNullable<KeyTarget>
  const tag = node.tagName?.toUpperCase()
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    node.isContentEditable === true
  )
}

/** Text selected on the page: ⌘C should copy that, not the design. */
function hasTextSelection({ target }: { target: unknown }) {
  const view = (target as { ownerDocument?: { defaultView?: { getSelection?: () => { toString: () => string } | null } } } | null)
    ?.ownerDocument?.defaultView
  return Boolean(view?.getSelection?.()?.toString())
}

/** Inside a dialog, Esc closes the dialog and nothing else. */
function inDialog({ target }: { target: unknown }) {
  if (!target || typeof target !== 'object') {
    return false
  }

  const node = target as NonNullable<KeyTarget>
  return typeof node.closest === 'function' && Boolean(node.closest('dialog,[role="dialog"]'))
}

function ownsArrows({ target }: { target: unknown }) {
  if (!target || typeof target !== 'object') {
    return false
  }

  const node = target as NonNullable<KeyTarget>
  return typeof node.closest === 'function' && Boolean(node.closest(ARROW_OWNERS))
}

// Panel space runs bottom-up (y 0 is the hem side), so Up adds to y.
const ARROWS: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
  ArrowUp: { dx: 0, dy: 1 },
  ArrowDown: { dx: 0, dy: -1 },
}

const RESIZE_ARROWS: Record<string, 1 | -1> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
}

/**
 * ⌘B, ⌘I and ⌘U: bold, italic and underline for the picked word, or for the
 * next word with the Text tool out (client mockups, 11 Dec). Taken in the
 * word's own text boxes too, where they mean nothing else; not in other
 * fields, nor in a dialog. Desktop only: the caller doesn't listen on touch.
 */
export function textStyleKeyAction({
  key,
  shiftKey = false,
  metaKey = false,
  ctrlKey = false,
  altKey = false,
  target = null,
}: {
  key: string
  shiftKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  target?: unknown
}): 'bold' | 'italic' | 'underline' | null {
  if (!(metaKey || ctrlKey) || altKey || shiftKey || inDialog({ target })) {
    return null
  }

  const node = target as NonNullable<KeyTarget> | null
  const wordField = Boolean(node && typeof node.closest === 'function' && node.closest('[data-type-field]'))

  if (isTypingTarget({ target }) && !wordField) {
    return null
  }

  const lower = key.toLowerCase()
  return lower === 'b' ? 'bold' : lower === 'i' ? 'italic' : lower === 'u' ? 'underline' : null
}

export function studioKeyAction({
  key,
  shiftKey = false,
  metaKey = false,
  ctrlKey = false,
  altKey = false,
  target = null,
  hasSelection,
  drawing = false,
  canPaste = false,
  inDesign = true,
  canLock = false,
  canZoom = false,
  canExport = false,
  canDeselect = hasSelection,
  canSelectAll = false,
  canGroup = false,
}: {
  key: string
  shiftKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  target?: unknown
  /** A placeable object (mark, word) is selected in the design step. */
  hasSelection: boolean
  /** A stroke is being drawn right now. */
  drawing?: boolean
  /** Something was copied this session. */
  canPaste?: boolean
  /** On the design step, where the drawing tools are. */
  inDesign?: boolean
  /** The selected item takes a lock: paint, a mark or a word. */
  canLock?: boolean
  /** A flat panel is on screen to zoom. */
  canZoom?: boolean
  /** The 3D view is on screen to save as an image. */
  canExport?: boolean
  /** Something is selected on the design step, of any kind. */
  canDeselect?: boolean
  /** The side being worked on has two or more items to select. */
  canSelectAll?: boolean
  /** Two or more are picked, or a group is: ⌘G and ⇧⌘G mean something. */
  canGroup?: boolean
}): StudioKeyAction | null {
  // Esc drops a stroke mid-draw, wherever focus is.
  if (key === 'Escape' && drawing) {
    return { type: 'cancelStroke' }
  }

  // Esc lets go of the selection from anywhere on the design step, the
  // type field included, so a word just placed with Enter can be let go
  // (UX review, 26 Nov). A field with its own Esc (rename, revert) takes
  // the key first and stops it; a dialog keeps it to close itself.
  if (key === 'Escape' && !shiftKey && !metaKey && !ctrlKey && !altKey && inDesign && canDeselect && !inDialog({ target })) {
    return { type: 'deselect' }
  }

  // ⌘S, from a text field too: everyone presses it, and the browser's "Save
  // page" is no use here. The work is sent at once and says so (audit, 11 Dec).
  if ((metaKey || ctrlKey) && !altKey && !shiftKey && key.toLowerCase() === 's') {
    return { type: 'save' }
  }

  if (isTypingTarget({ target })) {
    return null
  }

  // ? (Shift + / on most layouts) shows the keys, outside text fields.
  if (key === '?' && !metaKey && !ctrlKey && !altKey) {
    return { type: 'help' }
  }

  if (metaKey || ctrlKey) {
    if (altKey) {
      return null
    }

    const lower = key.toLowerCase()

    if (lower === 'z') {
      return shiftKey ? { type: 'redo' } : { type: 'undo' }
    }

    // ⌘/Ctrl + arrow resizes (Up or Right grows, Down or Left shrinks), with
    // Shift in bigger steps: plain and Shift + arrow already nudge. Taking
    // the key stops ⌘← and ⌘→ going back a page while something is picked.
    const resize = RESIZE_ARROWS[key]

    if (resize !== undefined && hasSelection && inDesign && !ownsArrows({ target })) {
      return { type: 'resize', delta: resize * (shiftKey ? RESIZE_STEP_LARGE : RESIZE_STEP) }
    }

    if (lower === 'y' && !shiftKey) {
      return { type: 'redo' }
    }

    // ] and [ move one place; with Shift (} and { on most layouts) all the way.
    if (hasSelection && (key === ']' || key === '}')) {
      return { type: 'arrange', direction: shiftKey ? 'front' : 'up' }
    }

    if (hasSelection && (key === '[' || key === '{')) {
      return { type: 'arrange', direction: shiftKey ? 'back' : 'down' }
    }

    // ⌘G groups, ⇧⌘G ungroups, as in most design apps; otherwise the browser's Find next.
    if (lower === 'g' && canGroup && inDesign) {
      return { type: 'group', ungroup: shiftKey }
    }

    // As in Figma; without the 3D view on screen, the browser keeps it.
    if (shiftKey && lower === 'e' && canExport) {
      return { type: 'export' }
    }

    if (shiftKey) {
      return null
    }

    // Without items to pick, ⌘A keeps selecting the page's text.
    if (lower === 'a' && canSelectAll && inDesign) {
      return { type: 'selectAll' }
    }

    // Without a selection these keep their browser meaning (bookmark, copy
    // page text), so they are only taken when they act on the design.
    if (lower === 'd' && hasSelection) {
      return { type: 'duplicate' }
    }

    if (lower === 'c' && hasSelection && !hasTextSelection({ target })) {
      return { type: 'copy' }
    }

    if (lower === 'x' && hasSelection && !hasTextSelection({ target })) {
      return { type: 'cut' }
    }

    if (lower === 'v' && canPaste && inDesign) {
      return { type: 'paste' }
    }

    // Without one, ⌘L keeps the browser's address bar.
    if (lower === 'l' && canLock) {
      return { type: 'lock' }
    }

    return null
  }

  if (altKey) {
    return null
  }

  const tool = TOOL_KEYS[key]

  if (tool && !shiftKey && inDesign && !drawing) {
    return { type: 'tool', tool }
  }

  // Plain + − 0, as in most editors; ⌘ + and ⌘ − stay the browser's zoom.
  if (canZoom && inDesign && !drawing) {
    const zoom = PANEL_ZOOM_KEYS[key]

    if (zoom) {
      return { type: 'zoom', direction: zoom }
    }
  }

  if (!hasSelection) {
    return null
  }

  const arrow = ARROWS[key]

  if (arrow) {
    if (ownsArrows({ target })) {
      return null
    }

    const step = shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
    // `+ 0` keeps a stray -0 out of the patch.
    return { type: 'nudge', dx: arrow.dx * step + 0, dy: arrow.dy * step + 0 }
  }

  if (shiftKey) {
    return null
  }

  if (key === 'Delete' || key === 'Backspace') {
    return { type: 'delete' }
  }

  return null
}

/** True on Apple keyboards, where ⌘ does what Ctrl does elsewhere. */
export const IS_APPLE_KEYBOARD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

const MOD = IS_APPLE_KEYBOARD ? '⌘' : 'Ctrl'

/** Undo and redo as a tooltip shows them and as `aria-keyshortcuts` names them. */
export function historyShortcuts({ apple = IS_APPLE_KEYBOARD }: { apple?: boolean } = {}) {
  return apple
    ? { undo: '⌘Z', redo: '⇧⌘Z', undoAria: 'Meta+Z', redoAria: 'Shift+Meta+Z' }
    : { undo: 'Ctrl+Z', redo: 'Ctrl+Shift+Z', undoAria: 'Control+Z', redoAria: 'Control+Shift+Z Control+Y' }
}

/** A control's key, as its tooltip shows it beside the name (`data-shortcut`). Matches `studioKeyList`. */
export const STUDIO_SHORTCUT = {
  remove: '⌫',
  duplicate: IS_APPLE_KEYBOARD ? '⌘D' : 'Ctrl+D',
  forward: IS_APPLE_KEYBOARD ? '⌘]' : 'Ctrl+]',
  backward: IS_APPLE_KEYBOARD ? '⌘[' : 'Ctrl+[',
  lock: IS_APPLE_KEYBOARD ? '⌘L' : 'Ctrl+L',
  zoomIn: '+',
  zoomOut: '−',
  fit: '0',
  brush: 'B',
  erase: 'E',
  text: 'T',
  graphics: 'G',
  help: '?',
  palette: IS_APPLE_KEYBOARD ? '⌘K' : 'Ctrl+K',
  selectAll: IS_APPLE_KEYBOARD ? '⌘A' : 'Ctrl+A',
  group: IS_APPLE_KEYBOARD ? '⌘G' : 'Ctrl+G',
  ungroup: IS_APPLE_KEYBOARD ? '⇧⌘G' : 'Ctrl+Shift+G',
  download: IS_APPLE_KEYBOARD ? '⇧⌘E' : 'Ctrl+Shift+E',
  save: IS_APPLE_KEYBOARD ? '⌘S' : 'Ctrl+S',
} as const

/** The studio's keys, as the Keyboard help lists them. */
export function studioKeyList({ mod = MOD }: { mod?: string } = {}) {
  return [
    { keys: 'Arrow keys', does: 'Nudge the selected mark or word' },
    { keys: 'Shift + arrow keys', does: 'Nudge further' },
    { keys: `${mod} + ↑ or ${mod} + ↓`, does: 'Make the selected mark or word bigger or smaller (with Shift, in bigger steps)' },
    { keys: 'Delete or Backspace', does: 'Remove the selected mark or word' },
    { keys: 'Esc', does: 'Cancel the stroke you are drawing, or deselect' },
    { keys: `${mod} + D`, does: 'Duplicate the selected mark or word' },
    { keys: 'Shift + click, or drag a box', does: 'Select several items on a side' },
    { keys: `${mod} + A`, does: 'Select every item on the side' },
    { keys: `${mod} + G, or Shift + ${mod} + G`, does: 'Group the selected items, or ungroup them' },
    { keys: `${mod} + C, then ${mod} + V`, does: 'Copy it, then paste onto the side you are working on' },
    { keys: `${mod} + X`, does: 'Cut it: copy it and take it off the side' },
    { keys: `${mod} + S`, does: 'Save now (your design also saves by itself as you work)' },
    { keys: 'B, E, T, G', does: 'Brush, eraser, text, graphics' },
    { keys: `${mod} + ] or ${mod} + [`, does: 'Bring the selected item forward, or send it back' },
    { keys: `Shift + ${mod} + ] or [`, does: 'Bring it to the front, or send it to the back' },
    { keys: `${mod} + L`, does: 'Lock the selected item, or unlock it' },
    { keys: `${mod} + B, ${mod} + I or ${mod} + U`, does: 'Bold, italic or underline for the selected word, or the next one you add' },
    { keys: '+ or −', does: 'Zoom the active flat side in or out' },
    { keys: '0', does: 'Fit the active flat side' },
    { keys: `${mod} + scroll, or pinch`, does: 'Zoom a flat side where the pointer is' },
    { keys: 'Space + drag, or middle-drag', does: 'Pan a zoomed flat side (two fingers on touch)' },
    { keys: `Shift + ${mod} + E`, does: 'Download an image of the design' },
    { keys: `${mod} + Z`, does: 'Undo' },
    { keys: `Shift + ${mod} + Z`, does: 'Redo' },
    { keys: 'Enter in the type field', does: 'Place the word on the active panel' },
    { keys: `${mod} + K`, does: 'Search every command by name' },
    { keys: '?', does: 'Show or hide these shortcuts' },
  ]
}

/** What a key does in the pattern editor, on a focused point, edge or cut-out. */
export type PatternKeyAction =
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'removePoint' }
  | { type: 'addPoint' }
  | { type: 'slit' }
  /** Go to the piece's "Add cut-out" tools. */
  | { type: 'cutout' }
  | { type: 'removeCutout' }
  | { type: 'deselect' }

/**
 * Pattern editor keys. Points and edges are tab stops on
 * the sheet; these act on the focused one. Millimetres, y up.
 */
export function patternKeyAction({
  key,
  shiftKey = false,
  metaKey = false,
  ctrlKey = false,
  altKey = false,
  on,
}: {
  key: string
  shiftKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  on: 'point' | 'edge' | 'hole'
}): PatternKeyAction | null {
  // Undo, redo and the browser's own shortcuts pass through.
  if (metaKey || ctrlKey || altKey) {
    return null
  }

  if (key === 'Escape') {
    return { type: 'deselect' }
  }

  if (key === 'c' || key === 'C') {
    return { type: 'cutout' }
  }

  if (on === 'point' || on === 'hole') {
    const arrow = ARROWS[key]

    if (arrow) {
      const step = shiftKey ? 10 : 1
      return { type: 'nudge', dx: arrow.dx * step + 0, dy: arrow.dy * step + 0 }
    }

    return key === 'Delete' || key === 'Backspace' ? { type: on === 'hole' ? 'removeCutout' : 'removePoint' } : null
  }

  if (key === '+' || key === '=' || key === 'Insert') {
    return { type: 'addPoint' }
  }

  return key === 's' || key === 'S' ? { type: 'slit' } : null
}

/** The pattern editor's keys, as its help lists them. */
export function patternKeyList() {
  return [
    { keys: 'Tab', does: 'Move between points and the edges between them' },
    { keys: 'Arrow keys', does: 'Move the focused point 1 mm (with Shift, 10 mm)' },
    { keys: 'Delete or Backspace', does: 'Remove the focused point, unless a seam ends there' },
    { keys: '+ or Insert', does: 'Add a point halfway along the focused edge' },
    { keys: 'S', does: 'Add a slit on the focused edge’s seam, or adjust its length' },
    { keys: 'C', does: 'Add a cut-out to the focused piece' },
    { keys: 'Arrow keys on a cut-out', does: 'Move the whole cut-out 1 mm (with Shift, 10 mm)' },
    { keys: 'Delete on a cut-out', does: 'Remove the cut-out' },
    { keys: 'Esc', does: 'Deselect' },
  ]
}

/**
 * The palette's commands for the input in hand. On touch with no keyboard
 * seen (`useTouchFirst`), key badges and "Show keyboard shortcuts" are noise
 * a phone can't use, so they go (client clip 7, 11 Dec).
 */
export function commandsForInput<Command extends { id: string; shortcut?: string }>({
  commands,
  touch,
}: {
  commands: Command[]
  touch: boolean
}): Command[] {
  if (!touch) {
    return commands
  }

  return commands.filter((command) => command.id !== 'help').map((command) => ({ ...command, shortcut: undefined }))
}
