/** A box on screen, in CSS pixels from the window's top-left. */
export type ScreenBox = { left: number; top: number; right: number; bottom: number }

const INSET = 4

function intersect(a: ScreenBox, b: ScreenBox): ScreenBox {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  }
}

function clamp({ value, min, max }: { value: number; min: number; max: number }) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Where a selected item's floating toolbar goes (studio workspace audit,
 * 2 Dec): above the item, or below it when asked or when above has no room,
 * never over the item itself. It stays on the item's own panel when it fits
 * there, then inside the flat sides' box (`bounds`); before, it was only
 * kept inside the window, so it ran over the tools beside the panels and
 * over the side's name above it.
 */
export function placeToolbar({
  mark,
  size,
  frame,
  bounds,
  viewport,
  preferBelow,
  gap = 8,
}: {
  /** The item, from the top of its box (rotate handle included) to the bottom; `x` is its middle. */
  mark: { top: number; bottom: number; x: number }
  size: { width: number; height: number }
  /** The item's panel as shown. */
  frame: ScreenBox
  /** The flat sides' box, which holds every panel. */
  bounds: ScreenBox
  viewport: { width: number; height: number }
  preferBelow: boolean
  gap?: number
}) {
  const screen = { left: 8, top: 8, right: viewport.width - 8, bottom: viewport.height - 8 }
  const outer = intersect(bounds, screen)
  const inner = intersect(frame, outer)
  const above = mark.top - gap - size.height
  const below = mark.bottom + gap
  const order = preferBelow ? [below, above] : [above, below]
  const fits = (box: ScreenBox, top: number) => top >= box.top + INSET && top + size.height <= box.bottom - INSET
  const top =
    order.find((candidate) => fits(inner, candidate)) ??
    order.find((candidate) => fits(outer, candidate)) ??
    clamp({ value: order[0]!, min: outer.top + INSET, max: outer.bottom - INSET - size.height })
  // Across the panel when it is wide enough, else across the flat sides' box, else (a phone's
  // Flat view between its thumb gutters, 21 Dec) across the screen, so it never runs off it.
  const room = (box: ScreenBox) => box.right - box.left - 2 * INSET >= size.width
  const across = room(inner) ? inner : room(outer) ? outer : screen
  const left = clamp({
    value: mark.x - size.width / 2,
    min: across.left + INSET,
    max: across.right - INSET - size.width,
  })

  return { left: Math.round(left), top: Math.round(top) }
}

/**
 * A phone's Flat view (client review, 21 Dec): the toolbar is wider than the
 * side, so "above the item" was always on the cloth, over the shoulders and
 * the print. There it docks in the row under the side instead (`dock`, the
 * zoom's row, whose zoom stands aside meanwhile), centred and kept on
 * screen. Null where the side has room across for it: it rides as before.
 */
export function dockToolbar({
  size,
  frame,
  dock,
  viewport,
}: {
  size: { width: number; height: number }
  /** The item's side as shown. */
  frame: ScreenBox
  /** The row under the side; null when there is none. */
  dock: ScreenBox | null
  viewport: { width: number; height: number }
}) {
  if (!dock || dock.bottom <= dock.top || frame.right - frame.left - 2 * INSET >= size.width) {
    return null
  }

  const screen = { left: 8, right: viewport.width - 8 }
  const left = clamp({ value: (dock.left + dock.right) / 2 - size.width / 2, min: screen.left, max: screen.right - size.width })
  // Its top at the row's, never above it onto the side; a wrapped (taller) toolbar runs on below.
  const top = Math.max(dock.top, frame.bottom + INSET, dock.top + (dock.bottom - dock.top - size.height) / 2)
  return { left: Math.round(left), top: Math.round(top) }
}
