import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Scene, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'

import { thumbnailFrontView, DRAFT_STILL } from './draft-thumbnail-capture'
import { presentationView } from './fit-camera'
import { presentedBounds, presentedOutline, UNFRAMED } from './presented-bounds'
import { FIGURE_STILL_KNEE } from './studio-camera'

/** A garment-shaped box, lit as the garment is. */
function garment({ width = 0.5, height = 1, depth = 0.3, y = 0.9 } = {}) {
  const mesh = new Mesh(new BoxGeometry(width, height, depth), new MeshStandardMaterial())
  mesh.position.y = y
  return mesh
}

/** The stage's own meshes: the click catcher under the floor and a floor shadow. */
function stageMeshes() {
  const catcher = new Mesh(new PlaneGeometry(20, 20), new MeshBasicMaterial({ transparent: true, opacity: 0 }))
  catcher.rotation.x = -Math.PI / 2
  const shadow = new Mesh(new PlaneGeometry(1.1, 0.5), new MeshBasicMaterial())
  return [catcher, shadow]
}

describe('what a presentation frames', () => {
  it('is the garment, not the floor, its shadow or anything hidden', () => {
    const scene = new Scene()
    const hidden = garment({ width: 5 })
    hidden.visible = false
    scene.add(garment(), hidden, ...stageMeshes())
    const box = presentedBounds({ root: scene })!
    expect(box.min[0]).toBeCloseTo(-0.25)
    expect(box.max[0]).toBeCloseTo(0.25)
    expect(box.min[1]).toBeCloseTo(0.4)
    expect(box.max[1]).toBeCloseTo(1.4)
  })

  it('places an instanced mesh by its instances, not its shared geometry at the origin', () => {
    // The trims' topstitching: a unit cube drawn as millimetre dashes on the cloth.
    const scene = new Scene()
    const dashes = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial(), 2)
    dashes.setMatrixAt(0, new Matrix4().compose(new Vector3(0.1, 1.2, 0.15), new Quaternion(), new Vector3(0.003, 0.001, 0.001)))
    dashes.setMatrixAt(1, new Matrix4().compose(new Vector3(-0.1, 1.0, 0.15), new Quaternion(), new Vector3(0.003, 0.001, 0.001)))
    scene.add(garment(), dashes)
    const box = presentedBounds({ root: scene })!
    expect(box.min[1]).toBeCloseTo(0.4)
    expect(box.max[1]).toBeCloseTo(1.4)
    expect(box.min[0]).toBeCloseTo(-0.25)
    expect(box.max[0]).toBeCloseTo(0.25)
    expect(box.max[2]).toBeCloseTo(0.15)
  })

  it('leaves out helpers marked unframed, and all under them', () => {
    const scene = new Scene()
    const helper = new Group()
    helper.userData[UNFRAMED] = true
    const speck = garment({ width: 0.0001, height: 0.0001, depth: 0.0001, y: 0 })
    helper.add(speck)
    scene.add(garment(), helper)
    const box = presentedBounds({ root: scene })!
    expect(box.min[1]).toBeCloseTo(0.4)
  })

  it('is nothing before the garment has drawn', () => {
    const scene = new Scene()
    scene.add(...stageMeshes())
    expect(presentedBounds({ root: scene })).toBeNull()
  })

  it('is the figure from its head to about its knees, round what it wears', () => {
    const scene = new Scene()
    const figure = new Group()
    figure.name = 'avatar-root'
    figure.add(garment({ width: 0.45, height: 1.8, y: 0.9 }))
    const worn = new Group()
    worn.name = 'avatar-garment'
    worn.add(garment({ width: 0.6, height: 0.6, y: 1.25 }))
    scene.add(figure, worn, ...stageMeshes())
    const box = presentedBounds({ root: scene })!
    expect(box.max[1]).toBeCloseTo(1.8)
    expect(box.min[1]).toBeCloseTo(1.8 * FIGURE_STILL_KNEE)
    expect(box.max[0]).toBeCloseTo(0.3)
  })

  it('frames the My Studio card from the same measure', () => {
    const scene = new Scene()
    scene.add(garment({ height: 1.3, y: 0.75 }), ...stageMeshes())
    const box = presentedBounds({ root: scene })!
    const view = presentationView({ box, preset: 'front', aspect: DRAFT_STILL.width / DRAFT_STILL.height })
    expect(thumbnailFrontView({ scene, framing: 'figure' })).toEqual({ seat: view.position, target: view.target })
  })
})

describe('presentedOutline: points on what a phone stage frames', () => {
  it('reaches every edge of the garment, leaves out the stage, hidden and unframed meshes, and is thinned', () => {
    const scene = new Scene()
    const hidden = garment({ width: 5 })
    hidden.visible = false
    const helper = new Group()
    helper.userData[UNFRAMED] = true
    helper.add(garment({ width: 3, y: 0 }))
    // A dense garment: many more vertices than the outline keeps.
    const dense = new Mesh(new BoxGeometry(0.5, 1, 0.3, 60, 60, 60), new MeshStandardMaterial())
    dense.position.y = 0.9
    scene.add(dense, hidden, helper, ...stageMeshes())
    const outline = presentedOutline({ root: scene })!
    const box = presentedBounds({ root: scene })!

    expect(outline.length).toBeLessThan(dense.geometry.getAttribute('position').count / 4)
    for (const axis of [0, 1, 2]) {
      expect(Math.min(...outline.map((point) => point[axis]!))).toBeCloseTo(box.min[axis]!)
      expect(Math.max(...outline.map((point) => point[axis]!))).toBeCloseTo(box.max[axis]!)
    }
  })

  it('places an instanced mesh by its instances', () => {
    const scene = new Scene()
    const dashes = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial(), 1)
    dashes.setMatrixAt(0, new Matrix4().compose(new Vector3(0, 1.2, 0.15), new Quaternion(), new Vector3(0.003, 0.001, 0.001)))
    scene.add(garment(), dashes)
    const outline = presentedOutline({ root: scene })!
    expect(Math.max(...outline.map((point) => Math.abs(point[0])))).toBeCloseTo(0.25)
    expect(Math.max(...outline.map((point) => point[2]))).toBeCloseTo(0.15)
  })

  it('is null with nothing to frame', () => {
    const scene = new Scene()
    scene.add(...stageMeshes())
    expect(presentedOutline({ root: scene })).toBeNull()
  })
})
