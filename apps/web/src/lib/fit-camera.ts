/**
 * Presentation framing (collaborator point 8): one rule for every place a
 * design is shown on its own — the share page's 3D stage, its Runway, the
 * published stills and the My Studio card stills. Like a product page, the
 * garment (with the figure, when it is worn) fills about four fifths of the
 * frame's height, centred, with balanced margins, whatever the garment and
 * whatever the frame's shape. Pure: no three.js, so it is cheap to test.
 * `presented-bounds.ts` measures the box from the scene.
 */

import { CAMERA_PRESET_POSITIONS, STILL_FRAME, STUDIO_CAMERA, type CameraPresetName } from './studio-camera'

export type Vec3 = readonly [number, number, number]
export type Box = { min: Vec3; max: Vec3 }

/** The share of the frame's height the garment fills (75–85% on a good product page). */
export const PRESENTATION_FILL = 0.8
/** The share of the frame's width it may fill at most: a wide garment (a hoodie, arms out) stops here. */
export const PRESENTATION_SIDE_FILL = 0.86

/**
 * A phone's live stage (client, 392 px Android, 13 Dec): the garment's own
 * outline (`StageOutline`) fills this share of the open band's height, and
 * of its width at most. Framed by its bounding box with the product-page
 * margins, the tee filled 28% of a 392 x 313 stage's width and 13% of a
 * 392 x 192 one's: a thumbnail on a short phone.
 */
export const PHONE_STAGE_FILL = 0.9
/**
 * A tall stage (the drawer lowered) is bound by its width: at 0.92 the tee's
 * sleeves came 16 px from a 392 px stage's sides, and read as touching
 * (client review, 21 Dec). 0.88 leaves about 24 px.
 */
export const PHONE_STAGE_SIDE_FILL = 0.88

/** Aim, settle the distance, aim again: enough rounds for the aim to stop moving. */
const PASSES = 10

export type FittedView = {
  /** Where the camera sits. */
  position: [number, number, number]
  /** What it looks at. */
  target: [number, number, number]
  distance: number
}

function minus(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function unit(a: Vec3): [number, number, number] {
  const length = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / length, a[1] / length, a[2] / length]
}

function cross(a: Vec3, b: Vec3): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

export function boxCorners({ box }: { box: Box }): Vec3[] {
  const { min, max } = box
  return [0, 1, 2, 3, 4, 5, 6, 7].map((corner) => [
    corner & 1 ? max[0] : min[0],
    corner & 2 ? max[1] : min[1],
    corner & 4 ? max[2] : min[2],
  ])
}

export function boxCentre({ box }: { box: Box }): [number, number, number] {
  return [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2]
}

/**
 * The box anything inside `box` stays within while it turns round its own
 * upright axis: square across, as wide as the box's widest diagonal. Runway
 * turns the camera round the garment, so it is framed by this box.
 */
export function turntableBox({ box }: { box: Box }): Box {
  const [cx, , cz] = boxCentre({ box })
  const radius = Math.hypot(box.max[0] - box.min[0], box.max[2] - box.min[2]) / 2
  return {
    min: [cx - radius, box.min[1], cz - radius],
    max: [cx + radius, box.max[1], cz + radius],
  }
}

/** Where `points` land in the frame from `position` looking at `target`, in NDC (−1…1). */
export function frameReach({
  points,
  position,
  target,
  fov,
  aspect,
  near = 0.05,
}: {
  points: readonly Vec3[]
  position: Vec3
  target: Vec3
  /** Vertical field of view, in degrees. */
  fov: number
  /** Width ÷ height of the frame. */
  aspect: number
  near?: number
}) {
  const forward = unit(minus(target, position))
  // Straight down or up has no "right": any horizontal will do.
  const sideways = cross(forward, [0, 1, 0])
  const right = Math.hypot(...sideways) < 1e-6 ? ([1, 0, 0] as [number, number, number]) : unit(sideways)
  const up = cross(right, forward)
  const tan = Math.tan((fov * Math.PI) / 360)
  const reach = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity, behind: false }

  for (const point of points) {
    const offset = minus(point, position)
    const depth = dot(offset, forward)
    reach.behind ||= depth < near
    const x = dot(offset, right) / (depth * tan * aspect)
    const y = dot(offset, up) / (depth * tan)
    reach.left = Math.min(reach.left, x)
    reach.right = Math.max(reach.right, x)
    reach.bottom = Math.min(reach.bottom, y)
    reach.top = Math.max(reach.top, y)
  }

  return { ...reach, up, side: right }
}

/**
 * The camera for a frame of `aspect` with a vertical `fov`, looking along
 * `direction` (from the garment towards the camera; only its direction
 * counts), placed so that every corner of `box` is in frame: as close as
 * lets the box fill `fill` of the frame's height and at most `sideFill` of
 * its width, aimed so it sits in the middle with equal margins.
 *
 * `turntable` keeps the aim on the box's upright axis (only its height is
 * settled), so a camera turned round that axis keeps the box in frame when
 * `box` is a `turntableBox`.
 */
export function fitCameraToBox({
  box,
  direction,
  fov,
  aspect,
  fill = PRESENTATION_FILL,
  sideFill = PRESENTATION_SIDE_FILL,
  turntable = false,
}: {
  box: Box
  direction: Vec3
  fov: number
  aspect: number
  fill?: number
  sideFill?: number
  turntable?: boolean
}): FittedView {
  const corners = boxCorners({ box })
  const toward = unit(direction)
  const tan = Math.tan((fov * Math.PI) / 360)
  let target = boxCentre({ box })
  const positionAt = (distance: number): [number, number, number] => [
    target[0] + toward[0] * distance,
    target[1] + toward[1] * distance,
    target[2] + toward[2] * distance,
  ]
  // The box's size gives the scale to search over, whatever its units.
  const size = Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2], 1e-3)
  const fits = (distance: number) => {
    const reach = frameReach({ points: corners, position: positionAt(distance), target, fov, aspect, near: size * 1e-3 })
    // Turning, it is aimed on its axis, not centred across: each side must fit on its own.
    const across = turntable ? 2 * Math.max(-reach.left, reach.right) : reach.right - reach.left
    // Each edge on its own, so an aim not quite settled can never push one out.
    return !reach.behind && Math.max(reach.top, -reach.bottom) <= fill && across <= 2 * sideFill
  }
  let distance = size

  // Seen in perspective, a box doesn't project about its centre: aim at the
  // middle of what is seen, then settle the distance again, a few times over.
  for (let pass = 0; pass < PASSES; pass += 1) {
    let near = size * 0.05
    let far = size * 200

    for (let step = 0; step < 50; step += 1) {
      const middle = (near + far) / 2

      if (fits(middle)) {
        far = middle
      } else {
        near = middle
      }
    }

    distance = far

    if (pass === PASSES - 1) {
      break
    }

    const reach = frameReach({ points: corners, position: positionAt(distance), target, fov, aspect })
    const across = turntable ? 0 : ((reach.left + reach.right) / 2) * distance * tan * aspect
    const along = ((reach.bottom + reach.top) / 2) * distance * tan
    target = turntable
      ? // On the axis: only straight up or down (a world rise of h shows as
        // h × up.y on screen), so the turn stays round the garment.
        [target[0], target[1] + along / Math.max(0.2, reach.up[1]), target[2]]
      : [
          target[0] + reach.side[0] * across + reach.up[0] * along,
          target[1] + reach.side[1] * across + reach.up[1] * along,
          target[2] + reach.side[2] * across + reach.up[2] * along,
        ]
  }

  return { position: positionAt(distance), target, distance }
}

/**
 * Vertical fov for a canvas of `canvasAspect`, so that its centre, cropped to
 * `frameAspect` (cover, as a still is cut from the canvas), sees `fov`
 * vertically. A canvas at least as wide as the frame is cropped at its
 * sides and keeps `fov`; a narrower one is cropped top and bottom, so its
 * fov widens to match.
 */
export function cropFov({ canvasAspect, frameAspect, fov }: { canvasAspect: number; frameAspect: number; fov: number }) {
  if (!(canvasAspect > 0) || canvasAspect >= frameAspect) {
    return fov
  }

  const half = (fov * Math.PI) / 360
  return (Math.atan((Math.tan(half) * frameAspect) / canvasAspect) * 360) / Math.PI
}

/** The whole-garment views a presentation frames; the sleeve views frame their sleeve as before. */
export type PresentationPreset = 'front' | 'threeQuarter' | 'back' | 'orbit'

export function isPresentationPreset(preset: CameraPresetName): preset is PresentationPreset {
  return preset === 'front' || preset === 'threeQuarter' || preset === 'back' || preset === 'orbit'
}

/** The way a preset looks at the garment, from the garment towards the camera: the studio's own seats. */
export function presetDirection({ preset }: { preset: PresentationPreset }): [number, number, number] {
  return unit(minus(CAMERA_PRESET_POSITIONS[preset], STUDIO_CAMERA.target))
}

/**
 * The camera for a whole-garment view of `box` in a frame of `aspect`
 * (vertical `fov`). Orbit is the 3/4 view, framed for turning: the box as
 * it sweeps round (`turntableBox`), aimed on its axis.
 */
export function presentationView({
  box,
  preset,
  fov = STUDIO_CAMERA.fov,
  aspect,
  fill,
}: {
  box: Box
  preset: PresentationPreset
  fov?: number
  aspect: number
  fill?: number
}): FittedView {
  const orbit = preset === 'orbit'
  return fitCameraToBox({
    box: orbit ? turntableBox({ box }) : box,
    direction: presetDirection({ preset }),
    fov,
    aspect,
    fill,
    turntable: orbit,
  })
}

/** Chrome laid over a stage's top and bottom edges (a view bar, a button), as shares of its height. */
export type StageInsets = { top: number; bottom: number }

/** Whether two measured boxes are the same, give or take a couple of millimetres. */
export function sameBox(a: Box, b: Box, tolerance = 0.002) {
  return [0, 1, 2].every((axis) => Math.abs(a.min[axis]! - b.min[axis]!) < tolerance && Math.abs(a.max[axis]! - b.max[axis]!) < tolerance)
}

/**
 * The studio's live stage (beta audit, 6 Dec): `box` whole and centred in
 * what the stage leaves open between the chrome over its top and bottom
 * (`insets`), filling `PRESENTATION_FILL` of that, looking along
 * `direction` (from the garment towards the camera: a view's seat, the
 * sleeve views' too, so they show the whole garment from their side).
 * The open band is framed as a frame of its own, then the camera drops so
 * the band's middle is the garment's.
 */
export function stageView({
  box,
  direction,
  fov,
  aspect,
  insets = { top: 0, bottom: 0 },
  outline,
  fill = PRESENTATION_FILL,
  sideFill = PRESENTATION_SIDE_FILL,
}: {
  box: Box
  direction: Vec3
  fov: number
  aspect: number
  insets?: StageInsets
  /**
   * Points on the garment's surface (`presentedOutline`): framed instead of
   * the box's corners, which from a 3/4 view reach well past what is drawn,
   * and centred across too. The phone's stage passes them, with its fills.
   */
  outline?: readonly Vec3[]
  fill?: number
  sideFill?: number
}): FittedView {
  const open = Math.min(1, Math.max(0.4, 1 - insets.top - insets.bottom))
  const tan = Math.tan((fov * Math.PI) / 360)
  const fitted = fitCameraToBox({
    box,
    direction,
    fov: (Math.atan(tan * open) * 360) / Math.PI,
    aspect: aspect / open,
  })
  // The band's middle sits (bottom − top) of the half-height above the
  // frame's: the camera drops that far. Seen in perspective, near and far
  // corners move apart a little as it does, so the size and the drop are
  // settled again against the whole frame, a few times over.
  const byOutline = Boolean(outline && outline.length > 0)
  const points = byOutline ? outline! : boxCorners({ box })
  const toward = unit(minus(fitted.position, fitted.target))
  const { up, side } = frameReach({ points: [], position: fitted.position, target: fitted.target, fov, aspect })
  const middle = insets.bottom - insets.top
  let distance = fitted.distance
  let drop = middle * distance * tan
  // Only an outline is centred across: a box's corners already are, about its middle.
  let across = 0
  const seat = () => {
    const aim: [number, number, number] = [0, 1, 2].map((axis) => fitted.target[axis]! - up[axis]! * drop + side[axis]! * across) as [number, number, number]
    const position: [number, number, number] = [aim[0] + toward[0] * distance, aim[1] + toward[1] * distance, aim[2] + toward[2] * distance]
    return { position, target: aim, distance }
  }

  for (let pass = 0; pass < PASSES; pass += 1) {
    const view = seat()
    const reach = frameReach({ points, position: view.position, target: view.target, fov, aspect })
    if (byOutline) {
      across += ((reach.right + reach.left) / 2) * distance * tan * aspect
    }
    const half = byOutline ? (reach.right - reach.left) / 2 : Math.max(reach.right, -reach.left)
    distance *= Math.max((reach.top - reach.bottom) / 2 / (fill * open), half / sideFill)
    drop += (middle - (reach.top + reach.bottom) / 2) * distance * tan
  }

  return seat()
}

/**
 * Seat and aim for a still of the figure wearing the garment (`look_front`,
 * `look_back`): from the preset's direction, as close as fits `bounds`
 * (`figureStillBounds`) with the still's margin on every side, centred on
 * them. Every corner of the bounds is inside, so every vertex of the garment
 * is too. Null for the sleeve views, which frame their sleeve as before.
 */
export function figureStillSeat({
  preset,
  bounds,
  margin = STILL_FRAME.minMargin,
}: {
  preset: CameraPresetName
  bounds: Box
  margin?: number
}): { seat: [number, number, number]; target: [number, number, number] } | null {
  if (!isPresentationPreset(preset)) {
    return null
  }

  const fill = 1 - 2 * margin
  const view = fitCameraToBox({ box: bounds, direction: presetDirection({ preset }), fov: STUDIO_CAMERA.fov, aspect: STILL_FRAME.width / STILL_FRAME.height, fill, sideFill: fill })
  return { seat: view.position, target: view.target }
}
