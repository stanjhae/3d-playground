import { LANDING_COPY } from './landing-copy'

/**
 * How things are put on the garment, said for the pointer in hand. One rule
 * on touch: tap to add, drag to move. Dragging from a library stays a mouse
 * extra and is not advertised on a phone, where it read as a second, harder
 * way (client clip 4, 11 Dec). Pick by `useTouchFirst()`.
 */
export const PLACEMENT_COPY = {
  graphicsApply: ({ touch }: { touch: boolean }) =>
    touch
      ? 'Tap a graphic to add it to the side you are on, then drag it to move it.'
      : 'Click a graphic to add it to the side you are on, or drag it onto the garment.',
  trimsIntro: ({ touch }: { touch: boolean }) =>
    touch
      ? 'Pockets, buttons and a collar, sewn onto the garment in 3D. Tap Add, tap where it goes, then drag it to move it.'
      : 'Pockets, buttons and a collar, sewn onto the garment in 3D. Add one, then drag it on a side; the arrow keys nudge it.',
  /** The Add button while it waits for the spot. */
  trimPlacing: ({ touch }: { touch: boolean }) => (touch ? 'Tap where it goes…' : 'Click where it goes…'),
  trimPrompt: ({ kind, touch }: { kind: string; touch: boolean }) =>
    touch
      ? `Tap where the ${kind} goes, on a side or on the garment.`
      : `Click where the ${kind} goes, on a side or on the garment. Esc cancels.`,
  /** Under the landing demo's graphics. */
  landingGraphicsCaption: ({ touch }: { touch: boolean }) => (touch ? LANDING_COPY.hero.graphicsCaptionTouch : LANDING_COPY.hero.graphicsCaption),
  landingGraphicsHint: ({ touch }: { touch: boolean }) => (touch ? LANDING_COPY.hero.graphicsHintTouch : LANDING_COPY.hero.graphicsHint),
}
