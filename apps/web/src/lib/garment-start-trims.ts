import type { GarmentTrims } from './trims/garment-trims.ts'

/**
 * Trims a new design starts with on a garment whose model is only its body
 * (11 Dec mockups): the bomber's front zip, which its model (a download,
 * colour stripped) no longer shows; the trucker's pointed collar, button
 * front, flap chest pockets and waistband tabs (baked from its recipe).
 * They are ordinary trims (`trims/garment-trims.ts`), so a designer can
 * recolour, move or take any of them off, and a garment without an entry
 * starts with none, as before.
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
