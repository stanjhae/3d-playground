import type { Mesh } from 'three'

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
