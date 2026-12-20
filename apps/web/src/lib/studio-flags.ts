/**
 * Build-time switches for studio work landing before the 1 Dec alpha
 * (`docs/release.md`). Each guards an entry point only; values are settled
 * before a candidate is tagged.
 */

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

/**
 * The studio layout of the client feedback round (11 Dec, Phase 3): a
 * portrait phone's bottom bar holds every tool in design order and scrolls
 * sideways, its tool panel rests at about 42% of the screen, and from 768 px
 * (a tablet, a phone on its side) the studio takes the wide layout: rail and
 * panel at the left, garment at the right. On unless
 * `VITE_FLP_STUDIO_LAYOUT=false`, which brings back the old phone bar
 * (Colour, four tools and More) and the single split at 1024 px.
 */
export const STUDIO_LAYOUT = import.meta.env.VITE_FLP_STUDIO_LAYOUT !== 'false'

/**
 * "Draw a garment" (`VITE_FLP_SKETCH`), for what only names it (the
 * landing's studio strip). Its own entry points read the flag inline, so a
 * build without it drops the chunk.
 */
export const SKETCH = import.meta.env.VITE_FLP_SKETCH === 'true'

/**
 * The landing's Live Demo (the hero you can draw on, client review 17 Dec):
 * off unless `VITE_FLP_LANDING_DEMO=true`, and off on beta. Without it the
 * landing leads with the trailer, the best garments and "In the studio".
 * Only the demo's entry point is gated; its code stays for when it returns.
 * The demo specs run only with it on (`e2e/helpers.ts`, `LANDING_DEMO`).
 */
export const LANDING_DEMO = import.meta.env.VITE_FLP_LANDING_DEMO === 'true'

/**
 * A Pattern design worn by the figures, each with its own drape on that
 * figure's real body (client review, 19 Dec: "no avatar was displayed").
 * On unless `VITE_FLP_FIGURE_DRAPE=false`: the Avatar panel then says why
 * there is no figure (`try-on.ts`).
 */
export const FIGURE_DRAPE = import.meta.env.VITE_FLP_FIGURE_DRAPE !== 'false'

/**
 * The pattern editor's strain map (fit colours on the garment): a pro
 * tool, off unless `VITE_FLP_STRAIN_MAP=true`, and off on beta (client
 * review 17 Dec). Only its controls are gated; the fit data stays.
 */
export const STRAIN_MAP = import.meta.env.VITE_FLP_STRAIN_MAP === 'true'
