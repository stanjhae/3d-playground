import { DoubleSide, type Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D } from 'three'

/**
 * Sheer cloth (chiffon, organza) shows what is behind the garment, never
 * the garment's own inside (expert audit P1-5: chiffon showed the crumpled
 * armhole through the tee's front). Each sheer piece gets a depth-only twin,
 * drawn once the opaque scene (the body, the stage) is down; the sheer
 * cloth then blends only its nearest layer over them, since its own folds,
 * back panel and armholes behind that layer fail the depth test. Looking
 * into the neck still shows the inside of the back, as on opaque cloth.
 *
 * The twins hang off the scene, not the garment, so nothing that walks a
 * garment (overrides, the fit map, exports) meets them; each follows its
 * piece's geometry, place and visibility as it is drawn.
 */

const DEPTH_ONLY = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })
DEPTH_ONLY.name = 'sheer-depth'

const twins = new WeakMap<Mesh, Mesh>()

function materialsOf({ mesh }: { mesh: Mesh }): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material]
}

/** Whether a piece is drawn see-through cloth (`applyOverrideToMaterial`'s sheer branch). */
export function isSheerMesh({ mesh }: { mesh: Mesh }) {
  return materialsOf({ mesh }).some((material) => material instanceof MeshStandardMaterial && material.transparent && material.opacity < 1)
}

/** Shown when it and every parent up to a scene are visible; false once it leaves the scene. */
function shownInScene({ object }: { object: Object3D }) {
  let node: Object3D | null = object

  while (node) {
    if (!node.visible) {
      return false
    }

    if ((node as Object3D & { isScene?: boolean }).isScene) {
      return true
    }

    node = node.parent
  }

  return false
}

function makeTwin({ mesh }: { mesh: Mesh }) {
  const twin = new Mesh(mesh.geometry, DEPTH_ONLY)
  twin.name = `${mesh.name}:sheer-depth`
  // The piece's geometry as it is now (the try-on fit and shape swap it).
  Object.defineProperty(twin, 'geometry', { get: () => mesh.geometry, set: () => {}, configurable: true })
  Object.defineProperty(twin, 'visible', { get: () => shownInScene({ object: mesh }), set: () => {}, configurable: true })
  twin.matrixAutoUpdate = false
  twin.matrixWorldAutoUpdate = false
  twin.frustumCulled = false
  // After the opaque scene it stands in front of: the list sorts by this first.
  twin.renderOrder = 1
  twin.userData = { sheerDepth: true, printable: false }
  twin.raycast = () => {}
  twin.onBeforeRender = () => {
    twin.matrixWorld.copy(mesh.matrixWorld)
  }

  return twin
}

/** Gives each sheer piece in `meshes` its depth twin in `scene`, and takes it from the rest. */
export function syncSheerDepth({ meshes, scene }: { meshes: readonly Mesh[]; scene: Object3D }) {
  for (const mesh of meshes) {
    const twin = twins.get(mesh)

    if (!isSheerMesh({ mesh })) {
      twin?.removeFromParent()
      twins.delete(mesh)
      continue
    }

    if (!twin) {
      const made = makeTwin({ mesh })
      twins.set(mesh, made)
      scene.add(made)
    } else if (twin.parent !== scene) {
      scene.add(twin)
    }
  }
}

/** Takes every twin of `meshes` out of its scene (the garment is going). */
export function removeSheerDepth({ meshes }: { meshes: readonly Mesh[] }) {
  for (const mesh of meshes) {
    twins.get(mesh)?.removeFromParent()
    twins.delete(mesh)
  }
}
