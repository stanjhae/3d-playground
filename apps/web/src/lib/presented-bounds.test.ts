import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Scene } from 'three'
import { describe, expect, it } from 'vitest'

import { thumbnailFrontView, DRAFT_STILL } from './draft-thumbnail-capture'
import { presentationView } from './fit-camera'
import { presentedBounds } from './presented-bounds'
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
