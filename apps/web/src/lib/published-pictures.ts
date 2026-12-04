import { colourwayBackRenderKind, colourwayRenderKind } from './flp-api/render-kinds.mjs'
import type { ExtraRenderKind, PublicDesign } from './flp-api/publication.ts'

/**
 * Published looks: which pictures a publication captures beyond its five
 * garment views, and which one a page leads with. Shared by publishing
 * (`CloudPublish.tsx`), the share page and its server-drawn first paint
 * (`share-page.ts`), so all three agree.
 *
 * - A design with a figure adds it wearing the garment, front and back
 *   (`look_front`, `look_back`); the front leads the share page and card.
 * - A design with colourways adds the lead picture in each colourway after
 *   the first (`colourway_2` …) and its back (`colourway_2_back` …), so the
 *   share page's pictures follow the swatch picked, not only its 3D view.
 *
 * Thumbnails (vote feed, rankings, lookbooks, My Studio) keep the garment's
 * front view: at card size the figure makes the print smaller, and a grid
 * reads best when every card frames the garment the same way.
 */

/** What a publish captures after the five views, in upload order. */
export type PicturePlan = {
  /** Whether to photograph the figure wearing it, front and back. */
  look: boolean
  /** Each colourway after the first, with the kinds its front and back pictures are stored as. */
  colourways: Array<{ id: string; kind: ExtraRenderKind; backKind: ExtraRenderKind }>
}

export function publishedPicturePlan({
  wearsFigure,
  colourwayIds,
}: {
  /** Whether the studio can show the design's figure wearing it now. */
  wearsFigure: boolean
  /** The design's colourways in order, the first (the design as drawn) included. */
  colourwayIds: readonly string[]
}): PicturePlan {
  return {
    look: wearsFigure,
    colourways: colourwayIds.flatMap((id, index) => {
      const kind = colourwayRenderKind(index)
      const backKind = colourwayBackRenderKind(index)
      return kind && backKind ? [{ id, kind, backKind }] : []
    }),
  }
}

type Renders = PublicDesign['renders']

/**
 * The picture a share page leads with: the colourway shown when it has its
 * own picture, else the figure wearing it, else the garment's front. Older
 * publications have only the front, and lead with it as before.
 */
export function leadPicture({
  renders,
  colourways,
  shown,
}: {
  renders: Renders
  colourways?: ReadonlyArray<{ id: string }>
  /** The colourway shown, or null for the first. */
  shown?: string | null
}) {
  const index = shown ? (colourways?.findIndex((entry) => entry.id === shown) ?? -1) : -1
  const kind = colourwayRenderKind(index)
  return (kind ? renders[kind] : undefined) ?? renders.look_front ?? renders.view_front
}

/**
 * The picture a share page tile of `kind` shows with the colourway `shown`.
 * The lead tile (on the figure, else the front) and its back follow a later
 * colourway that was published with that picture (`follows`); every other
 * tile shows the design as drawn, and so do these two for a colourway
 * without the picture (publications made before colourway backs have no
 * back, and show the first colourway's).
 */
export function tilePicture({
  renders,
  colourways,
  shown,
  kind,
}: {
  renders: Renders
  colourways?: ReadonlyArray<{ id: string }>
  /** The colourway shown, or null for the first. */
  shown?: string | null
  kind: keyof Renders
}): { src: string | undefined; follows: boolean } {
  const index = shown ? (colourways?.findIndex((entry) => entry.id === shown) ?? -1) : -1
  const leadKind = renders.look_front ? 'look_front' : 'view_front'
  const backKind = renders.look_back ? 'look_back' : 'view_back'
  const ownKind = kind === leadKind ? colourwayRenderKind(index) : kind === backKind ? colourwayBackRenderKind(index) : null
  const own = ownKind ? renders[ownKind] : undefined
  return own ? { src: own, follows: true } : { src: renders[kind], follows: false }
}

/** Whether the colourway shown has a picture of its own (a first colourway always does). */
export function colourwayHasPicture({
  renders,
  colourways,
  shown,
}: {
  renders: Renders
  colourways?: ReadonlyArray<{ id: string }>
  shown?: string | null
}) {
  const index = shown ? (colourways?.findIndex((entry) => entry.id === shown) ?? -1) : -1
  const kind = colourwayRenderKind(index)
  return index <= 0 || Boolean(kind && renders[kind])
}
