/**
 * A Pattern design worn by the figures, each with its own drape on that
 * figure's real body (client review, 19 Dec: "no avatar was displayed").
 * On unless `VITE_FLP_FIGURE_DRAPE=false`: the Avatar panel then says why
 * there is no figure (`try-on.ts`).
 *
 * Apart from `studio-flags.ts`: `try-on.ts` needs it, and that is also read
 * where the app's env isn't (the browser specs).
 */
export const FIGURE_DRAPE = import.meta.env?.VITE_FLP_FIGURE_DRAPE !== 'false'
