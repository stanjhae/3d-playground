import type { GarmentTrims } from './trims/garment-trims.ts'

/**
 * Trims a new design starts with on a garment whose model is only its body
 * (11 Dec mockups): the bomber's front zip and the trucker's buttons, which
 * their models (downloads, colour stripped) no longer show. They are ordinary trims
 * (`trims/garment-trims.ts`), so a designer can recolour, move or take any
 * of them off, and a garment without an entry starts with none, as before.
 *
 * Panel points are in each template's own print frames (the manifest's
 * `frame` per region: front x toward the wearer's left, y up), keyed by
 * template version, since a new version may lay its frames out anew.
 * `garment-start-trims.test.ts` measures them again: the bomber's zip runs
 * down the body's centre line from the hem to the collar's front edge; the
 * trucker's buttons down it from the collar's V to the hem.
 */
const START_TRIMS: Record<string, GarmentTrims> = {
  'bomber@1': {
    // Front frame 58.7 × 69.1 cm: the centre line at x 0.5028, the hem at y 0, the collar's front edge 60.2 cm up.
    fittings: [{ id: 'zip-1', kind: 'zip', panel: 'front', x: 0.5028, y: 0.4356, w: 602, color: '#5b6340' }],
  },
  // Front frame 65.5 × 74.0 cm: the centre line at x 0.5025, the hem at y 0, the collar's V 67.5 cm up.
  // The download's buttons were painted on; its collar and flap chest pockets are its own cloth.
  'trucker@1': {
    buttons: [0.8503, 0.6935, 0.5367, 0.3799, 0.2231, 0.0663].map((y, k) => ({ id: `button-${k + 1}`, panel: 'front', x: 0.5025, y, size: 16, color: '#a0643a' as const })),
  },
}

/** The trims a new design on this template version starts with, or none. */
export function garmentStartTrims({ template }: { template: { id: string; version: number } }): GarmentTrims | undefined {
  const trims = START_TRIMS[`${template.id}@${template.version}`]
  return trims ? structuredClone(trims) : undefined
}
