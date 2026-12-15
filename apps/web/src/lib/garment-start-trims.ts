import type { GarmentTrims } from './trims/garment-trims.ts'

/**
 * Trims a new design starts with on a garment whose model is only its body
 * (the jackets baked from their recipes, 11 Dec mockups): the bomber's rib
 * collar and front zip. They are ordinary trims (`trims/garment-trims.ts`),
 * so a designer can recolour, move or take any of them off, and a garment
 * without an entry starts with none, as before.
 *
 * Panel points are in each template's own print frames (`pattern/templates.ts`,
 * the stored frame: front x toward the wearer's left, y up), keyed by template
 * version, since a new version may lay its frames out anew.
 * `garment-start-trims.test.ts` measures them again from the pattern: the zip
 * runs from the neckline to the hem band's foot down the centre front.
 */
const START_TRIMS: Record<string, GarmentTrims> = {
  'bomber@1': {
    fittings: [{ id: 'zip-1', kind: 'zip', panel: 'front', x: 0.5, y: 0.4505, w: 490, color: '#5b6340' }],
    collar: { style: 'rib', height: 45 },
  },
}

/** The trims a new design on this template version starts with, or none. */
export function garmentStartTrims({ template }: { template: { id: string; version: number } }): GarmentTrims | undefined {
  const trims = START_TRIMS[`${template.id}@${template.version}`]
  return trims ? structuredClone(trims) : undefined
}
