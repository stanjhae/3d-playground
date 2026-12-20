import { BackSide, type Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D } from 'three'

/**
 * Sheer cloth (chiffon, organza) shows what is behind it: the body, and
 * softly the far side of the garment (client, 17 Dec: chiffon should be
 * semi-transparent; until then only the body showed, and a garment on its
 * own looked like paler cloth). Blending every fold showed the crumpled
 * armhole through the tee's front (expert audit P1-5), so it is held to two
 * layers: the nearest inside and the nearest outside in front of it.
 *
 * Each sheer piece gets a depth-only twin, drawn once the opaque scene (the
 * body, the stage) is down, that writes the depth of the cloth's nearest
 * inside (its back faces). three.js then draws a see-through double-sided
 * material in two passes, inside first: every inside behind the nearest
 * fails the depth test, and so does every outside behind that, and what is
 * left blends in the right order.
 *
 * The twins hang off the scene, not the garment, so nothing that walks a
 * garment (overrides, the fit map, exports) meets them; each follows its
 * piece's geometry, place and visibility as it is drawn.
 */

const DEPTH_ONLY = new MeshBasicMaterial({
  colorWrite: false,
  side: BackSide,
  // A hair back (about half a millimetre): a model built with an inner shell
  // has its inside lying on its outside, and the two must not fight.
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 200,
})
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
