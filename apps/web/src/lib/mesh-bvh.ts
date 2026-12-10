import type { BufferGeometry, Intersection, Mesh, Raycaster } from 'three'
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh'

/**
 * Faster picking on the garment: a bounding-volume tree over its triangles
 * instead of testing every one on each pointer move. The tree is built on
 * the first raycast after a mesh gets new geometry (a reshape, a refit, a
 * new drape), and again if its positions are rewritten in place, so a
 * drag over the cloth never sees a stale shape.
 */

/** Below this many triangles, testing each one is as fast as building a tree. */
const MIN_TRIANGLES = 1500

type Built = { tree: MeshBVH; version: number }

const built = new WeakMap<BufferGeometry, Built>()

function triangleCount(geometry: BufferGeometry) {
  const index = geometry.getIndex()
  return (index ? index.count : geometry.getAttribute('position').count) / 3
}

function treeFor(geometry: BufferGeometry): MeshBVH | null {
  const position = geometry.getAttribute('position')

  if (!position || geometry.morphAttributes.position || triangleCount(geometry) < MIN_TRIANGLES) {
    return null
  }

  const version = 'version' in position ? position.version : 0
  const cached = built.get(geometry)

  if (cached && cached.version === version) {
    return cached.tree
  }

  // Indirect: leaves the geometry's index as it is (shared with clones and
  // read elsewhere in triangle order).
  // (Supported since 0.6; missing from 0.8.3's typings.)
  const tree = new MeshBVH(geometry, { indirect: true } as ConstructorParameters<typeof MeshBVH>[1])
  built.set(geometry, { tree, version })
  return tree
}

const accelerated = new WeakSet<Mesh>()

/**
 * Give `mesh` the accelerated raycast. A plain `Mesh` only: skinned and
 * instanced meshes keep their own. Giving it twice changes nothing.
 */
export function accelerateRaycast({ mesh }: { mesh: Mesh }) {
  if ((mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh || (mesh as { isInstancedMesh?: boolean }).isInstancedMesh || accelerated.has(mesh)) {
    return
  }

  accelerated.add(mesh)
  const plain = mesh.raycast

  mesh.raycast = function raycast(this: Mesh, raycaster: Raycaster, intersects: Intersection[]) {
    const tree = treeFor(this.geometry)

    if (!tree) {
      plain.call(this, raycaster, intersects)
      return
    }

    // `acceleratedRaycast` reads the tree from `geometry.boundsTree`.
    ;(this.geometry as BufferGeometry & { boundsTree?: MeshBVH }).boundsTree = tree
    acceleratedRaycast.call(this, raycaster, intersects)
  }
}
