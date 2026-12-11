import { type BackgroundId, DEFAULT_BACKGROUND, stageBackground } from '../backgrounds'
import { exportFileName } from '../design-export'
import { type Box, type FittedView, type Vec3, boxCentre, fitCameraToBox } from '../fit-camera'
import { STUDIO_CAMERA } from '../studio-camera'

/**
 * The virtual model shoot (FLV2-09 pilot, `docs/decisions.md` 9 Dec): the
 * design on a figure, from a few angles, on a backdrop with its own light,
 * beside the flat artwork, so a designer can judge whether a render is
 * useful before anything is automated. Everything here is plain data and
 * maths, unit tested; drawing is in `render-shot.ts` and `contact-sheet.ts`.
 */

/** Said on every shot and the sheet, in the picture itself: a render is never passed off as a photo. */
export const SHOOT_CAPTION = 'Virtual shoot. A render of the design, not a photo of a made garment'

/** Each shot's size: 4:5 portrait, about 1600 px on the long side. */
export const SHOT_SIZE = { width: 1280, height: 1600 } as const

/** The most shots one shoot takes: enough for a contact sheet, few enough to stay quick. */
export const MAX_SHOTS = 6

export type ShootAngleId = 'front' | 'three-quarter' | 'side' | 'back' | 'detail'

export type ShootAngle = {
  id: ShootAngleId
  label: string
  /** From what is framed towards the camera; only its direction counts. */
  direction: Vec3
  /** The close detail frames the front print, not the whole figure. */
  detail: boolean
}

/**
 * The angles, in the order a sheet shows them. The figure faces +z, so the
 * side view looks from +x at the wearer's left. Each sits a little above
 * eye level, as the studio's own views do.
 */
export const SHOOT_ANGLES: readonly ShootAngle[] = [
  { id: 'front', label: 'Front', direction: [0, 0.14, 1], detail: false },
  { id: 'three-quarter', label: 'Three-quarter', direction: [0.62, 0.16, 0.78], detail: false },
  { id: 'side', label: 'Side', direction: [1, 0.14, 0], detail: false },
  { id: 'back', label: 'Back', direction: [0, 0.14, -1], detail: false },
  { id: 'detail', label: 'Front detail', direction: [0, 0.06, 1], detail: true },
] as const

export const DEFAULT_ANGLES: readonly ShootAngleId[] = ['front', 'three-quarter', 'side', 'back', 'detail']

/**
 * The angles to shoot, in sheet order whatever order they were ticked in,
 * each once, unknown ids dropped, at most `MAX_SHOTS`.
 */
export function shotList({ picked }: { picked: readonly string[] }): ShootAngle[] {
  const wanted = new Set(picked)
  return SHOOT_ANGLES.filter((angle) => wanted.has(angle.id)).slice(0, MAX_SHOTS)
}

/** Where the print sits on a side, as shares of the panel (0 to 1, from its top left). */
export type PrintSpot = { x: number; y: number }

/**
 * The middle of the front's print: the centre of the visible graphics and
 * text on the front panel, each counted by its size, or null when the
 * front has none (paint and fills have no one place to frame).
 */
export function frontPrintSpot({
  layers,
}: {
  layers: readonly { kind: string; panel?: string; visible?: boolean; x?: number; y?: number; scale?: number }[]
}): PrintSpot | null {
  let weight = 0
  let x = 0
  let y = 0

  for (const layer of layers) {
    if (layer.panel !== 'front' || layer.visible === false || (layer.kind !== 'graphic' && layer.kind !== 'text')) {
      continue
    }

    const size = Math.max(0.01, layer.scale ?? 0.1)
    weight += size
    x += (layer.x ?? 0.5) * size
    y += (layer.y ?? 0.5) * size
  }

  return weight > 0 ? { x: x / weight, y: y / weight } : null
}

/**
 * The part of the garment a detail shot frames: a close box on its front,
 * only the front half of its depth, so the camera comes in close. Half the
 * garment's width (sleeves stick out, so the torso is narrower than the
 * box) and about half its height. Centred on the print when it is known
 * (the front panel runs from the shoulders to the hem, across about half
 * the sleeves-out width), else where a chest print sits. Kept inside the
 * garment.
 */
export function detailBox({ garment, print = null }: { garment: Box; print?: PrintSpot | null }): Box {
  const [cx, , cz] = boxCentre({ box: garment })
  const width = garment.max[0] - garment.min[0]
  const height = garment.max[1] - garment.min[1]
  const halfWidth = Math.min(width * 0.22, height * 0.3)
  const halfHeight = height * 0.24
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high))
  // Seen from the front, the panel's left is on the camera's left: world −x.
  const centreX = print ? clamp(cx + (print.x - 0.5) * width * 0.5, garment.min[0] + halfWidth, garment.max[0] - halfWidth) : cx
  const centreY = clamp(
    garment.max[1] - (print ? print.y : 0.38) * height,
    garment.min[1] + halfHeight,
    garment.max[1] - halfHeight * 0.5,
  )

  return {
    min: [centreX - halfWidth, centreY - halfHeight, cz],
    max: [centreX + halfWidth, centreY + halfHeight, garment.max[2]],
  }
}

/**
 * Where the camera sits for one angle: the whole of `subject` (the figure
 * head to toe, or the garment alone) framed as the share stage frames a
 * design, or for the detail, the front of `garment` filling more of the
 * frame. `aspect` is the shot's width ÷ height.
 */
export function shotView({
  angle,
  subject,
  garment,
  print = null,
  aspect,
  fov = STUDIO_CAMERA.fov,
}: {
  angle: ShootAngle
  subject: Box
  garment: Box
  /** Where the front's print is (`frontPrintSpot`), for the detail. */
  print?: PrintSpot | null
  aspect: number
  fov?: number
}): FittedView {
  if (angle.detail) {
    return fitCameraToBox({ box: detailBox({ garment, print }), direction: angle.direction, fov, aspect, fill: 0.9, sideFill: 0.9 })
  }

  // A little more room than a product still: a contact sheet reads better with air round the figure.
  return fitCameraToBox({ box: subject, direction: angle.direction, fov, aspect, fill: 0.78, sideFill: 0.8 })
}

/** Turn round the upright axis, in degrees, of a direction (0 = from the front, +z). */
export function azimuthOf({ direction }: { direction: Vec3 }) {
  return (Math.atan2(direction[0], direction[2]) * 180) / Math.PI
}

/** One of the studio's lights, as a shot sets it. Its place is relative to the camera. */
export type RigLight = {
  color: string
  intensity: number
  /** Degrees round the figure from the camera's side: 0 is beside the camera, 90 to its right. */
  azimuth: number
  /** Degrees above level. */
  elevation: number
}

/**
 * How a shot lights the scene. The studio's own lights are reused, not
 * added to (a new light would make three.js recompile every material, twice
 * a shot): a hemisphere, the key (the one that casts shadows), a fill and a
 * rim. The rig turns with the camera, as a photographer's does, so the back
 * is lit like the front.
 */
export type LightRig = {
  exposure: number
  environment: number
  hemisphere: { sky: string; ground: string; intensity: number }
  key: RigLight
  fill: RigLight
  rim: RigLight
}

export type ShootBackdropId = BackgroundId

export type ShootBackdrop = {
  id: ShootBackdropId
  label: string
  /** Top to bottom, as a sweep: there's no floor edge or horizon. */
  stops: readonly (readonly [number, string])[]
  /** A blurred picture (Forest, Beach) drawn over the sweep, filling the shot. */
  image?: string
  /** A soft pool of light behind the figure, or none. */
  glow: { color: string; strength: number } | null
  rig: LightRig
}

/** The studio's own light, for the plain backdrops. */
const STUDIO_RIG: LightRig = {
  exposure: 0.84,
  environment: 0.72,
  hemisphere: { sky: '#ffffff', ground: '#d8d6d2', intensity: 0.4 },
  key: { color: '#fffaf2', intensity: 1.9, azimuth: 38, elevation: 42 },
  fill: { color: '#eef1f6', intensity: 1.0, azimuth: -55, elevation: 12 },
  rim: { color: '#ffffff', intensity: 1.1, azimuth: 165, elevation: 35 },
}

/** Daylight, for the outdoor pictures: sun from high up, sky in the shade. */
const DAYLIGHT_RIG: LightRig = {
  exposure: 0.92,
  environment: 1.05,
  hemisphere: { sky: '#cfe3f5', ground: '#8f9a7c', intensity: 0.6 },
  key: { color: '#fff4de', intensity: 2.4, azimuth: 55, elevation: 58 },
  fill: { color: '#9ec7ea', intensity: 0.65, azimuth: -70, elevation: 15 },
  rim: { color: '#ffe2b0', intensity: 0.7, azimuth: 150, elevation: 25 },
}

function shootLabel({ id }: { id: BackgroundId }) {
  return stageBackground({ id }).label
}

/**
 * The backdrops, each with its light: the stage's own five (`backgrounds.ts`,
 * client clip 14, 11 Dec), so a shoot can be taken on the background the
 * design was saved with. The sweeps are drawn in 2D under the render (the
 * scene is drawn see-through); Forest and Beach draw their picture over it.
 */
export const SHOOT_BACKDROPS: readonly ShootBackdrop[] = [
  {
    id: 'black',
    label: shootLabel({ id: 'black' }),
    stops: [
      [0, '#3a3a3d'],
      [1, '#151517'],
    ],
    // A little light behind the figure, so a dark garment keeps its edge.
    glow: { color: 'rgba(255, 255, 255, 0.16)', strength: 0.7 },
    rig: { ...STUDIO_RIG, rim: { color: '#ffffff', intensity: 1.6, azimuth: 165, elevation: 35 } },
  },
  {
    id: 'white',
    label: shootLabel({ id: 'white' }),
    // Not pure white: a white garment would lose its edges (as on the stage).
    stops: [
      [0, '#fbfbfa'],
      [0.72, '#f1f1ef'],
      [1, '#e4e4e1'],
    ],
    glow: null,
    rig: STUDIO_RIG,
  },
  {
    id: 'grey',
    label: shootLabel({ id: 'grey' }),
    stops: [
      [0, '#c9cacb'],
      [0.7, '#b4b6b8'],
      [1, '#9fa1a3'],
    ],
    glow: { color: 'rgba(255, 255, 255, 0.45)', strength: 0.6 },
    rig: {
      exposure: 0.8,
      environment: 0.6,
      hemisphere: { sky: '#eef0f2', ground: '#9fa1a3', intensity: 0.34 },
      key: { color: '#fff8ee', intensity: 2.1, azimuth: 45, elevation: 38 },
      fill: { color: '#e4e6e8', intensity: 0.7, azimuth: -60, elevation: 10 },
      rim: { color: '#ffffff', intensity: 1.4, azimuth: -150, elevation: 40 },
    },
  },
  {
    id: 'forest',
    label: shootLabel({ id: 'forest' }),
    stops: [
      [0, '#7fae70'],
      [1, '#2f4a29'],
    ],
    image: stageBackground({ id: 'forest' }).image,
    glow: null,
    rig: { ...DAYLIGHT_RIG, hemisphere: { sky: '#e4f0d8', ground: '#5a7a44', intensity: 0.6 } },
  },
  {
    id: 'beach',
    label: shootLabel({ id: 'beach' }),
    stops: [
      [0, '#4a8fcf'],
      [1, '#e6c36c'],
    ],
    image: stageBackground({ id: 'beach' }).image,
    glow: null,
    rig: { ...DAYLIGHT_RIG, hemisphere: { sky: '#cfe3f5', ground: '#e6c36c', intensity: 0.6 } },
  },
] as const

export function shootBackdrop({ id }: { id: string }): ShootBackdrop {
  return SHOOT_BACKDROPS.find((backdrop) => backdrop.id === id) ?? SHOOT_BACKDROPS.find((backdrop) => backdrop.id === DEFAULT_BACKGROUND)!
}

/**
 * Where a rig light goes for a camera looking along `direction` (from the
 * subject towards the camera), `distance` from `centre`: its azimuth is
 * measured from the camera's side, so it turns with the camera.
 */
export function rigLightPosition({
  light,
  direction,
  centre,
  distance = 4,
}: {
  light: Pick<RigLight, 'azimuth' | 'elevation'>
  direction: Vec3
  centre: Vec3
  distance?: number
}): [number, number, number] {
  const turn = ((azimuthOf({ direction }) + light.azimuth) * Math.PI) / 180
  const rise = (light.elevation * Math.PI) / 180
  const across = Math.cos(rise) * distance

  return [centre[0] + Math.sin(turn) * across, centre[1] + Math.sin(rise) * distance, centre[2] + Math.cos(turn) * across]
}

/** The three answers to the pilot's one question (`shoot_rated`). */
export const SHOOT_RATINGS = [
  { id: 'useful', label: 'Useful for my work' },
  { id: 'needs_realism', label: 'Needs more realism' },
  { id: 'not_useful', label: 'Not useful' },
] as const

export type ShootRating = (typeof SHOOT_RATINGS)[number]['id']

/** What `shoot_taken` carries: counts and catalogue ids only, never the design. */
export function shootTakenProperties({ shots, backdrop, figure }: { shots: number; backdrop: ShootBackdropId; figure: string | null }) {
  return { shots, backdrop, figure: figure ?? 'none' }
}

/**
 * `fashion-leader-summer-tee-shoot-front-2026-12-09.png`: named as the other
 * downloads are (`exportFileName`), with the shot's part in place of the kind.
 */
export function shootFileName({ title, part, date }: { title: string; part: string; date: Date }) {
  return exportFileName({ title, kind: '3d', date }).replace(/-3d-(\d{4}-\d{2}-\d{2})\.png$/, `-shoot-${part}-$1.png`)
}
