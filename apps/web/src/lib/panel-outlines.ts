/**
 * Every side's outline for each model-based template, by `id@version`:
 * the model it was traced from (and the start of its SHA-256), and per
 * render panel one or more polygons in panel space (x across, y up), each
 * as text that `outlinePoints` reads back. Written by
 * `scripts/build-front-outlines.mjs` to `public/panel-outlines.json` and
 * fetched only when a sheet needs it (`sheet-overlays.ts`), so it stays out
 * of the JS bundle.
 */
export type PanelOutlines = Readonly<
  Record<string, { model: string; sha256: string; panels: Readonly<Record<string, readonly string[]>> }>
>

/** Steps from 0 to 1 that a stored coordinate is rounded to. */
const STEPS = 90

/**
 * One stored polygon as flat [x0, y0, x1, y1, …]: one character per
 * coordinate, its code from 35 up, with the backslash (92) skipped.
 */
export function outlinePoints(encoded: string): number[] {
  return Array.from(encoded, (character) => {
    const code = character.charCodeAt(0)
    return (code - 35 - (code > 92 ? 1 : 0)) / STEPS
  })
}

let loading: Promise<PanelOutlines | null> | null = null

/** The stored outlines, fetched once; null when they can't be had (offline). */
export function loadPanelOutlines(): Promise<PanelOutlines | null> {
  loading ??= fetch('/panel-outlines.json')
    .then((response) => (response.ok ? (response.json() as Promise<PanelOutlines>) : null))
    .catch(() => null)
    .then((outlines) => {
      // A miss is tried again next time.
      if (!outlines) loading = null
      return outlines
    })

  return loading
}
