// The public render views, shared by the API (`publication.ts` re-exports
// them) and the plain-Node backup scripts (Q09 #194), so the two cannot
// drift. Plain JavaScript because the scripts run without a TypeScript
// step; types are in render-kinds.d.mts.

/**
 * Every view a new publication uploads, in capture order. The sleeves are
 * named like the render panels: `view_left` is seen from −x, so it shows
 * the wearer's right sleeve (#179).
 */
export const PUBLIC_RENDER_KINDS = ['view_front', 'view_three_quarter', 'view_back', 'view_left', 'view_right']

/**
 * The views every live publication has. Versions published before the
 * sleeve views (#179) have only these, and stay public.
 */
export const BASE_PUBLIC_RENDER_KINDS = ['view_front', 'view_three_quarter', 'view_back']

/**
 * Pictures a publication adds when the design has them (published looks).
 * Optional, so a publication without them, and every one made before
 * them, is unchanged.
 *
 * - `look_front`, `look_back`: the garment worn by the design's figure
 *   (`avatar` in the saved document). `look_front` leads the share page and
 *   the share card when it exists.
 * - `colourway_2` … `colourway_4`: the lead picture (on the figure when the
 *   version has a look, else the garment's front) in the colourway at that
 *   position, counted from 1 as "Colourway 2" is. The first colourway is
 *   the design as drawn, so its picture is the lead itself.
 */
export const LOOK_RENDER_KINDS = ['look_front', 'look_back']
export const COLOURWAY_RENDER_KINDS = ['colourway_2', 'colourway_3', 'colourway_4']
/**
 * `colourway_2_back` … `colourway_4_back`: the back of that colourway's lead
 * picture (on the figure, else the garment's back), so the share page's back
 * tile follows the swatch picked as its lead tile does.
 */
export const COLOURWAY_BACK_RENDER_KINDS = ['colourway_2_back', 'colourway_3_back', 'colourway_4_back']
export const EXTRA_RENDER_KINDS = [...LOOK_RENDER_KINDS, ...COLOURWAY_RENDER_KINDS, ...COLOURWAY_BACK_RENDER_KINDS]

/** The picture kind of the colourway at `index` (0 is the first, which has none), or null. */
export function colourwayRenderKind(index) {
  return Number.isInteger(index) && index >= 1 && index <= COLOURWAY_RENDER_KINDS.length
    ? COLOURWAY_RENDER_KINDS[index - 1]
    : null
}

/** The back picture kind of the colourway at `index` (0 is the first, which has none), or null. */
export function colourwayBackRenderKind(index) {
  return Number.isInteger(index) && index >= 1 && index <= COLOURWAY_BACK_RENDER_KINDS.length
    ? COLOURWAY_BACK_RENDER_KINDS[index - 1]
    : null
}
