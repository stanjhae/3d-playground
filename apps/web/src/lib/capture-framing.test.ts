import { Box3, Group, Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import { createProceduralAvatar, realGarmentSeat } from './avatar-geometry'
import { avatarMeasurementsFor } from './avatars'
import {
  CAMERA_PRESET_POSITIONS,
  FIGURE_STILL_KNEE,
  figureStillBounds,
  liveSeat,
  captureFov,
  presetTarget,
  STILL_FRAME,
  stillSeat,
  STUDIO_CAMERA,
} from './studio-camera'
import { figureStillSeat } from './fit-camera'
import { createClothingMesh } from './tee-geometry'
import type { TemplateManifest } from './template-manifest'
import { COAT_V1 } from './templates/coat'
import { TEE_CREW_SHORT_V7 } from './templates/tee-v7'
import { TROUSERS_V1 } from './templates/trousers'

/**
 * R04 #167: the garment is wholly inside the published still, with the
 * contract margin, for every captured preset and any canvas shape. The
 * still is the canvas centre-cropped to 4:5 (`frameStill`), so this
 * projects every garment vertex through the preset camera and applies
 * the same crop.
 */

// The whole garment fills these; the sleeve views frame one sleeve (#179).
const STILLS = ['front', 'threeQuarter', 'back'] as const
const SLEEVE_STILLS = [
  // Render panel `left` is the wearer's right sleeve, built at −x.
  { preset: 'left', mesh: 'body-sleeve-left', panelU: 0.25 },
  { preset: 'right', mesh: 'body-sleeve-right', panelU: 0.75 },
] as const
type StillPreset = (typeof STILLS)[number] | (typeof SLEEVE_STILLS)[number]['preset']
// Phone portrait, near-square, desktop studio, ultrawide.
const CANVAS_ASPECTS = [0.46, 0.8, 1, 1.6, 2.4]
const STILL_ASPECT = STILL_FRAME.width / STILL_FRAME.height

function garmentPoints({ pose, mesh }: { pose: 'flat' | 'worn'; mesh?: string }) {
  const root = createClothingMesh({ pose })
  root.updateMatrixWorld(true)
  const points: Vector3[] = []

  root.traverse((node) => {
    if (node instanceof Mesh && (!mesh || node.name === mesh)) {
      const position = node.geometry.attributes.position!

      for (let index = 0; index < position.count; index += 1) {
        points.push(new Vector3().fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld))
      }
    }
  })

  return points
}

/** Garment bounds in still coordinates: [0, 1] across, top-left origin. */
function presetCamera({ preset, canvasAspect }: { preset: StillPreset; canvasAspect: number }) {
  const camera = new PerspectiveCamera(
    captureFov({ aspect: canvasAspect }),
    canvasAspect,
    STUDIO_CAMERA.near,
    STUDIO_CAMERA.far,
  )
  const [x, y, z] = CAMERA_PRESET_POSITIONS[preset]
  camera.position.set(x, y, z)
  camera.lookAt(...presetTarget({ preset }))
  camera.updateMatrixWorld(true)
  return camera
}

/** A world point in still coordinates: [0, 1] across, top-left origin. */
function toStill({ point, camera, canvasAspect }: { point: Vector3; camera: PerspectiveCamera; canvasAspect: number }) {
  // frameStill's cover crop, in canvas NDC half-extents.
  const cropX = canvasAspect > STILL_ASPECT ? STILL_ASPECT / canvasAspect : 1
  const cropY = canvasAspect > STILL_ASPECT ? 1 : canvasAspect / STILL_ASPECT
  const ndc = point.clone().project(camera)
  return { x: (ndc.x / cropX + 1) / 2, y: (1 - ndc.y / cropY) / 2 }
}

/** Garment (or one mesh's) bounds in still coordinates. */
function stillBounds({
  preset,
  canvasAspect,
  pose,
  mesh,
}: {
  preset: StillPreset
  canvasAspect: number
  pose: 'flat' | 'worn'
  mesh?: string
}) {
  const camera = presetCamera({ preset, canvasAspect })
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity

  for (const point of garmentPoints({ pose, mesh })) {
    const { x, y } = toStill({ point, camera, canvasAspect })
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }

  return { left, right, top, bottom }
}

/** The centre of a sleeve's print panel on the mesh: its world point and outward normal. */
function sleevePanelCentre({ pose, mesh, panelU }: { pose: 'flat' | 'worn'; mesh: string; panelU: number }) {
  const root = createClothingMesh({ pose })
  root.updateMatrixWorld(true)
  const sleeve = root.getObjectByName(mesh) as Mesh
  const geometry = sleeve.geometry.clone()
  geometry.computeVertexNormals()
  const position = geometry.attributes.position!
  const uv = geometry.attributes.uv!
  const normal = geometry.attributes.normal!
  // The panel spans v 0 → TORSO_V0 (0.28); its centre is v 0.14.
  let best = 0
  let bestDistance = Infinity

  for (let index = 0; index < uv.count; index += 1) {
    const distance = (uv.getX(index) - panelU) ** 2 + (uv.getY(index) - 0.14) ** 2

    if (distance < bestDistance) {
      bestDistance = distance
      best = index
    }
  }

  return {
    root,
    point: new Vector3().fromBufferAttribute(position, best).applyMatrix4(sleeve.matrixWorld),
    normal: new Vector3().fromBufferAttribute(normal, best).transformDirection(sleeve.matrixWorld),
  }
}

describe('published still framing (#167)', () => {
  test('the still is a 4:5 opaque frame', () => {
    expect(STILL_FRAME.width / STILL_FRAME.height).toBe(0.8)
    expect(STILL_FRAME.minMargin).toBeGreaterThan(0)
  })

  for (const pose of ['flat', 'worn'] as const) {
    for (const preset of STILLS) {
      test(`the ${pose} tee is wholly inside the ${preset} still at every canvas shape`, () => {
        for (const canvasAspect of CANVAS_ASPECTS) {
          const bounds = stillBounds({ preset, canvasAspect, pose })
          const margin = STILL_FRAME.minMargin

          expect(bounds.left, `left @ ${canvasAspect}`).toBeGreaterThanOrEqual(margin)
          expect(bounds.right, `right @ ${canvasAspect}`).toBeLessThanOrEqual(1 - margin)
          expect(bounds.top, `top @ ${canvasAspect}`).toBeGreaterThanOrEqual(margin)
          expect(bounds.bottom, `bottom @ ${canvasAspect}`).toBeLessThanOrEqual(1 - margin)
        }
      })
    }
  }

  test('every canvas shape gives the same still (capture fov compensates the crop)', () => {
    for (const preset of STILLS) {
      const reference = stillBounds({ preset, canvasAspect: STILL_ASPECT, pose: 'flat' })

      for (const canvasAspect of CANVAS_ASPECTS) {
        const bounds = stillBounds({ preset, canvasAspect, pose: 'flat' })
        expect(bounds.left).toBeCloseTo(reference.left, 6)
        expect(bounds.top).toBeCloseTo(reference.top, 6)
        expect(bounds.right).toBeCloseTo(reference.right, 6)
        expect(bounds.bottom).toBeCloseTo(reference.bottom, 6)
      }
    }
  })

  test('the garment is large in the still, as in the mockups', () => {
    for (const preset of STILLS) {
      const { top, bottom } = stillBounds({ preset, canvasAspect: 1.6, pose: 'flat' })
      expect(bottom - top).toBeGreaterThan(0.6)
    }
  })

  test('a figure keeps the wider seats, so the mannequin is not cropped', () => {
    for (const preset of STILLS) {
      const distance = (seat: readonly number[]) =>
        new Vector3(seat[0], seat[1], seat[2]).distanceTo(new Vector3(...STUDIO_CAMERA.target))
      const garment = distance(liveSeat({ preset }))

      expect(distance(liveSeat({ preset, framing: 'figure' }))).toBeGreaterThan(garment * 1.5)
      expect(distance(stillSeat({ preset, framing: 'figure' }))).toBeGreaterThan(garment * 1.5)
      expect(liveSeat({ preset })).toEqual(stillSeat({ preset }))
    }
  })

  for (const pose of ['flat', 'worn'] as const) {
    for (const sleeve of SLEEVE_STILLS) {
      test(`the ${sleeve.preset} still frames the ${pose} ${sleeve.mesh} with its print facing the camera (#179)`, () => {
        for (const canvasAspect of CANVAS_ASPECTS) {
          const bounds = stillBounds({ preset: sleeve.preset, canvasAspect, pose, mesh: sleeve.mesh })
          const margin = STILL_FRAME.minMargin

          // The whole sleeve is inside the still, with the contract margin.
          expect(bounds.left, `left @ ${canvasAspect}`).toBeGreaterThanOrEqual(margin)
          expect(bounds.right, `right @ ${canvasAspect}`).toBeLessThanOrEqual(1 - margin)
          expect(bounds.top, `top @ ${canvasAspect}`).toBeGreaterThanOrEqual(margin)
          expect(bounds.bottom, `bottom @ ${canvasAspect}`).toBeLessThanOrEqual(1 - margin)
        }

        const { point, normal, root } = sleevePanelCentre({ pose, mesh: sleeve.mesh, panelU: sleeve.panelU })
        const camera = presetCamera({ preset: sleeve.preset, canvasAspect: 1.6 })
        const toCamera = camera.position.clone().sub(point).normalize()

        // The print's centre faces the camera rather than edge-on…
        expect(normal.dot(toCamera)).toBeGreaterThan(0.6)
        // …sits in the middle of the still…
        const centre = toStill({ point, camera, canvasAspect: 1.6 })
        expect(Math.abs(centre.x - 0.5)).toBeLessThan(0.2)
        expect(Math.abs(centre.y - 0.5)).toBeLessThan(0.2)
        // …and nothing else on the garment is in front of it.
        const ray = new Raycaster(camera.position, point.clone().sub(camera.position).normalize())
        const [first] = ray.intersectObject(root, true)
        expect(first?.object.name).toBe(sleeve.mesh)
        expect(first!.point.distanceTo(point)).toBeLessThan(0.02)

        // And it is big enough to read: the sleeve spans a fair part of the still.
        const size = stillBounds({ preset: sleeve.preset, canvasAspect: 1.6, pose, mesh: sleeve.mesh })
        expect(Math.max(size.right - size.left, size.bottom - size.top)).toBeGreaterThan(0.25)
      })
    }
  }

  test('the sleeve views keep the wearer-side naming: left looks at the −x sleeve, right at +x', () => {
    expect(presetTarget({ preset: 'left' })[0]).toBeLessThan(0)
    expect(presetTarget({ preset: 'right' })[0]).toBeGreaterThan(0)
    expect(CAMERA_PRESET_POSITIONS.left[0]).toBeLessThan(0)
    expect(CAMERA_PRESET_POSITIONS.right[0]).toBeGreaterThan(0)
    // Every other view still aims at the garment's centre.
    for (const preset of STILLS) {
      expect(presetTarget({ preset })).toEqual(STUDIO_CAMERA.target)
    }
  })

  test('the live sleeve views back off along the still seat; stills and other views stay put', () => {
    for (const preset of ['left', 'right'] as const) {
      const aim = presetTarget({ preset })
      const still = CAMERA_PRESET_POSITIONS[preset]
      const live = liveSeat({ preset })
      const ratios = [0, 1, 2].map((axis) => (live[axis]! - aim[axis]!) / (still[axis]! - aim[axis]!))

      expect(ratios[0]).toBeGreaterThan(1)
      expect(ratios[1]).toBeCloseTo(ratios[0]!)
      expect(ratios[2]).toBeCloseTo(ratios[0]!)
    }

    for (const preset of STILLS) {
      expect(liveSeat({ preset })).toEqual(CAMERA_PRESET_POSITIONS[preset])
    }
  })

  test('studio views keep the studio fov; only portrait canvases widen it', () => {
    expect(captureFov({ aspect: 1.6 })).toBe(STUDIO_CAMERA.fov)
    expect(captureFov({ aspect: 0.8 })).toBe(STUDIO_CAMERA.fov)
    expect(captureFov({ aspect: 0.46 })).toBeGreaterThan(STUDIO_CAMERA.fov)
  })
})

/**
 * A still of the figure wearing the garment (`look_front`, `look_back`;
 * beta, Dec 2026): head to about the knees, round the garment, so the
 * garment is large; and still every garment vertex inside with the margin,
 * however far down the garment reaches.
 */
describe('figure stills frame the head to about the knees', () => {
  const FIGURE_STILLS = ['front', 'back', 'threeQuarter'] as const

  /** The procedural figure at `avatarId`'s measurements, and where it stands. */
  function figureOf({ avatarId }: { avatarId: string }) {
    const measurements = avatarMeasurementsFor({ avatarId })!
    const built = createProceduralAvatar({ measurements })
    built.root.updateMatrixWorld(true)
    const body = new Box3().setFromObject(built.root)
    const mount = new Group()
    mount.position.set(...built.garment.position)
    mount.scale.set(...built.garment.scale)
    return { mount, figure: { top: body.max.y, floor: body.min.y } }
  }

  /** The house tee worn on the figure: every vertex, in world space (as `AvatarBody` mounts it). */
  function wornTee({ mount }: { mount: Group }) {
    mount.add(createClothingMesh({ pose: 'worn' }))
    mount.updateMatrixWorld(true)
    const points: Vector3[] = []

    mount.traverse((node) => {
      if (node instanceof Mesh) {
        const position = node.geometry.attributes.position!

        for (let index = 0; index < position.count; index += 1) {
          points.push(new Vector3().fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld))
        }
      }
    })

    return points
  }

  /** A real model worn on the figure: the corners of its bounds, seated as `AvatarBody` seats it. */
  function wornModel({ mount, manifest }: { mount: Group; manifest: TemplateManifest }) {
    const seat = new Group()
    const { position, scale } = realGarmentSeat({ modelSrc: manifest.geometry.file })
    seat.position.set(...position)
    seat.scale.setScalar(scale)
    mount.add(seat)
    mount.updateMatrixWorld(true)
    const { min, max } = manifest.geometry.bounds!
    return [0, 1, 2, 3, 4, 5, 6, 7].map((corner) =>
      new Vector3(corner & 1 ? max[0] : min[0], corner & 2 ? max[1] : min[1], corner & 4 ? max[2] : min[2]).applyMatrix4(seat.matrixWorld),
    )
  }

  function boundsOf({ points }: { points: Vector3[] }) {
    const box = new Box3().setFromPoints(points)
    return { min: box.min.toArray(), max: box.max.toArray() }
  }

  function seatedCamera({ seat, target, canvasAspect }: { seat: readonly number[]; target: readonly number[]; canvasAspect: number }) {
    const camera = new PerspectiveCamera(captureFov({ aspect: canvasAspect }), canvasAspect, STUDIO_CAMERA.near, STUDIO_CAMERA.far)
    camera.position.set(seat[0]!, seat[1]!, seat[2]!)
    camera.lookAt(target[0]!, target[1]!, target[2]!)
    camera.updateMatrixWorld(true)
    return camera
  }

  function extentIn({ points, camera, canvasAspect }: { points: Vector3[]; camera: PerspectiveCamera; canvasAspect: number }) {
    const still = points.map((point) => toStill({ point, camera, canvasAspect }))
    return {
      left: Math.min(...still.map(({ x }) => x)),
      right: Math.max(...still.map(({ x }) => x)),
      top: Math.min(...still.map(({ y }) => y)),
      bottom: Math.max(...still.map(({ y }) => y)),
    }
  }

  const GARMENTS = [
    { label: 'the house tee', points: ({ mount }: { mount: Group }) => wornTee({ mount }) },
    { label: 'the real tee', points: ({ mount }: { mount: Group }) => wornModel({ mount, manifest: TEE_CREW_SHORT_V7 }) },
    { label: 'the trousers', points: ({ mount }: { mount: Group }) => wornModel({ mount, manifest: TROUSERS_V1 }) },
    { label: 'the coat', points: ({ mount }: { mount: Group }) => wornModel({ mount, manifest: COAT_V1 }) },
  ]

  for (const avatarId of ['atelier-tall', 'atelier-compact']) {
    for (const garment of GARMENTS) {
      test(`${garment.label} on ${avatarId} is wholly inside every figure still, with the margin, at every canvas shape`, () => {
        const { mount, figure } = figureOf({ avatarId })
        const points = garment.points({ mount })
        const bounds = figureStillBounds({ garment: boundsOf({ points }), figure })

        for (const preset of FIGURE_STILLS) {
          const { seat, target } = figureStillSeat({ preset, bounds })!

          for (const canvasAspect of CANVAS_ASPECTS) {
            const camera = seatedCamera({ seat, target, canvasAspect })
            const margin = STILL_FRAME.minMargin
            const worn = extentIn({ points, camera, canvasAspect })
            const head = toStill({ point: new Vector3(0, figure.top, 0), camera, canvasAspect })

            expect(worn.left, `${preset} left @ ${canvasAspect}`).toBeGreaterThanOrEqual(margin - 1e-9)
            expect(worn.right, `${preset} right @ ${canvasAspect}`).toBeLessThanOrEqual(1 - margin + 1e-9)
            expect(worn.top, `${preset} top @ ${canvasAspect}`).toBeGreaterThanOrEqual(margin - 1e-9)
            expect(worn.bottom, `${preset} bottom @ ${canvasAspect}`).toBeLessThanOrEqual(1 - margin + 1e-9)
            // The whole head is in the picture.
            expect(head.y, `${preset} head @ ${canvasAspect}`).toBeGreaterThan(0.05)
          }
        }
      })
    }
  }

  test('the tee is far larger than in the head-to-toe seat it replaced, and the still ends about the knees', () => {
    const { mount, figure } = figureOf({ avatarId: 'atelier-tall' })
    const points = wornTee({ mount })
    const bounds = figureStillBounds({ garment: boundsOf({ points }), figure })
    const knee = figure.floor + (figure.top - figure.floor) * FIGURE_STILL_KNEE
    const canvasAspect = 1.6

    for (const preset of FIGURE_STILLS) {
      const { seat, target } = figureStillSeat({ preset, bounds })!
      const camera = seatedCamera({ seat, target, canvasAspect })
      const now = extentIn({ points, camera, canvasAspect })
      const before = extentIn({
        points,
        camera: seatedCamera({ seat: stillSeat({ preset, framing: 'figure' }), target: STUDIO_CAMERA.target, canvasAspect }),
        canvasAspect,
      })

      expect(now.bottom - now.top, preset).toBeGreaterThan(1.4 * (before.bottom - before.top))
      // Centred on the garment across…
      expect(Math.abs((now.left + now.right) / 2 - 0.5), preset).toBeLessThan(0.02)
      // …and down to about the knees, not the feet.
      const kneeAt = toStill({ point: new Vector3(0, knee, 0), camera, canvasAspect }).y
      expect(kneeAt, preset).toBeGreaterThan(0.8)
      expect(kneeAt, preset).toBeLessThanOrEqual(1)
      expect(toStill({ point: new Vector3(0, figure.floor, 0), camera, canvasAspect }).y, preset).toBeGreaterThan(1)
    }
  })

  test('trousers reach below the knees, so their still reaches lower', () => {
    const { mount, figure } = figureOf({ avatarId: 'atelier-tall' })
    const trousers = figureStillBounds({ garment: boundsOf({ points: wornModel({ mount, manifest: TROUSERS_V1 }) }), figure })
    const knee = figure.floor + (figure.top - figure.floor) * FIGURE_STILL_KNEE

    expect(trousers.min[1]).toBeLessThan(knee)
    expect(trousers.max[1]).toBe(figure.top)
  })

  test('the sleeve views keep their own seats', () => {
    const { mount, figure } = figureOf({ avatarId: 'atelier-tall' })
    const bounds = figureStillBounds({ garment: boundsOf({ points: wornTee({ mount }) }), figure })
    expect(figureStillSeat({ preset: 'left', bounds })).toBeNull()
    expect(figureStillSeat({ preset: 'right', bounds })).toBeNull()
  })
})
