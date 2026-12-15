import type { GarmentTrims } from './trims/garment-trims.ts'

/**
 * Trims a new design starts with on a garment whose model is only its body
 * (the jackets baked from their recipes, 11 Dec mockups): the bomber's rib
 * collar and front zip; the trucker's pointed collar, button front, flap
 * chest pockets and waistband tabs. They are ordinary trims (`trims/garment-trims.ts`),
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
  // Front frame 775 × 724 mm: yoke seam at y 497, waistband 87 to 142, centre front at x 377.
  'trucker@1': {
    collar: { style: 'shirt', height: 70 },
    pockets: [
      // Pleated chest pockets on the side panels, their flaps buttoned, tops at the yoke seam.
      { id: 'pocket-1', panel: 'front', x: 0.2787, y: 0.5967, w: 110, h: 120, sewn: ['right', 'bottom', 'left'], flap: { h: 50, button: true }, pleat: true },
      { id: 'pocket-2', panel: 'front', x: 0.7213, y: 0.5967, w: 110, h: 120, sewn: ['right', 'bottom', 'left'], flap: { h: 50, button: true }, pleat: true },
      // The waistband's adjuster tabs, near each side seam.
      { id: 'pocket-3', panel: 'front', x: 0.2039, y: 0.1581, w: 50, h: 24, sewn: ['top', 'right', 'bottom', 'left'], style: 'label' },
      { id: 'pocket-4', panel: 'front', x: 0.7961, y: 0.1581, w: 50, h: 24, sewn: ['top', 'right', 'bottom', 'left'], style: 'label' },
    ],
    buttons: [
      // Down the centre front, the last on the waistband.
      ...[0.7417, 0.645, 0.5483, 0.4517, 0.3412, 0.1581].map((y, k) => ({ id: `button-${k + 1}`, panel: 'front', x: 0.5, y, size: 16, color: '#a0643a' as const })),
      { id: 'button-7', panel: 'front', x: 0.2039, y: 0.1581, size: 12, color: '#a0643a' },
      { id: 'button-8', panel: 'front', x: 0.7961, y: 0.1581, size: 12, color: '#a0643a' },
    ],
  },
}

/** The trims a new design on this template version starts with, or none. */
export function garmentStartTrims({ template }: { template: { id: string; version: number } }): GarmentTrims | undefined {
  const trims = START_TRIMS[`${template.id}@${template.version}`]
  return trims ? structuredClone(trims) : undefined
}
