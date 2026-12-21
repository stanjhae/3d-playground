/**
 * Pattern: the Workflow 1 editor, on every garment with a pattern template.
 * It was a beta behind `VITE_PATTERN_BETA` from 18 Nov; on 4 Dec the owner
 * made it a regular feature and the flag went (docs/decisions.md).
 */

/**
 * How a template's pattern pieces compare with the garment's own baked
 * model, since turning Pattern on replaces the model with cloth sewn from
 * the pieces:
 * - `matches`: the same garment (the tee, and models baked from their recipe).
 * - `simplified`: the same kind of garment cut from simpler blocks, so the
 *   switch says so before it rebuilds.
 * - `differs`: a different garment (the beta audit's halter gown became a
 *   loose A-line), so the switch is hidden.
 */
export type PatternFit = 'matches' | 'simplified' | 'differs'

/**
 * Garment template versions with a pattern template, as `id@version`, and
 * how their pieces compare with the model. Kept here, light, for the switch;
 * `templates.test.ts` checks the keys match the templates themselves, and
 * `pattern-fit.test.ts` measures the fits against the models' bounds.
 */
export const PATTERN_TEMPLATE_FIT: Readonly<Record<string, PatternFit>> = {
  'tee-crew-short@4': 'matches',
  'tee-crew-short@5': 'matches',
  'tee-crew-short@6': 'matches',
  'tee-crew-short@7': 'matches',
  'tee-crew-short@8': 'matches',
  'hoodie@1': 'simplified',
  'hoodie@2': 'simplified',
  'coat@1': 'simplified',
  // A zip jacket's own pieces (19 Dec), cut to the model's length and girth, but without the model's
  // hardware: its zip, drawcords and pockets go when the cloth replaces it, so the switch says so.
  'coat@2': 'simplified',
  // The model is a jacket to mid-thigh with nothing below; the pieces add full-length trousers.
  'suit@1': 'differs',
  // Its own pieces (20 Dec): jacket over shorts, without the top under it.
  'suit@2': 'simplified',
  'tailored@1': 'simplified',
  // Its own pieces (20 Dec): jacket over trousers, without the waistcoat, shirt and tie.
  'tailored@2': 'simplified',
  'mixed@1': 'simplified',
  'mixed@2': 'simplified',
  'slip@1': 'simplified',
  'slip@2': 'simplified',
  'overall@1': 'simplified',
  'overall@2': 'simplified',
  // The model is a fitted halter column; the pieces are a round-necked A-line twice its girth at the hem.
  'gown@1': 'differs',
  'gown@2': 'differs',
  // Baked from their own recipes (scripts/bake-pattern-glb.mjs).
  'vest@1': 'matches',
  'crop@1': 'matches',
  'bomber@1': 'matches',
  'trucker@1': 'matches',
  'dress@1': 'matches',
  'trousers@1': 'matches',
  'trousers@2': 'matches',
}

export const PATTERN_TEMPLATE_VERSIONS: readonly string[] = Object.keys(PATTERN_TEMPLATE_FIT)

/** How a template's pieces compare with its model; null when it has no pattern. */
export function patternFit({ template }: { template: { id: string; version: number } }): PatternFit | null {
  return PATTERN_TEMPLATE_FIT[`${template.id}@${template.version}`] ?? null
}

/**
 * Whether the switch shows. A design already in Pattern mode keeps it,
 * whatever the fit, so it can always leave.
 */
export function patternAvailable({ template, inPattern = false }: { template: { id: string; version: number }; inPattern?: boolean }) {
  const fit = patternFit({ template })
  return fit !== null && (fit !== 'differs' || inPattern)
}
