import type { GarmentTrims } from './trims/garment-trims.ts'

/**
 * Trims a new design starts with on a garment whose model is only its body
 * (11 Dec mockups): the bomber's front zip, which its model (a download,
 * colour stripped) no longer shows. They are ordinary trims
 * (`trims/garment-trims.ts`), so a designer can recolour, move or take any
 * of them off, and a garment without an entry starts with none, as before.
 *
 * Panel points are in each template's own print frames (the manifest's
 * `frame` per region: front x toward the wearer's left, y up), keyed by
 * template version, since a new version may lay its frames out anew.
 * `garment-start-trims.test.ts` measures them again: the bomber's zip runs
 * down the body's centre line from the hem to the collar's front edge.
 */
const START_TRIMS: Record<string, GarmentTrims> = {
  'bomber@1': {
    // Front frame 58.7 × 69.1 cm: the centre line at x 0.5028, the hem at y 0, the collar's front edge 60.2 cm up.
    fittings: [{ id: 'zip-1', kind: 'zip', panel: 'front', x: 0.5028, y: 0.4356, w: 602, color: '#5b6340' }],
  },
}

/** The trims a new design on this template version starts with, or none. */
export function garmentStartTrims({ template }: { template: { id: string; version: number } }): GarmentTrims | undefined {
  const trims = START_TRIMS[`${template.id}@${template.version}`]
  return trims ? structuredClone(trims) : undefined
}
