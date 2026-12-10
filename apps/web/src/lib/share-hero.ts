import type { PublicDesign } from './flp-api/publication.ts'
import { leadPicture } from './published-pictures.ts'

/**
 * The picture a share page leads with: the garment's own front view, never
 * the figure wearing it (beta audit, 10 Dec: the figure read as an
 * unfinished mannequin, and publishing could photograph its loading
 * placeholder). The figure's pictures follow the garment views, lower down.
 *
 * A colourway's own picture is of the lead kind (`leadPicture`): the front
 * view for a design published without a figure, so the hero follows the
 * swatch picked there; with a figure it is on the figure, so the hero stays
 * the front view as drawn and the figure's tiles follow the swatch instead.
 */
export function heroPicture({
  renders,
  colourways,
  shown,
}: {
  renders: PublicDesign['renders']
  colourways?: ReadonlyArray<{ id: string }>
  /** The colourway shown, or null for the first. */
  shown?: string | null
}) {
  return renders.look_front ? renders.view_front : leadPicture({ renders, colourways, shown })
}
