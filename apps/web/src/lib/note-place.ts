/** Room kept between a note and the edge of what clips it. */
export const NOTE_MARGIN_PX = 8

/**
 * Where an `InfoTip` note sits across, relative to its button's frame: its
 * right edge on the button's by default, moved over so that the whole note
 * stays inside `bounds` (the screen, or the scrolling panel that clips it),
 * and narrowed when even that is too small (review of #556: a note opened
 * past the edge of the tool panel and was cut off).
 */
export function notePlace({
  anchor,
  bounds,
  width,
  margin = NOTE_MARGIN_PX,
}: {
  /** The button's frame, in page pixels. */
  anchor: { left: number; right: number }
  /** What the note must stay inside, in page pixels. */
  bounds: { left: number; right: number }
  /** The note's own width. */
  width: number
  margin?: number
}) {
  const room = Math.max(0, bounds.right - bounds.left - margin * 2)
  const fitted = Math.min(width, room)
  const preferred = anchor.right - fitted
  const left = Math.min(Math.max(preferred, bounds.left + margin), bounds.right - margin - fitted)
  return { left: left - anchor.left, width: fitted }
}
