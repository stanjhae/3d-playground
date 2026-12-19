/**
 * The hero's interactive demo (the tee, its pad, graphics and the sketch
 * carried into the studio): off unless `VITE_FLP_LANDING_DEMO=true`, where
 * the trailer and the showcase take its place (client review, 19 Dec: the
 * demo misrepresented the product). Kept in code, and its specs run with
 * the flag on.
 *
 * Read here until `LANDING_DEMO` lands in `src/lib/studio-flags.ts` (owned
 * by another session this round); then import it from there instead.
 */
export const LANDING_DEMO = import.meta.env.VITE_FLP_LANDING_DEMO === 'true'
