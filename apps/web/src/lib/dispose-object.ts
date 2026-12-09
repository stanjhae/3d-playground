import { type Object3D, Mesh } from 'three'

/**
 * Free the geometry and materials of every mesh under `root`. Only for
 * objects this code built and owns: a loaded model's shared geometry is
 * the loader's.
 */
export function disposeObjectTree({ root }: { root: Object3D }) {
  root.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose()

      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        material.dispose()
      }
    }
  })
}
