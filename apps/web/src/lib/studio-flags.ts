/**
 * Build-time switches for studio work landing before the 1 Dec alpha
 * (`docs/release.md`). Each guards an entry point only; values are settled
 * before a candidate is tagged.
 */

/**
 * A2: draw a live stroke over a cached design instead of redrawing the whole
 * design for every point. Pixel-identical to a full redraw
 * (`live-atlas.test.ts`), so it is on unless `VITE_FLP_LIVE_STROKE_CACHE=false`.
 */
export const LIVE_STROKE_CACHE = import.meta.env.VITE_FLP_LIVE_STROKE_CACHE !== 'false'

/**
 * The mood board (4 Dec) is a pro-designer tool: hidden in the consumer
 * studio (collaborator feedback, 5 Dec, point 3) unless
 * `VITE_FLP_MOOD_BOARD=true`. Only its entry points are gated: the rail and
 * More toggles, the board's mount and the pickers' "From your mood board".
 * The API, the table and `lib/mood-board*` stay, so the pro studio can turn
 * it back on.
 */
export const MOOD_BOARD = import.meta.env.VITE_FLP_MOOD_BOARD === 'true'

/**
 * 3D trims (collaborator feedback, 5 Dec, point 4): patch pockets sewn on
 * as real cloth, buttons and a rib collar, made in the Pattern editor and
 * stored in the pattern (`pattern.trims`). Off unless `VITE_FLP_TRIMS=true`:
 * the editor's Trims section is hidden and a pattern drapes without its
 * trims (they stay stored, so turning it back on brings them back).
 */
export const TRIMS = import.meta.env.VITE_FLP_TRIMS === 'true'

/**
 * Pattern build (2D-to-3D roadmap steps 2–4): draw a new piece with a pen
 * tool, sew any edge to another (or to a chain of edges, with ease), and
 * place pieces on the body before the drape. Off unless
 * `VITE_FLP_PATTERN_BUILD=true`: the editor's Build section isn't loaded.
 * Patterns made with it (a chained or eased seam) still load and drape
 * without the flag.
 */
export const PATTERN_BUILD = import.meta.env.VITE_FLP_PATTERN_BUILD === 'true'

/**
 * Pattern import (2D-to-3D Phase C): bring a sewing pattern in from a DXF
 * (AAMA/ASTM) or SVG file, confirm each piece's role and the suggested
 * seams, and drape it. Off unless `VITE_FLP_PATTERN_IMPORT=true`: Pattern
 * build's "Import pattern" isn't shown and the readers aren't loaded. A
 * pattern made by an import is an ordinary pattern and drapes without it.
 */
export const PATTERN_IMPORT = import.meta.env.VITE_FLP_PATTERN_IMPORT === 'true'

/**
 * Paper capture (2D-to-3D plan, phase B): in Draw a garment, "Use a photo"
 * of a sketch drawn on paper (best on the printable sheet, whose corner
 * markers fix scale and angle) traces its outline onto the figure, all in
 * the browser with no AI. Off unless `VITE_FLP_PAPER_CAPTURE=true`: only
 * the entry points (the photo button and the sheet's download) are gated.
 * A sketch made from a photo is an ordinary sketch and opens without it.
 */
export const PAPER_CAPTURE = import.meta.env.VITE_FLP_PAPER_CAPTURE === 'true'
