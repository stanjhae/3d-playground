import type { Mesh, Object3D } from 'three'

/**
 * The studio's garment as it is drawn now (shaped, fitted, or draped in
 * Pattern mode), for the 3D model download. `SeatedForm` sets it while it
 * is the studio's own garment; the export reads it and copies what it needs.
 */
let current: readonly Mesh[] | null = null

export function setStudioGarment({ meshes }: { meshes: readonly Mesh[] }) {
  current = meshes
}

/** Only the form that set it can clear it, so a garment swap can't blank its successor. */
export function clearStudioGarment({ meshes }: { meshes: readonly Mesh[] }) {
  if (current === meshes) {
    current = null
  }
}

export function getStudioGarment() {
  return current
}

/**
 * The trims dressed on the studio's garment: Pattern mode's on the drape
 * (`PatternTrims`: buttons, topstitching, pocket lips and the collar) or
 * trims anywhere on a ready-made one (`GarmentTrims`). They sit beside the garment's
 * meshes, not in them, so the model download asks for them separately.
 */
let trims: Object3D | null = null

export function setStudioTrims({ root }: { root: Object3D }) {
  trims = root
}

/** As with the garment: only the trims that set it can clear it. */
export function clearStudioTrims({ root }: { root: Object3D }) {
  if (trims === root) {
    trims = null
  }
}

export function getStudioTrims() {
  return trims
}
