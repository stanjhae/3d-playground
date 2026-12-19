import { GRAPHIC_ASSETS } from './graphics-library'

/**
 * Pockets, buttons and zips drawn as flat prints (client review, 19 Dec):
 * they belong with the sewn ones, under "Printed 2D" in Sewing pattern &
 * pockets (`components/editor/PrintedGraphics.tsx`), not among the graphics.
 */
export const PRINTED_GRAPHIC_IDS = [
  'detail-pocket-patch',
  'detail-pocket-kangaroo',
  'detail-pocket-welt',
  'detail-pocket-flap',
  'detail-zip-pocket',
  'detail-button',
  'detail-button-placket',
  'detail-zip-centre',
  'detail-zip-half',
] as const

/**
 * Temporary: they stay in the Graphics library until the Sewing step shows
 * `PrintedGraphics`, so they can always be reached. The session that mounts
 * it sets this to false.
 */
export const PRINTED_GRAPHICS_IN_LIBRARY = true

const IDS: ReadonlySet<string> = new Set(PRINTED_GRAPHIC_IDS)

export function isPrintedGraphic({ id }: { id: string }) {
  return IDS.has(id)
}

/** The printed pockets, buttons and zips, in the order they are shown. */
export const PRINTED_GRAPHICS = PRINTED_GRAPHIC_IDS.flatMap((id) => GRAPHIC_ASSETS.filter((asset) => asset.id === id))
