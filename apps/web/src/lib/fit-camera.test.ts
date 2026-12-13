import { Box3, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

import {
  boxCorners,
  cropFov,
  fitCameraToBox,
  frameReach,
  PHONE_STAGE_FILL,
  PHONE_STAGE_SIDE_FILL,
  PRESENTATION_FILL,
  PRESENTATION_SIDE_FILL,
  presentationView,
  sameBox,
  stageView,
  turntableBox,
  type Box,
  type PresentationPreset,
} from './fit-camera'
import { STUDIO_CAMERA, viewDirection } from './studio-camera'
import { createClothingMesh } from './tee-geometry'

/**
 * Presentation framing (collaborator point 8): every garment, every view,
 * every frame shape fills about four fifths of the height (or stops at the
 * side margin when it is wide), centred, never cut off.
 */

// Rough world boxes (metres) of the garments as they stand on the stage.
const GARMENTS: Record<string, Box> = {
  tee: { min: [-0.36, 0.52, -0.13], max: [0.36, 1.2, 0.13] },
  crop: { min: [-0.34, 0.85, -0.12], max: [0.34, 1.2, 0.12] },
  hoodie: { min: [-0.78, 0.45, -0.16], max: [0.78, 1.3, 0.18] },
  coat: { min: [-0.4, 0.2, -0.18], max: [0.4, 1.45, 0.2] },
  jacket: { min: [-0.42, 0.62, -0.16], max: [0.42, 1.42, 0.18] },
  dress: { min: [-0.24, 0.32, -0.16], max: [0.24, 1.4, 0.16] },
  gown: { min: [-0.5, 0, -0.5], max: [0.5, 1.45, 0.4] },
  trousers: { min: [-0.24, 0, -0.14], max: [0.24, 1.05, 0.14] },
  shorts: { min: [-0.26, 0.55, -0.14], max: [0.26, 1.02, 0.14] },
  suit: { min: [-0.42, 0, -0.18], max: [0.42, 1.45, 0.2] },
  'shirt & skirt': { min: [-0.4, 0.3, -0.25], max: [0.4, 1.42, 0.25] },
  'figure, head to knee': { min: [-0.3, 0.48, -0.16], max: [0.3, 1.78, 0.16] },
}
const PRESETS: PresentationPreset[] = ['front', 'threeQuarter', 'back', 'orbit']
// Phone portrait, the 4:5 still, the My Studio card, desktop stages, a laptop strip, ultrawide.
const ASPECTS = [0.46, 0.8, 240 / 260, 4 / 3, 16 / 9, 2.6]

function reachOf({ box, view, aspect }: { box: Box; view: { position: readonly [number, number, number]; target: readonly [number, number, number] }; aspect: number }) {
  return frameReach({ points: boxCorners({ box }), position: view.position, target: view.target, fov: STUDIO_CAMERA.fov, aspect })
}

describe('fitCameraToBox', () => {
  for (const [name, box] of Object.entries(GARMENTS)) {
    for (const preset of PRESETS) {
      test(`the ${name}, ${preset}: fills the height or the width, centred, whole, in every frame shape`, () => {
        for (const aspect of ASPECTS) {
          const view = presentationView({ box, preset, aspect })
          const framed = preset === 'orbit' ? turntableBox({ box }) : box
          const reach = reachOf({ box: framed, view, aspect })
          const height = (reach.top - reach.bottom) / 2
          // Turning, it is aimed on its axis: its wider side is what fits.
          const width = preset === 'orbit' ? Math.max(-reach.left, reach.right) : (reach.right - reach.left) / 2

          expect(reach.behind).toBe(false)
          // Never cut: every corner inside, with room.
          expect(reach.top).toBeLessThanOrEqual(PRESENTATION_FILL + 1e-3)
          expect(reach.bottom).toBeGreaterThanOrEqual(-PRESENTATION_FILL - 1e-3)
          expect(reach.right).toBeLessThanOrEqual(PRESENTATION_SIDE_FILL + 1e-3)
          expect(reach.left).toBeGreaterThanOrEqual(-PRESENTATION_SIDE_FILL - 1e-3)
          // Large: the height is filled, unless the width stopped it first.
          const heightBound = Math.abs(height - PRESENTATION_FILL) < 0.01
          const widthBound = Math.abs(width - PRESENTATION_SIDE_FILL) < 0.01
          expect(heightBound || widthBound, `aspect ${aspect}: height ${height.toFixed(3)}, width ${width.toFixed(3)}`).toBe(true)
          // Balanced: equal room above and below (and at the sides, for a still view).
          expect(Math.abs(reach.top + reach.bottom)).toBeLessThan(0.01)

          if (preset !== 'orbit') {
            expect(Math.abs(reach.left + reach.right)).toBeLessThan(0.01)
          }
        }
      })
    }
  }

  test('a tall frame on a short garment does not come closer than the width allows', () => {
    const view = presentationView({ box: GARMENTS.hoodie!, preset: 'front', aspect: 0.46 })
    const reach = reachOf({ box: GARMENTS.hoodie!, view, aspect: 0.46 })
    expect(reach.right - reach.left).toBeCloseTo(2 * PRESENTATION_SIDE_FILL, 2)
    expect(reach.top - reach.bottom).toBeLessThan(2 * PRESENTATION_FILL)
  })

  test('the same garment, wherever it stands, is framed the same', () => {
    const box = GARMENTS.dress!
    const moved: Box = { min: [box.min[0] + 3, box.min[1] + 1, box.min[2] - 2], max: [box.max[0] + 3, box.max[1] + 1, box.max[2] - 2] }
    const here = presentationView({ box, preset: 'front', aspect: 1.5 })
    const there = presentationView({ box: moved, preset: 'front', aspect: 1.5 })
    expect(there.distance).toBeCloseTo(here.distance, 4)
    expect(there.target[0] - here.target[0]).toBeCloseTo(3, 4)
  })

  test('a garment in centimetres is framed as one in metres', () => {
    const box = GARMENTS.coat!
    const scaled: Box = { min: box.min.map((value) => value * 100) as unknown as Box['min'], max: box.max.map((value) => value * 100) as unknown as Box['max'] }
    expect(fitCameraToBox({ box: scaled, direction: [0, 0.2, 1], fov: 36, aspect: 1 }).distance).toBeCloseTo(
      fitCameraToBox({ box, direction: [0, 0.2, 1], fov: 36, aspect: 1 }).distance * 100,
      1,
    )
  })
})

describe('Runway (orbit) keeps the garment in shot the whole way round', () => {
  for (const [name, box] of Object.entries(GARMENTS)) {
    test(`the ${name}`, () => {
      for (const aspect of ASPECTS) {
        const view = presentationView({ box, preset: 'orbit', aspect })
        // The turntable turns the camera round the aim's upright axis.
        const [tx, ty, tz] = view.target
        const dx = view.position[0] - tx
        const dz = view.position[2] - tz

        for (let degrees = 0; degrees < 360; degrees += 15) {
          const angle = (degrees * Math.PI) / 180
          const position: [number, number, number] = [
            tx + dx * Math.cos(angle) + dz * Math.sin(angle),
            view.position[1],
            tz - dx * Math.sin(angle) + dz * Math.cos(angle),
          ]
          const reach = reachOf({ box, view: { position, target: [tx, ty, tz] }, aspect })
          expect(reach.top, `${degrees}°`).toBeLessThan(0.99)
          expect(reach.bottom, `${degrees}°`).toBeGreaterThan(-0.99)
          expect(reach.right, `${degrees}°`).toBeLessThan(0.99)
          expect(reach.left, `${degrees}°`).toBeGreaterThan(-0.99)
        }
      }
    })
  }
})

describe('the real tee mesh, through a three.js camera', () => {
  test('every vertex lands inside the frame, filling about four fifths of it', () => {
    const root = createClothingMesh({ pose: 'flat' })
    root.updateMatrixWorld(true)
    const points: Vector3[] = []

    root.traverse((node) => {
      if (node instanceof Mesh) {
        const position = node.geometry.attributes.position!

        for (let index = 0; index < position.count; index += 1) {
          points.push(new Vector3().fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld))
        }
      }
    })

    const bounds = new Box3().setFromPoints(points)
    const box: Box = { min: bounds.min.toArray(), max: bounds.max.toArray() }

    for (const aspect of [0.8, 16 / 9]) {
      const view = presentationView({ box, preset: 'front', aspect })
      const camera = new PerspectiveCamera(STUDIO_CAMERA.fov, aspect, 0.01, 100)
      camera.position.set(...view.position)
      camera.lookAt(...view.target)
      camera.updateMatrixWorld(true)
      let top = -Infinity
      let bottom = Infinity

      for (const point of points) {
        const ndc = point.clone().project(camera)
        expect(Math.abs(ndc.x)).toBeLessThan(1)
        top = Math.max(top, ndc.y)
        bottom = Math.min(bottom, ndc.y)
      }

      // The box's near corners reach a little further than the cloth does.
      expect((top - bottom) / 2).toBeGreaterThan(0.7)
      expect(top).toBeLessThan(PRESENTATION_FILL + 1e-3)
      expect(bottom).toBeGreaterThan(-PRESENTATION_FILL - 1e-3)
    }
  })
})

describe('cropFov', () => {
  test('a canvas at least as wide as the frame keeps the fov', () => {
    expect(cropFov({ canvasAspect: 1.6, frameAspect: 0.8, fov: 36 })).toBe(36)
    expect(cropFov({ canvasAspect: 0.8, frameAspect: 0.8, fov: 36 })).toBe(36)
  })

  test('a narrower canvas widens, so its cropped middle sees the fov', () => {
    const fov = cropFov({ canvasAspect: 0.4, frameAspect: 0.8, fov: 36 })
    const canvasTan = Math.tan((fov * Math.PI) / 360)
    // The crop is half the canvas's height.
    expect(canvasTan * 0.5).toBeCloseTo(Math.tan((36 * Math.PI) / 360), 6)
  })
})

describe('stageView: the studio frames every garment whole, centred and the same size, clear of its chrome', () => {
  const VIEWS = ['front', 'threeQuarter', 'back', 'left', 'right', 'orbit'] as const
  // None; the desktop view bar; a phone's toggle and bar; the narrow 3D pane's two rows of chrome.
  const INSETS = [
    { top: 0, bottom: 0 },
    { top: 0, bottom: 0.1 },
    { top: 0.08, bottom: 0.09 },
    { top: 0.14, bottom: 0.16 },
  ]

  for (const [name, box] of Object.entries(GARMENTS)) {
    test(`the ${name}, every view, every stage shape`, () => {
      for (const preset of VIEWS) {
        for (const aspect of ASPECTS) {
          for (const insets of INSETS) {
            const view = stageView({ box, direction: viewDirection({ preset }), fov: STUDIO_CAMERA.fov, aspect, insets })
            const reach = reachOf({ box, view, aspect })
            // The open band between the chrome, in NDC.
            const low = -1 + 2 * insets.bottom
            const high = 1 - 2 * insets.top
            const half = (high - low) / 2
            const what = `${preset}, aspect ${aspect}, insets ${JSON.stringify(insets)}`

            expect(reach.behind, what).toBe(false)
            // Whole, clear of the chrome.
            expect(reach.top, what).toBeLessThanOrEqual(high - (1 - PRESENTATION_FILL) * half + 1e-3)
            expect(reach.bottom, what).toBeGreaterThanOrEqual(low + (1 - PRESENTATION_FILL) * half - 1e-3)
            expect(reach.right, what).toBeLessThanOrEqual(PRESENTATION_SIDE_FILL + 1e-3)
            expect(reach.left, what).toBeGreaterThanOrEqual(-PRESENTATION_SIDE_FILL - 1e-3)
            // Centred in the band, and across.
            expect(Math.abs((reach.top + reach.bottom) / 2 - (low + high) / 2), what).toBeLessThan(0.01)
            expect(Math.abs(reach.left + reach.right), what).toBeLessThan(0.01)
            // The same size: the band's height filled, unless the width stopped it first.
            const heightBound = Math.abs((reach.top - reach.bottom) / 2 - PRESENTATION_FILL * half) < 0.01
            const widthBound = Math.abs((reach.right - reach.left) / 2 - PRESENTATION_SIDE_FILL) < 0.01
            expect(heightBound || widthBound, what).toBe(true)
          }
        }
      }
    })
  }

  test('a measure that moved by a hair is the same box; one that moved is not', () => {
    const box = GARMENTS.tee!
    expect(sameBox(box, { min: [box.min[0] + 0.001, box.min[1], box.min[2]], max: box.max })).toBe(true)
    expect(sameBox(box, { min: box.min, max: [box.max[0], box.max[1] + 0.05, box.max[2]] })).toBe(false)
  })
})

describe('stageView with an outline: a phone frames the garment by what is drawn, closer (13 Dec)', () => {
  // The drawn tee's vertices, as `presentedOutline` reads them from the stage.
  const root = createClothingMesh({ pose: 'flat' })
  root.updateMatrixWorld(true)
  const outline: [number, number, number][] = []
  root.traverse((node) => {
    if (node instanceof Mesh) {
      const position = node.geometry.attributes.position!
      for (let index = 0; index < position.count; index += 1) {
        const point = new Vector3().fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld)
        outline.push([point.x, point.y, point.z])
      }
    }
  })
  const bounds = new Box3().setFromObject(root)
  const box: Box = { min: bounds.min.toArray(), max: bounds.max.toArray() }
  // A phone's stage at 392 px: 850, 740 and 640 tall screens; the Flat / 3D switch over its top.
  const STAGES = [
    { aspect: 392 / 313, insets: { top: 0.21, bottom: 0 } },
    { aspect: 392 / 304, insets: { top: 0.22, bottom: 0 } },
    { aspect: 392 / 268, insets: { top: 0.25, bottom: 0 } },
    { aspect: 392 / 375, insets: { top: 0, bottom: 0 } },
    // Narrower than tall, where the width binds.
    { aspect: 0.4, insets: { top: 0.1, bottom: 0.05 } },
  ]

  for (const preset of ['front', 'threeQuarter', 'back', 'left', 'right'] as const) {
    test(`${preset}: whole, centred in the open band, filling it to the phone's margin`, () => {
      for (const { aspect, insets } of STAGES) {
        const fov = STUDIO_CAMERA.fov
        const view = stageView({ box, direction: viewDirection({ preset }), fov, aspect, insets, outline, fill: PHONE_STAGE_FILL, sideFill: PHONE_STAGE_SIDE_FILL })
        const reach = frameReach({ points: outline, position: view.position, target: view.target, fov, aspect })
        const low = -1 + 2 * insets.bottom
        const high = 1 - 2 * insets.top
        const half = (high - low) / 2
        const what = `${preset}, aspect ${aspect.toFixed(2)}`

        expect(reach.behind, what).toBe(false)
        expect(reach.top, what).toBeLessThanOrEqual(high - (1 - PHONE_STAGE_FILL) * half + 1e-3)
        expect(reach.bottom, what).toBeGreaterThanOrEqual(low + (1 - PHONE_STAGE_FILL) * half - 1e-3)
        expect(Math.abs((reach.top + reach.bottom) / 2 - (low + high) / 2), what).toBeLessThan(0.01)
        // Centred across by what is drawn, not by its box.
        expect(Math.abs(reach.left + reach.right), what).toBeLessThan(0.01)
        expect(reach.right, what).toBeLessThanOrEqual(PHONE_STAGE_SIDE_FILL + 1e-3)
        const heightBound = Math.abs((reach.top - reach.bottom) / 2 - PHONE_STAGE_FILL * half) < 0.01
        const widthBound = Math.abs((reach.right - reach.left) / 2 - PHONE_STAGE_SIDE_FILL) < 0.01
        expect(heightBound || widthBound, what).toBe(true)

        // Larger than the box's corners framed with the product-page margins, as wider stages still are.
        const boxed = stageView({ box, direction: viewDirection({ preset }), fov, aspect, insets })
        const boxedReach = frameReach({ points: outline, position: boxed.position, target: boxed.target, fov, aspect })
        expect(reach.top - reach.bottom, what).toBeGreaterThan((boxedReach.top - boxedReach.bottom) * 1.05)
      }
    })
  }

  test('without an outline it frames the box as before', () => {
    const insets = { top: 0.2, bottom: 0 }
    const direction = viewDirection({ preset: 'threeQuarter' })
    expect(stageView({ box, direction, fov: STUDIO_CAMERA.fov, aspect: 1.25, insets, outline: [] })).toEqual(
      stageView({ box, direction, fov: STUDIO_CAMERA.fov, aspect: 1.25, insets }),
    )
  })
})
