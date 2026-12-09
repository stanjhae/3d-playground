import type { BaseFabricId } from '../fabrics.ts'
import type { PatternFabric } from '../pattern/pattern-document.ts'
import type { DrapeHints } from './u3m.ts'

/**
 * An imported fabric's drape (`DrapeHints`, from its U3M) as the closest of
 * the studio's own cloths (`FABRICS` in `build-cloth.ts`). The solver's
 * compliances are tuned by eye, not measured, so there is no honest way to
 * turn a lab's g/m² or a Browzwear bend into them: this picks the nearest
 * *kind* of cloth, and the studio calls it "approximate drape".
 *
 * The calibration table below is each cloth's typical trade numbers, not a
 * fit to the solver: weight in g/m² and thickness in mm from common
 * fabric references (a 12 oz denim is ~400 g/m², a chiffon ~50), and a
 * bend band (0 limp … 4 stiff) read from how `FABRICS` drapes on the body.
 * Browzwear's bend (≈ dyn·cm) and stretch (≈ g/cm) are banded by the
 * thresholds in `BEND_BANDS` and `KNIT_STRETCH_BELOW`, from Browzwear's
 * own library ranges (a chiffon bends at a few units, a canvas at
 * hundreds); they sort, they don't measure. The importer doesn't read
 * vendor sections today (U3M 1.1 allows it only with the vendor's
 * agreement), so this measured path waits for one.
 */
type Profile = { weightGsm: number; thicknessMm: number; bendBand: number; knit: boolean }

export const DRAPE_CALIBRATION: Readonly<Record<PatternFabric, Profile>> = {
  chiffon: { weightGsm: 50, thicknessMm: 0.15, bendBand: 0, knit: false },
  organza: { weightGsm: 45, thicknessMm: 0.15, bendBand: 2, knit: false },
  satin: { weightGsm: 110, thicknessMm: 0.25, bendBand: 1, knit: false },
  crepe: { weightGsm: 150, thicknessMm: 0.35, bendBand: 1, knit: false },
  woven: { weightGsm: 140, thicknessMm: 0.3, bendBand: 2, knit: false },
  jersey: { weightGsm: 180, thicknessMm: 0.6, bendBand: 1, knit: true },
  linen: { weightGsm: 180, thicknessMm: 0.4, bendBand: 2, knit: false },
  wool: { weightGsm: 280, thicknessMm: 0.9, bendBand: 2, knit: false },
  fleece: { weightGsm: 300, thicknessMm: 2, bendBand: 2, knit: true },
  velvet: { weightGsm: 320, thicknessMm: 1.5, bendBand: 1, knit: false },
  corduroy: { weightGsm: 330, thicknessMm: 1.2, bendBand: 3, knit: false },
  denim: { weightGsm: 400, thicknessMm: 0.8, bendBand: 3, knit: false },
  tweed: { weightGsm: 420, thicknessMm: 1.5, bendBand: 3, knit: false },
  canvas: { weightGsm: 450, thicknessMm: 0.9, bendBand: 4, knit: false },
  firm: { weightGsm: 700, thicknessMm: 1.2, bendBand: 4, knit: false },
}

/** Upper bounds of Browzwear bend for bands 0–3; anything above is band 4. */
export const BEND_BANDS = [5, 30, 150, 600] as const

/** Browzwear stretch (mean of length and width) below this reads as a knit. */
export const KNIT_STRETCH_BELOW = 100

/**
 * How much each clue counts. Weight is the surest (every U3M with physics
 * has it), so it leads; thickness and bend refine; knit or woven breaks
 * ties between, say, a jersey and a linen of the same weight.
 */
const WEIGHTS = { weight: 1, thickness: 0.5, bend: 0.45, knit: 0.6 } as const

/** A drape with nothing to go on: the studio's own default cloth (a piece without `fabric`). */
export const DEFAULT_DRAPE: PatternFabric = 'jersey'

export function bendBand({ bend }: { bend: number }) {
  const index = BEND_BANDS.findIndex((limit) => bend < limit)
  return index < 0 ? BEND_BANDS.length : index
}

export type DrapeMatch = {
  drape: PatternFabric
  /** What it rests on: measured stiffness, declared weight or thickness, or nothing (the default). */
  basis: 'measured' | 'weight' | 'default'
}

export function closestPatternFabric({ hints }: { hints: DrapeHints }): DrapeMatch {
  const knit = hints.knit ?? (hints.stretch !== undefined ? hints.stretch < KNIT_STRETCH_BELOW : undefined)
  const band = hints.bend !== undefined ? bendBand({ bend: hints.bend }) : undefined

  if (hints.weightGsm === undefined && hints.thicknessMm === undefined && band === undefined && knit === undefined) {
    return { drape: DEFAULT_DRAPE, basis: 'default' }
  }

  let best: { drape: PatternFabric; score: number } | null = null

  for (const [drape, profile] of Object.entries(DRAPE_CALIBRATION) as [PatternFabric, Profile][]) {
    let score = 0

    // Ratios, not differences: 50 against 100 g/m² is as far apart as 200 against 400.
    if (hints.weightGsm !== undefined) score += WEIGHTS.weight * Math.abs(Math.log(hints.weightGsm / profile.weightGsm))
    if (hints.thicknessMm !== undefined) score += WEIGHTS.thickness * Math.abs(Math.log(hints.thicknessMm / profile.thicknessMm))
    if (band !== undefined) score += WEIGHTS.bend * Math.abs(band - profile.bendBand)
    if (knit !== undefined && knit !== profile.knit) score += WEIGHTS.knit

    // Ties keep the table's order, so the result never depends on luck.
    if (!best || score < best.score) {
      best = { drape, score }
    }
  }

  return { drape: best!.drape, basis: band !== undefined || hints.stretch !== undefined ? 'measured' : hints.weightGsm !== undefined || hints.thicknessMm !== undefined ? 'weight' : 'default' }
}

/**
 * The base preset that looks most like a drape: what `base.fabric` holds
 * beside an imported fabric, so anything that can't draw the import (an
 * older path, a map that failed to load) draws its nearest cloth instead.
 * The inverse of `drapeFabricFor`, choosing one look per drape.
 */
export const FALLBACK_PRESET: Readonly<Record<PatternFabric, BaseFabricId>> = {
  jersey: 'jersey',
  woven: 'cotton',
  fleece: 'wool',
  denim: 'denim',
  satin: 'satin',
  firm: 'leather',
  linen: 'linen',
  chiffon: 'chiffon',
  canvas: 'canvas',
  wool: 'wool',
  velvet: 'velvet',
  corduroy: 'corduroy',
  tweed: 'tweed',
  organza: 'organza',
  crepe: 'crepe',
}

export function fallbackPresetFor({ drape }: { drape: PatternFabric }): BaseFabricId {
  return FALLBACK_PRESET[drape]
}
