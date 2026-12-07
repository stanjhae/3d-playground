/**
 * Which studio drew a published picture (refresh published pictures).
 *
 * Every picture a publish uploads records `STILL_RENDERER_VERSION`, the
 * version of the studio's look that drew it (stage, figure, framing). When
 * a change makes the same saved design photograph differently, bump it: the
 * owner of any publication with older pictures is offered "Refresh
 * pictures", which re-draws them over the same version without touching the
 * design, its votes, its link or its published date.
 *
 * Pictures stored before this was recorded have no version (`null`) and
 * count as the oldest, so every publication made before it is offered the
 * refresh once.
 *
 * Versions:
 * 1. Everything before it was recorded (stored as `null`).
 * 2. Stylised figures and a stage that frames the whole garment, sleeves
 *    included (#491, #507).
 *
 * Shared by the studio (`CloudPublish.tsx`) and the API (`publication.ts`),
 * so it imports nothing.
 */
export const STILL_RENDERER_VERSION = 2

/** A recorded still version: a whole number the database accepts. */
export function isStillVersion(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1000
}

/**
 * Whether a stored picture drawn by `stored` gives way to one drawn by
 * `incoming`. Only a strictly newer studio replaces a picture, so a
 * version's pictures stay write-once within one studio version: a republish
 * or a second refresh from the same studio keeps them, and an upload that
 * records no version (a tab opened before this) never replaces anything.
 */
export function stillSupersedes({ stored, incoming }: { stored: number | null; incoming: number | null }) {
  return incoming !== null && (stored ?? 0) < incoming
}

/**
 * Whether a publication's pictures were drawn by an older studio than
 * `current`: any one without a version, or with an older one. A publication
 * with no pictures has nothing to refresh.
 */
export function picturesOutdated({
  stillVersions,
  current = STILL_RENDERER_VERSION,
}: {
  /** The recorded version of each ready picture of the published version. */
  stillVersions: ReadonlyArray<number | null>
  current?: number
}) {
  return stillVersions.some((version) => (version ?? 0) < current)
}
