import { describe, expect, test } from 'vitest'

import { STAGE_BACKGROUNDS } from '../backgrounds'
import { findForbiddenClaim } from '../claims-patterns'
import { type Box, boxCorners, frameReach } from '../fit-camera'
import { STUDIO_CAMERA } from '../studio-camera'
import {
  DEFAULT_ANGLES,
  MAX_SHOTS,
  SHOOT_ANGLES,
  SHOOT_BACKDROPS,
  SHOOT_CAPTION,
  SHOOT_RATINGS,
  SHOT_SIZE,
  azimuthOf,
  detailBox,
  frontPrintSpot,
  rigLightPosition,
  shootBackdrop,
  shootFileName,
  shootTakenProperties,
  shotList,
  shotView,
} from './shoot-presets'

/** A figure about 1.8 m tall standing on the floor, and the tee it wears. */
const FIGURE: Box = { min: [-0.3, 0, -0.18], max: [0.3, 1.8, 0.18] }
const TEE: Box = { min: [-0.42, 0.85, -0.14], max: [0.42, 1.5, 0.16] }
const ASPECT = SHOT_SIZE.width / SHOT_SIZE.height

const angle = (id: string) => SHOOT_ANGLES.find((entry) => entry.id === id)!

function reachOf({ box, id }: { box: Box; id: string }) {
  const view = shotView({ angle: angle(id), subject: FIGURE, garment: TEE, aspect: ASPECT })
  return frameReach({ points: boxCorners({ box }), position: view.position, target: view.target, fov: STUDIO_CAMERA.fov, aspect: ASPECT })
}

describe('shot list', () => {
  test('every default angle, in sheet order, whatever order they were ticked in', () => {
    expect(shotList({ picked: DEFAULT_ANGLES }).map((entry) => entry.id)).toEqual(['front', 'three-quarter', 'side', 'back', 'detail'])
    expect(shotList({ picked: ['detail', 'back', 'front'] }).map((entry) => entry.id)).toEqual(['front', 'back', 'detail'])
  })

  test('each angle once, unknown ones dropped, never more than the cap', () => {
    expect(shotList({ picked: ['front', 'front', 'zoom', 'side'] }).map((entry) => entry.id)).toEqual(['front', 'side'])
    expect(shotList({ picked: [] })).toEqual([])
    expect(shotList({ picked: SHOOT_ANGLES.map((entry) => entry.id) }).length).toBeLessThanOrEqual(MAX_SHOTS)
    expect(MAX_SHOTS).toBe(6)
  })

  test('the angles are front, three-quarter, side, back and a front detail', () => {
    expect(SHOOT_ANGLES.map((entry) => entry.label)).toEqual(['Front', 'Three-quarter', 'Side', 'Back', 'Front detail'])
    expect(SHOOT_ANGLES.filter((entry) => entry.detail).map((entry) => entry.id)).toEqual(['detail'])
  })

  test('about 1600 pixels on the long side, 4:5', () => {
    expect(Math.max(SHOT_SIZE.width, SHOT_SIZE.height)).toBe(1600)
    expect(SHOT_SIZE.width / SHOT_SIZE.height).toBeCloseTo(0.8)
  })
})

describe('camera framing', () => {
  test('each whole view has the figure inside the frame, with room for the caption bar', () => {
    for (const id of ['front', 'three-quarter', 'side', 'back']) {
      const reach = reachOf({ box: FIGURE, id })
      expect(reach.behind, id).toBe(false)
      expect(reach.top, id).toBeLessThanOrEqual(0.79)
      // The caption bar is 56 of 1600 px: 0.07 of NDC's height of 2. Keep clear of it.
      expect(reach.bottom, id).toBeGreaterThanOrEqual(-0.79)
      expect(Math.max(reach.right, -reach.left), id).toBeLessThanOrEqual(0.81)
      // Large in frame, not a speck.
      expect(reach.top - reach.bottom, id).toBeGreaterThan(1.4)
    }
  })

  test('the views look from where they say', () => {
    const seat = (id: string) => shotView({ angle: angle(id), subject: FIGURE, garment: TEE, aspect: ASPECT }).position
    expect(seat('front')[2]).toBeGreaterThan(1)
    expect(Math.abs(seat('front')[0])).toBeLessThan(0.01)
    expect(seat('back')[2]).toBeLessThan(-1)
    expect(seat('side')[0]).toBeGreaterThan(1)
    expect(Math.abs(seat('side')[2])).toBeLessThan(0.05)
    expect(seat('three-quarter')[0]).toBeGreaterThan(0.5)
    expect(seat('three-quarter')[2]).toBeGreaterThan(0.5)
  })

  test('the detail comes close to the front of the garment and fills the frame with the chest', () => {
    const detail = shotView({ angle: angle('detail'), subject: FIGURE, garment: TEE, aspect: ASPECT })
    const front = shotView({ angle: angle('front'), subject: FIGURE, garment: TEE, aspect: ASPECT })
    expect(detail.distance).toBeLessThan(front.distance / 2)

    const chest = detailBox({ garment: TEE })
    const reach = reachOf({ box: chest, id: 'detail' })
    expect(reach.top).toBeLessThanOrEqual(0.9001)
    expect(Math.max(reach.top, -reach.bottom, reach.right, -reach.left)).toBeGreaterThan(0.85)
  })

  test('the detail follows the print: lower and to the side when the print is', () => {
    const chest = detailBox({ garment: TEE })
    const low = detailBox({ garment: TEE, print: { x: 0.7, y: 0.6 } })
    const middle = (box: Box) => [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2]
    expect(middle(low)[1]).toBeLessThan(middle(chest)[1])
    // The panel's right is world +x from the front.
    expect(middle(low)[0]).toBeGreaterThan(0)
    // The same size wherever it is.
    expect(low.max[1] - low.min[1]).toBeCloseTo(chest.max[1] - chest.min[1])

    // A print at the very hem still frames inside the garment.
    const hem = detailBox({ garment: TEE, print: { x: 1, y: 1 } })
    expect(hem.min[1]).toBeGreaterThanOrEqual(TEE.min[1] - 1e-9)
    expect(hem.max[0]).toBeLessThanOrEqual(TEE.max[0] + 1e-9)
  })

  test('the front print spot is the size-weighted middle of the front graphics and text', () => {
    expect(frontPrintSpot({ layers: [] })).toBeNull()
    expect(
      frontPrintSpot({
        layers: [
          { kind: 'graphic', panel: 'front', x: 0.4, y: 0.3, scale: 0.3, visible: true },
          { kind: 'text', panel: 'front', x: 0.6, y: 0.6, scale: 0.1, visible: true },
          // Other sides, hidden layers and paint don't count.
          { kind: 'graphic', panel: 'back', x: 0.9, y: 0.9, scale: 0.5, visible: true },
          { kind: 'graphic', panel: 'front', x: 0.9, y: 0.9, scale: 0.5, visible: false },
          { kind: 'paint', panel: 'front' },
        ],
      }),
    ).toEqual({ x: expect.closeTo(0.45), y: expect.closeTo(0.375) })
    expect(frontPrintSpot({ layers: [{ kind: 'fill', panel: 'front' }] })).toBeNull()
  })

  test('the detail box is the middle of the front: narrower than the sleeves, below the neck, above the hem', () => {
    const chest = detailBox({ garment: TEE })
    expect(chest.min[0]).toBeGreaterThan(TEE.min[0])
    expect(chest.max[0]).toBeLessThan(TEE.max[0])
    expect(chest.max[1]).toBeLessThan(TEE.max[1])
    expect(chest.min[1]).toBeGreaterThan(TEE.min[1])
    expect(chest.min[2]).toBeCloseTo((TEE.min[2] + TEE.max[2]) / 2)
    expect(chest.max[2]).toBe(TEE.max[2])
  })
})

describe('backdrops and light rigs', () => {
  test("the stage's five backgrounds, in its order and by its names, each with its own rig (client clip 14, 11 Dec)", () => {
    expect(SHOOT_BACKDROPS.map((backdrop) => backdrop.id)).toEqual(STAGE_BACKGROUNDS.map((entry) => entry.id))
    expect(SHOOT_BACKDROPS.map((backdrop) => backdrop.label)).toEqual(['Black', 'White', 'Grey', 'Forest', 'Beach'])
    // Forest and Beach draw the stage's own pictures.
    expect(SHOOT_BACKDROPS.filter((backdrop) => backdrop.image).map((backdrop) => backdrop.image)).toEqual(['/backgrounds/forest.webp', '/backgrounds/beach.webp'])

    for (const backdrop of SHOOT_BACKDROPS) {
      expect(backdrop.stops[0]![0]).toBe(0)
      expect(backdrop.stops.at(-1)![0]).toBe(1)
      expect(backdrop.stops.map(([at]) => at)).toEqual([...backdrop.stops.map(([at]) => at)].sort((a, b) => a - b))

      for (const [, color] of backdrop.stops) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/i)
      }

      const { rig } = backdrop
      expect(rig.exposure).toBeGreaterThan(0.5)
      expect(rig.exposure).toBeLessThan(1.5)

      for (const light of [rig.key, rig.fill, rig.rim]) {
        expect(light.color).toMatch(/^#[0-9a-f]{6}$/i)
        expect(light.intensity).toBeGreaterThan(0)
        expect(light.elevation).toBeGreaterThanOrEqual(0)
        expect(light.elevation).toBeLessThan(90)
      }

      // The key is the brightest, as on the stage; the rim lights from behind.
      expect(rig.key.intensity).toBeGreaterThan(rig.fill.intensity)
      expect(Math.abs(rig.rim.azimuth)).toBeGreaterThan(90)
    }
  })

  test('an unknown backdrop falls back to White', () => {
    expect(shootBackdrop({ id: 'beach' }).label).toBe('Beach')
    expect(shootBackdrop({ id: 'nope' }).id).toBe('white')
  })

  test('the rig turns with the camera, so the back is lit like the front', () => {
    const key = SHOOT_BACKDROPS[0]!.rig.key
    const centre = [0, 0.9, 0] as const
    const front = rigLightPosition({ light: key, direction: angle('front').direction, centre })
    const back = rigLightPosition({ light: key, direction: angle('back').direction, centre })
    expect(front[2]).toBeGreaterThan(0)
    expect(back[2]).toBeLessThan(0)
    // Mirrored through the centre across the floor; the same height.
    expect(back[0]).toBeCloseTo(-front[0])
    expect(back[2]).toBeCloseTo(-front[2])
    expect(back[1]).toBeCloseTo(front[1])
    expect(Math.hypot(front[0] - centre[0], front[1] - centre[1], front[2] - centre[2])).toBeCloseTo(4)
  })

  test('a light at azimuth 0 sits beside the camera', () => {
    const at = rigLightPosition({ light: { azimuth: 0, elevation: 0 }, direction: [1, 0, 0], centre: [0, 0, 0], distance: 2 })
    expect(at[0]).toBeCloseTo(2)
    expect(at[1]).toBeCloseTo(0)
    expect(at[2]).toBeCloseTo(0)
    expect(azimuthOf({ direction: [0, 0, 1] })).toBeCloseTo(0)
    expect(azimuthOf({ direction: [1, 0, 0] })).toBeCloseTo(90)
  })
})

describe('copy and events', () => {
  test('nothing the shoot says makes a claim the alpha cannot back', () => {
    const copy = [
      SHOOT_CAPTION,
      ...SHOOT_ANGLES.map((entry) => entry.label),
      ...SHOOT_BACKDROPS.map((backdrop) => backdrop.label),
      ...SHOOT_RATINGS.map((rating) => rating.label),
    ]

    for (const text of copy) {
      expect(findForbiddenClaim({ text }), text).toBeNull()
      expect(text).not.toMatch(/photoshoot quality|realistic|true to life|production[- ]ready|\bcm\b/i)
    }

    expect(SHOOT_CAPTION).toBe('Virtual shoot. A render of the design, not a photo of a made garment')
  })

  test('three answers to the one question', () => {
    expect(SHOOT_RATINGS.map((rating) => rating.label)).toEqual(['Useful for my work', 'Needs more realism', 'Not useful'])
    expect(SHOOT_RATINGS.map((rating) => rating.id)).toEqual(['useful', 'needs_realism', 'not_useful'])
  })

  test('shoot_taken carries counts and ids only', () => {
    expect(shootTakenProperties({ shots: 5, backdrop: 'beach', figure: 'atelier-soft' })).toEqual({ shots: 5, backdrop: 'beach', figure: 'atelier-soft' })
    expect(shootTakenProperties({ shots: 1, backdrop: 'grey', figure: null })).toEqual({ shots: 1, backdrop: 'grey', figure: 'none' })
  })

  test('file names follow the other downloads', () => {
    const date = new Date(2026, 11, 9)
    expect(shootFileName({ title: 'Summer Tee', part: 'front', date })).toBe('fashion-leader-summer-tee-shoot-front-2026-12-09.png')
    expect(shootFileName({ title: '', part: 'contact-sheet', date })).toBe('fashion-leader-design-shoot-contact-sheet-2026-12-09.png')
    // A title that itself says 3d keeps it.
    expect(shootFileName({ title: 'My 3D tee', part: 'back', date })).toBe('fashion-leader-my-3d-tee-shoot-back-2026-12-09.png')
  })
})
