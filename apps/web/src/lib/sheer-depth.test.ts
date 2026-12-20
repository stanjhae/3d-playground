import { BackSide, BoxGeometry, type BufferGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Raycaster, Scene, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { applyDesignOverrides } from './apply-overrides'
import { isSheerMesh, removeSheerDepth, syncSheerDepth } from './sheer-depth'

function garment({ mapId }: { mapId: string }) {
  const scene = new Scene()
  const root = new Group()
  const body = new Mesh<BufferGeometry, MeshStandardMaterial>(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
  body.name = 'body'
  root.add(body)
  scene.add(root)
  applyDesignOverrides({ root, overrides: [{ meshName: 'body', mapId }] })
  return { scene, root, body }
}

const twinsIn = ({ scene }: { scene: Scene }) => scene.children.filter((child) => child.userData.sheerDepth === true) as Mesh[]

describe('sheer cloth shows the body and the garment’s far side, and no fold behind those (expert audit P1-5; client, 17 Dec)', () => {
  test('a sheer piece gets a depth-only twin in the scene, outside the garment', () => {
    const { scene, root, body } = garment({ mapId: 'chiffon-gauze' })
    expect(isSheerMesh({ mesh: body })).toBe(true)

    syncSheerDepth({ meshes: [body], scene })
    const [twin] = twinsIn({ scene })

    expect(twin).toBeDefined()
    expect(root.getObjectByProperty('name', twin!.name)).toBeUndefined()
    // Drawn after the opaque scene, writing depth and no colour.
    expect(twin!.renderOrder).toBeGreaterThan(0)
    expect(Array.isArray(twin!.material)).toBe(false)
    expect((twin!.material as MeshStandardMaterial).colorWrite).toBe(false)
    expect((twin!.material as MeshStandardMaterial).depthWrite).toBe(true)
    expect(twin!.userData.printable).toBe(false)
    // The nearest inside only: the far side then shows through the near one (client, 17 Dec), and nothing behind it.
    expect((twin!.material as MeshStandardMaterial).side).toBe(BackSide)

    // Syncing again adds no second twin.
    syncSheerDepth({ meshes: [body], scene })
    expect(twinsIn({ scene })).toHaveLength(1)
  })

  test('the twin follows its piece: geometry, place and visibility; it is never hit', () => {
    const { scene, root, body } = garment({ mapId: 'chiffon-gauze' })
    syncSheerDepth({ meshes: [body], scene })
    const [twin] = twinsIn({ scene })

    body.geometry = new PlaneGeometry(2, 2)
    expect(twin!.geometry).toBe(body.geometry)

    root.position.set(0, 1, 0)
    scene.updateMatrixWorld(true)
    twin!.onBeforeRender(undefined as never, scene, undefined as never, twin!.geometry, twin!.material as never, null as never)
    expect(new Vector3().setFromMatrixPosition(twin!.matrixWorld).y).toBe(1)

    expect(twin!.visible).toBe(true)
    root.visible = false
    expect(twin!.visible).toBe(false)
    root.visible = true
    root.removeFromParent()
    expect(twin!.visible).toBe(false)

    const hits: unknown[] = []
    twin!.raycast(new Raycaster(), hits as never)
    expect(hits).toHaveLength(0)
  })

  test('opaque cloth has none, and changing to it or unmounting takes the twin away', () => {
    const sheer = garment({ mapId: 'chiffon-gauze' })
    syncSheerDepth({ meshes: [sheer.body], scene: sheer.scene })
    expect(twinsIn(sheer)).toHaveLength(1)

    applyDesignOverrides({ root: sheer.root, overrides: [{ meshName: 'body', mapId: 'denim-twill' }] })
    syncSheerDepth({ meshes: [sheer.body], scene: sheer.scene })
    expect(twinsIn(sheer)).toHaveLength(0)

    const again = garment({ mapId: 'organza-net' })
    syncSheerDepth({ meshes: [again.body], scene: again.scene })
    expect(twinsIn(again)).toHaveLength(1)
    removeSheerDepth({ meshes: [again.body] })
    expect(twinsIn(again)).toHaveLength(0)
  })
})
