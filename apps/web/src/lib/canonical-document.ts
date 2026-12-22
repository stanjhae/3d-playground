/**
 * Canonical design document, schema v2 (FLP F04).
 *
 * The 2D document is the source of truth: the renderer, saves and
 * publication all derive from it. This module is the single strict
 * validator shared by the browser and the API. It never repairs input —
 * unknown fields, unknown kinds, out-of-range or non-finite numbers all
 * fail with a path so callers can surface or migrate them explicitly.
 *
 * Coordinates are panel-normalized with a bottom-left origin: x grows
 * right, y grows up, both in [0, 1] across the panel's print region, and
 * map to atlas UV through `panelPointToUv` unchanged. Sizes (object scale,
 * stroke width, pattern period) are fractions of atlas width, as the
 * renderer already draws them. Angles are radians in (-π, π], positive
 * turning clockwise on screen. None of these carry a physical unit.
 * See docs/canonical-document.md.
 */

import { MOTIF_IDS, type MotifId } from './base-motifs.ts'
import { BLEND_LIMITS, GRADIENT_DIRECTIONS, GRADIENT_LIMITS, type GradientDirection } from './base-gradient.ts'
import {
  type GarmentShape,
  isNeutralShape,
  neutralShapeFor,
  SHAPE_FIELDS,
  SHAPE_LIMITS,
  type ShapeField,
  type ShapeLimits,
  shapeSpecFor,
} from './garment-shape-params.ts'
import { type CanonicalCustomFabric, checkCustomFabric } from './fabric-import/custom-fabric.ts'
import { BASE_FABRIC_IDS, type BaseFabricId } from './fabrics.ts'
import { type CanonicalPattern, checkPattern } from './pattern/pattern-document.ts'
import { garmentStartTrims } from './garment-start-trims.ts'
import { checkGarmentTrims, type GarmentTrims } from './trims/garment-trims.ts'
import {
  currentTemplateFor,
  isUpcomingTemplate,
  isUpcomingTemplateVersion,
  READABLE_TEMPLATE_IDS,
  resolveTemplate,
  TEMPLATE_IDS,
} from './template-manifest.ts'

export { TEMPLATE_IDS }

export const CANONICAL_SCHEMA_VERSION = 2

/** The tee's panels. Each template names its own; see `panelIdsOf`. */
export const CANONICAL_PANEL_IDS = ['front', 'back', 'left', 'right'] as const

/** A panel id from the document's template (`template.regions`). */
export type CanonicalPanelId = string

/** A key of `TEMPLATE_ARCHIVE` in template-manifest.ts. */
export type TemplateId = string

// 'gradient' (21 Dec): a build before it refuses a design with one, as it refuses any unknown kind.
// 'blend' (21 Dec, colour blend areas): likewise refused by every build before it.
export const BASE_KINDS = ['solid', 'stripes', 'check', 'motif', 'gradient', 'blend'] as const

export type BaseKind = (typeof BASE_KINDS)[number]

export const CANONICAL_LAYER_KINDS = ['paint', 'image', 'text', 'fill'] as const

export type CanonicalLayerKind = (typeof CANONICAL_LAYER_KINDS)[number]

export const CANONICAL_TEXT_FACES = ['display', 'sans', 'slab', 'condensed', 'script', 'marker', 'mono', 'blackletter'] as const

export type CanonicalTextFace = (typeof CANONICAL_TEXT_FACES)[number]

export const CANONICAL_LIMITS = {
  idLength: 64,
  nameLength: 40,
  textLength: 280,
  layersPerPanel: 40,
  strokesPerLayer: 2_000,
  pointsPerStroke: 4_096,
  minStrokeWidth: 0.002,
  maxStrokeWidth: 0.25,
  maxObjectScale: 1,
  minPatternPeriod: 0.02,
  maxPatternPeriod: 0.5,
  maxImageAspect: 20,
  maxIssues: 50,
  /** Panels a document on an upcoming template may name (pattern-reader R). */
  upcomingPanels: 8,
  /** One repeat of a `fill` layer, as a fraction of its panel's width (reader R2). */
  minFillTile: 0.05,
  maxFillTile: 1,
} as const

/** The cloth a `base.fabric` may name: a base preset of `fabrics.ts` (reader R2). */
export const CANONICAL_FABRIC_IDS = BASE_FABRIC_IDS

export type CanonicalFabricId = BaseFabricId

/** The patterns a `fill` layer may repeat; the base's own two. */
export const FILL_PATTERNS = ['stripes', 'check'] as const

export type FillPattern = (typeof FILL_PATTERNS)[number]

/** Stored numbers keep six decimals, so π itself rounds to this bound. */
export const MAX_ANGLE = 3.141593

/** Pinned garment template. Changing geometry means a new version. */
export type TemplateRef = {
  id: TemplateId
  version: number
}

export type Color = `#${string}`

/**
 * The garment's cloth (reader R2): a base preset id, on any kind of base.
 * Left out when unset, so a design without one hashes as it always did.
 */
type BaseFabric = {
  fabric?: CanonicalFabricId
  /**
   * An imported fabric (fabric import, 9 Dec; `fabric-import/custom-fabric.ts`):
   * its maps, repeat and drape. Needs `fabric` beside it, the closest preset,
   * which anything that can't draw the import draws instead.
   */
  customFabric?: CanonicalCustomFabric
}

export type SolidBase = BaseFabric & {
  kind: 'solid'
  color: Color
}

export type StripesBase = BaseFabric & {
  kind: 'stripes'
  colors: [Color, Color]
  period: number
  angle: number
}

export type CheckBase = BaseFabric & {
  kind: 'check'
  colors: [Color, Color]
  period: number
  /** Turn of the squares, radians in (−π, π]; left out when square to the cloth. */
  angle?: number
}

/** A two-colour motif (`base-motifs.ts`): dots, honeycomb, leopard and the rest. */
export type MotifBase = BaseFabric & {
  kind: 'motif'
  motif: MotifId
  colors: [Color, Color]
  period: number
  /** Turn of the motif, radians in (−π, π]; left out when upright, as older designs were. */
  angle?: number
}

/**
 * Two colours blended over the whole garment (21 Dec, `base-gradient.ts`):
 * the first where `direction` starts (the top, for 'down'), the second at
 * the other end, half and half at `midpoint` (0–1 along the way).
 */
export type GradientBase = BaseFabric & {
  kind: 'gradient'
  colors: [Color, Color]
  direction: GradientDirection
  midpoint: number
}

/** A colour point of a blend: a canonical panel point (as a layer's `x`, `y`) and its colour. */
export type CanonicalBlendPoint = {
  panel: CanonicalPanelId
  x: number
  y: number
  color: Color
}

/**
 * Colour blend areas (21 Dec, `base-gradient.ts`): two to six colour points
 * placed on the garment, the cloth blending smoothly between them. The
 * first point's colour is the cloth colour (what unprinted trim and older
 * pictures show).
 */
export type BlendBase = BaseFabric & {
  kind: 'blend'
  points: CanonicalBlendPoint[]
}

/** The patterned bases that repeat: they have a size and may turn. */
export type RepeatBase = StripesBase | CheckBase | MotifBase

export type GarmentBase = SolidBase | RepeatBase | GradientBase | BlendBase

/**
 * A base's cloth colour and its second colour: a solid's colour twice, a
 * blend's first two points', any other base's pair.
 */
export function basePair({ base }: { base: GarmentBase }): [Color, Color] {
  if (base.kind === 'solid') {
    return [base.color, base.color]
  }

  if (base.kind === 'blend') {
    return [base.points[0]!.color, (base.points[1] ?? base.points[0]!).color]
  }

  return base.colors
}

/** The cloth colour of any base: the colour under everything, and of unprinted trim. */
export function baseClothColor({ base }: { base: GarmentBase }): Color {
  return basePair({ base })[0]
}

/** The base with its cloth colour changed: a solid's colour, a blend's first point's, any other base's first colour. */
export function withClothColor({ base, color }: { base: GarmentBase; color: Color }): GarmentBase {
  if (base.kind === 'solid') {
    return { ...base, color }
  }

  if (base.kind === 'blend') {
    return { ...base, points: base.points.map((point, index) => (index === 0 ? { ...point, color } : point)) }
  }

  return { ...base, colors: [color, base.colors[1]] }
}

/** The base with its second colour changed (a blend's second point's); a solid is unchanged. */
export function withSecondColor({ base, color }: { base: GarmentBase; color: Color }): GarmentBase {
  if (base.kind === 'solid') {
    return base
  }

  if (base.kind === 'blend') {
    return { ...base, points: base.points.map((point, index) => (index === 1 ? { ...point, color } : point)) }
  }

  return { ...base, colors: [base.colors[0], color] }
}

export type BrushStroke = {
  id: string
  tool: 'brush'
  color: Color
  width: number
  opacity: number
  /** Flat [x0, y0, x1, y1, …] panel-normalized points. */
  points: number[]
  /** Pen pressure per point, 0–1; left out when the stroke has none. */
  pressures?: number[]
}

export type EraserStroke = {
  id: string
  tool: 'eraser'
  width: number
  points: number[]
  /** Pen pressure per point, 0–1; left out when the stroke has none. */
  pressures?: number[]
}

export type CanonicalStroke = BrushStroke | EraserStroke

type LayerCommon = {
  id: string
  visible: boolean
  opacity: number
  name?: string
  /** Can't be selected or moved on the panel; left out when unlocked. */
  locked?: true
}

/** Mirrored about the object's own axes; each is left out when off. */
type Flips = {
  flipX?: true
  flipY?: true
}

/**
 * Items in one group are picked and moved together (grouping, 1 Dec): they
 * share an id, on the same side. Left out of an item in no group.
 */
type Grouped = {
  group?: string
}

export type Placement = {
  x: number
  y: number
  scale: number
  rotation: number
  /**
   * Height when it differs from the width (reader R2): the object is
   * stretched along its own y axis. Same bounds as `scale`; left out when
   * uniform, so `scale` sizes both axes.
   */
  scaleY?: number
}

export type CanonicalPaintLayer = LayerCommon & {
  kind: 'paint'
  strokes: CanonicalStroke[]
}

export type CanonicalImageLayer = LayerCommon &
  Placement &
  Flips &
  Grouped & {
    kind: 'image'
    /** Immutable uploaded asset; bytes never live in the document. */
    assetId: string
    /**
     * Natural width / height of the asset. The image is contained in a
     * `scale`-sided square, so aspect 1 reproduces legacy square stamps.
     */
    aspect: number
    /**
     * Colour strength: 0 is black and white, 1 as uploaded (left out), up
     * to 2 for richer colour (tester, 22 Nov).
     */
    saturation?: number
    /**
     * A library graphic's colours swapped (2 Dec): each original fill or
     * stroke colour (lowercase #rrggbb) to the one it is drawn in. Left out
     * when the graphic keeps its own colours.
     */
    recolor?: Record<Color, Color>
  }

export type CanonicalTextLayer = LayerCommon &
  Placement &
  Flips &
  Grouped & {
    kind: 'text'
    content: string
    face: CanonicalTextFace
    color: Color
    /** Set along an arc, −1…1 (`text-curve.ts`); left out when straight. */
    curve?: number
    /** Extra room between letters, in ems (`TEXT_TRACKING`); left out at 0. */
    tracking?: number
    /** A line round each letter, under its fill; `width` in ems (`TEXT_OUTLINE_WIDTH`). */
    outline?: { color: Color; width: number }
    /** Set in the face's bold (`text-face-catalogue.ts`); left out when regular. */
    bold?: true
    /** Set in italic: the face's own, or slanted where it has none; left out when upright. */
    italic?: true
    /** A line under each line of the word; left out when there is none. */
    underline?: true
    /** How the lines of a word line up with each other; left out when centred. */
    align?: 'left' | 'right'
  }

/** How the lines of a word line up; centred is the default, and left out. */
export type TextAlign = 'left' | 'centre' | 'right'
export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'centre', 'right']

/** What a `fill` layer repeats: an uploaded image, or stripes or a check. */
export type FillSource =
  | {
      assetId: string
      /** Natural width / height of the asset, as on an image layer. */
      aspect: number
    }
  | {
      pattern: FillPattern
      /** Ground, then stripe (or check) colour, as on the base. */
      colors: [Color, Color]
    }

/**
 * A pattern covering its whole panel (reader R2), drawn in layer order and
 * clipped to the panel. It has no position: it is selected from the layer
 * list, never dragged on the panel.
 */
export type CanonicalFillLayer = LayerCommon & {
  kind: 'fill'
  source: FillSource
  /** One repeat, as a fraction of the panel's width. */
  tile: number
  /** Radians in (−π, π], positive clockwise, about the panel's centre. */
  rotation: number
  /** Phase along the pattern's own axes, as a fraction of one repeat; left out when 0. */
  offsetX?: number
  offsetY?: number
}

export type CanonicalLayer =
  | CanonicalPaintLayer
  | CanonicalImageLayer
  | CanonicalTextLayer
  | CanonicalFillLayer

/** Layers are ordered bottom to top. */
export type CanonicalPanel = {
  layers: CanonicalLayer[]
}

/**
 * Parametric shape (v1): the template's fields (`shapeSpecFor`; the tee's
 * five), each a fraction, 0 neutral, within the template's limits. Stored
 * only when one is off neutral, and only on a template with a shape map
 * (`templateHasShape`), so an unshaped design hashes as it always did.
 */
export type CanonicalShape = GarmentShape

/**
 * Colourways (2 Dec): the same design offered in other colours. The first
 * is the design as drawn, so it holds only its id and name; each other one
 * names its cloth (the base's colour, a patterned base's ground) and,
 * optionally, a print colour drawn in place of the design's own
 * (`printColourOf` in colourways.ts). See docs/canonical-document.md.
 */
export type CanonicalColourway = {
  id: string
  name: string
  cloth?: Color
  print?: Color
}

/** 2 to 4 colourways, or none: a single one is the design itself, so it is left out. */
export const COLOURWAY_LIMITS = { min: 2, max: 4, nameLength: 24 } as const

export type CanonicalDocument = {
  schemaVersion: typeof CANONICAL_SCHEMA_VERSION
  template: TemplateRef
  base: GarmentBase
  panels: Record<CanonicalPanelId, CanonicalPanel>
  /** Left out when neutral; see `CanonicalShape`. */
  shape?: CanonicalShape
  /**
   * Pattern mode (pattern v1): the garment as sewing-pattern pieces, draped
   * into the 3D garment. Present only on a design that uses it, and never
   * alongside `shape`: entering pattern mode folds the shape into the pieces.
   */
  pattern?: CanonicalPattern
  /** Left out unless the design offers 2 to 4; see `CanonicalColourway`. */
  colourways?: CanonicalColourway[]
  /**
   * The house figure the designer tried it on (`avatars.ts`), so the share
   * page shows it worn as the studio did. Left out when none was chosen, so
   * a design without one hashes as it always did. An id this build doesn't
   * know still reads (a later release may add figures); it's drawn without one.
   */
  avatar?: CanonicalAvatar
  /**
   * Trims anywhere (7 Dec): pockets, buttons and a collar on the garment
   * outside Pattern mode (`trims/garment-trims.ts`). Left out when there
   * are none, so a design without them hashes as it always did.
   */
  trims?: GarmentTrims
  /**
   * The stage's background (`backgrounds.ts`, client clip 14, 11 Dec): the
   * studio, the share page and the Virtual shoot show it. Left out for
   * White, the studio's own sweep, so a design without one hashes as it
   * always did. An id this build doesn't know still reads; it shows White.
   */
  background?: CanonicalBackground
}

export type CanonicalAvatar = { id: string }

export type CanonicalBackground = { id: string }

/** A figure id: lower-case words joined by hyphens, like the presets' (`atelier-tall`). */
export const AVATAR_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const AVATAR_ID_MAX = 64

/** The panels this document's template prints on, in template order. */
export function panelIdsOf({ document }: { document: Pick<CanonicalDocument, 'panels'> }) {
  return Object.keys(document.panels)
}

/** The panels a template prints on; the tee's when the template is unknown. */
export function templatePanelIds({ template }: { template: { id: string; version: number } }) {
  const resolved = resolveTemplate(template)

  if (resolved.ok) {
    return Object.keys(resolved.manifest.regions)
  }

  // A version a later release bakes keeps its template's panels (reader R2).
  return isUpcomingTemplateVersion(template)
    ? Object.keys(currentTemplateFor({ templateId: template.id }).regions)
    : [...CANONICAL_PANEL_IDS]
}

export type ValidationIssue = {
  path: string
  message: string
}

export type ValidationResult =
  | { ok: true; document: CanonicalDocument }
  | { ok: false; issues: ValidationIssue[] }

const ID_PATTERN = /^[A-Za-z0-9_-]+$/
const ASSET_ID_PATTERN = /^asset_[A-Za-z0-9_-]{8,64}$/
const COLOR_PATTERN = /^#[0-9a-f]{6}$/

type Context = {
  issues: ValidationIssue[]
  ids: Set<string>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  )
}

function report({
  context,
  path,
  message,
}: {
  context: Context
  path: string
  message: string
}) {
  if (context.issues.length < CANONICAL_LIMITS.maxIssues) {
    context.issues.push({ path, message })
  }
}

function checkRecord({
  context,
  value,
  path,
  required,
  optional = [],
}: {
  context: Context
  value: unknown
  path: string
  required: readonly string[]
  optional?: readonly string[]
}): Record<string, unknown> | null {
  if (!isRecord(value)) {
    report({ context, path, message: 'expected an object' })
    return null
  }

  const allowed = new Set([...required, ...optional])

  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      report({ context, path: `${path}.${key}`, message: 'unknown field' })
    }
  }

  for (const key of required) {
    if (!(key in value)) {
      report({ context, path: `${path}.${key}`, message: 'required' })
    }
  }

  return value
}

function checkNumber({
  context,
  value,
  path,
  min,
  max,
  minExclusive = false,
  integer = false,
}: {
  context: Context
  value: unknown
  path: string
  min: number
  max: number
  minExclusive?: boolean
  integer?: boolean
}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    report({ context, path, message: 'expected a finite number' })
    return
  }

  if (integer && !Number.isInteger(value)) {
    report({ context, path, message: 'expected an integer' })
    return
  }

  const belowMin = minExclusive ? value <= min : value < min

  if (belowMin || value > max) {
    const lower = minExclusive ? `(${min}` : `[${min}`
    report({ context, path, message: `out of range ${lower}, ${max}]` })
  }
}

function checkEnum({
  context,
  value,
  path,
  options,
}: {
  context: Context
  value: unknown
  path: string
  options: readonly string[]
}) {
  if (typeof value !== 'string' || !options.includes(value)) {
    report({
      context,
      path,
      message: `expected one of ${options.join(', ')}`,
    })
  }
}

function checkColor({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) {
    report({ context, path, message: 'expected lowercase #rrggbb' })
  }
}

function checkBoolean({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (typeof value !== 'boolean') {
    report({ context, path, message: 'expected a boolean' })
  }
}

function checkId({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > CANONICAL_LIMITS.idLength ||
    !ID_PATTERN.test(value)
  ) {
    report({ context, path, message: 'expected a stable id' })
    return
  }

  if (context.ids.has(value)) {
    report({ context, path, message: `duplicate id ${value}` })
    return
  }

  context.ids.add(value)
}

function checkArray({
  context,
  value,
  path,
  max,
}: {
  context: Context
  value: unknown
  path: string
  max: number
}): unknown[] | null {
  if (!Array.isArray(value)) {
    report({ context, path, message: 'expected an array' })
    return null
  }

  if (value.length > max) {
    report({ context, path, message: `more than ${max} items` })
    return null
  }

  return value
}

function checkTemplate({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  const template = checkRecord({ context, value, path, required: ['id', 'version'] })

  if (!template) {
    return
  }

  checkEnum({ context, value: template.id, path: `${path}.id`, options: READABLE_TEMPLATE_IDS })
  checkNumber({
    context,
    value: template.version,
    path: `${path}.version`,
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
    integer: true,
  })
}

function checkAvatar({ context, value, path }: { context: Context; value: unknown; path: string }) {
  const avatar = checkRecord({ context, value, path, required: ['id'] })

  if (avatar && 'id' in avatar && (typeof avatar.id !== 'string' || avatar.id.length > AVATAR_ID_MAX || !AVATAR_ID_PATTERN.test(avatar.id))) {
    report({ context, path: `${path}.id`, message: 'expected a figure id' })
  }
}

function checkBackground({ context, value, path }: { context: Context; value: unknown; path: string }) {
  const background = checkRecord({ context, value, path, required: ['id'] })

  if (
    background &&
    'id' in background &&
    (typeof background.id !== 'string' || background.id.length > AVATAR_ID_MAX || !AVATAR_ID_PATTERN.test(background.id))
  ) {
    report({ context, path: `${path}.id`, message: 'expected a background id' })
  }
}

function checkColorPair({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (!Array.isArray(value) || value.length !== 2) {
    report({ context, path, message: 'expected two colors' })
    return
  }

  value.forEach((color, index) => {
    checkColor({ context, value: color, path: `${path}[${index}]` })
  })
}

/**
 * A check's or motif's optional turn (2 Dec). Upright leaves it out, so a
 * design saved before it hashes as it always did.
 */
/**
 * A graphic's colour swaps: lowercase #rrggbb to #rrggbb, at most
 * `IMAGE_RECOLOR_MAX`. One form per look: no swap of a colour for itself,
 * and none at all leaves the field out.
 */
function checkRecolor({ context, value, path }: { context: Context; value: unknown; path: string }) {
  if (!isRecord(value)) {
    report({ context, path, message: 'expected an object of colours' })
    return
  }

  const entries = Object.entries(value)

  if (entries.length === 0) {
    report({ context, path, message: 'empty; leave it out' })
    return
  }

  if (entries.length > IMAGE_RECOLOR_MAX) {
    report({ context, path, message: `more than ${IMAGE_RECOLOR_MAX} colours` })
    return
  }

  for (const [from, to] of entries) {
    if (!COLOR_PATTERN.test(from)) {
      report({ context, path: `${path}.${from}`, message: 'key: expected lowercase #rrggbb' })
      continue
    }

    checkColor({ context, value: to, path: `${path}.${from}` })

    if (to === from) {
      report({ context, path: `${path}.${from}`, message: 'the same colour; leave it out' })
    }
  }
}

function checkBaseAngle({ context, value, path }: { context: Context; value: Record<string, unknown>; path: string }) {
  if (!('angle' in value)) {
    return
  }

  checkNumber({ context, value: value.angle, path: `${path}.angle`, min: -MAX_ANGLE, max: MAX_ANGLE, minExclusive: true })

  if (value.angle === 0) {
    report({ context, path: `${path}.angle`, message: 'equal to 0; leave it out' })
  }
}

function checkBase({
  context,
  value,
  path,
  panels,
}: {
  context: Context
  value: unknown
  path: string
  /** The document's panels, which a blend's points must name. */
  panels: readonly string[]
}) {
  if (!isRecord(value)) {
    report({ context, path, message: 'expected an object' })
    return
  }

  const known = typeof value.kind === 'string' && (BASE_KINDS as readonly string[]).includes(value.kind)

  if ('fabric' in value && known) {
    checkEnum({ context, value: value.fabric, path: `${path}.fabric`, options: CANONICAL_FABRIC_IDS })
  }

  if ('customFabric' in value && known) {
    checkCustomFabric({ value: value.customFabric, path: `${path}.customFabric`, report: (at, message) => report({ context, path: at, message }) })

    // The preset beside it is what older paths draw; one form per look.
    if (!('fabric' in value)) {
      report({ context, path: `${path}.fabric`, message: 'required with customFabric (its closest preset)' })
    }
  }

  if (value.kind === 'solid') {
    if (checkRecord({ context, value, path, required: ['kind', 'color'], optional: ['fabric', 'customFabric'] })) {
      checkColor({ context, value: value.color, path: `${path}.color` })
    }
    return
  }

  if (value.kind === 'gradient') {
    if (!checkRecord({ context, value, path, required: ['kind', 'colors', 'direction', 'midpoint'], optional: ['fabric', 'customFabric'] })) {
      return
    }

    checkColorPair({ context, value: value.colors, path: `${path}.colors` })
    checkEnum({ context, value: value.direction, path: `${path}.direction`, options: GRADIENT_DIRECTIONS })
    checkNumber({
      context,
      value: value.midpoint,
      path: `${path}.midpoint`,
      min: GRADIENT_LIMITS.minMidpoint,
      max: GRADIENT_LIMITS.maxMidpoint,
    })
    return
  }

  if (value.kind === 'blend') {
    if (!checkRecord({ context, value, path, required: ['kind', 'points'], optional: ['fabric', 'customFabric'] })) {
      return
    }

    const points = checkArray({ context, value: value.points, path: `${path}.points`, max: BLEND_LIMITS.maxPoints })

    if (!points) {
      return
    }

    if (points.length < BLEND_LIMITS.minPoints) {
      report({ context, path: `${path}.points`, message: `fewer than ${BLEND_LIMITS.minPoints} points` })
    }

    points.forEach((point, index) => {
      const at = `${path}.points[${index}]`

      if (!checkRecord({ context, value: point, path: at, required: ['panel', 'x', 'y', 'color'] })) {
        return
      }

      const entry = point as Record<string, unknown>
      checkEnum({ context, value: entry.panel, path: `${at}.panel`, options: panels })
      checkNumber({ context, value: entry.x, path: `${at}.x`, min: 0, max: 1 })
      checkNumber({ context, value: entry.y, path: `${at}.y`, min: 0, max: 1 })
      checkColor({ context, value: entry.color, path: `${at}.color` })
    })
    return
  }

  if (value.kind === 'motif') {
    if (!checkRecord({ context, value, path, required: ['kind', 'motif', 'colors', 'period'], optional: ['fabric', 'customFabric', 'angle'] })) {
      return
    }

    checkBaseAngle({ context, value, path })

    checkEnum({ context, value: value.motif, path: `${path}.motif`, options: MOTIF_IDS })
    checkColorPair({ context, value: value.colors, path: `${path}.colors` })
    checkNumber({
      context,
      value: value.period,
      path: `${path}.period`,
      min: CANONICAL_LIMITS.minPatternPeriod,
      max: CANONICAL_LIMITS.maxPatternPeriod,
    })
    return
  }

  if (value.kind === 'stripes' || value.kind === 'check') {
    const required =
      value.kind === 'stripes'
        ? ['kind', 'colors', 'period', 'angle']
        : ['kind', 'colors', 'period']

    if (!checkRecord({ context, value, path, required, optional: value.kind === 'check' ? ['fabric', 'customFabric', 'angle'] : ['fabric', 'customFabric'] })) {
      return
    }

    if (value.kind === 'check') {
      checkBaseAngle({ context, value, path })
    }

    checkColorPair({ context, value: value.colors, path: `${path}.colors` })
    checkNumber({
      context,
      value: value.period,
      path: `${path}.period`,
      min: CANONICAL_LIMITS.minPatternPeriod,
      max: CANONICAL_LIMITS.maxPatternPeriod,
    })

    if (value.kind === 'stripes') {
      checkNumber({
        context,
        value: value.angle,
        path: `${path}.angle`,
        min: -MAX_ANGLE,
        max: MAX_ANGLE,
        minExclusive: true,
      })
    }
    return
  }

  checkEnum({ context, value: value.kind, path: `${path}.kind`, options: BASE_KINDS })
}

function checkPoints({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  const points = checkArray({
    context,
    value,
    path,
    max: CANONICAL_LIMITS.pointsPerStroke * 2,
  })

  if (!points) {
    return
  }

  if (points.length < 2 || points.length % 2 !== 0) {
    report({ context, path, message: 'expected x, y pairs' })
    return
  }

  for (let index = 0; index < points.length; index += 1) {
    const coordinate = points[index]

    if (
      typeof coordinate !== 'number' ||
      !Number.isFinite(coordinate) ||
      coordinate < 0 ||
      coordinate > 1
    ) {
      report({
        context,
        path: `${path}[${index}]`,
        message: 'expected a finite number in [0, 1]',
      })
      return
    }
  }
}

function checkStroke({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (!isRecord(value)) {
    report({ context, path, message: 'expected an object' })
    return
  }

  if (value.tool !== 'brush' && value.tool !== 'eraser') {
    checkEnum({
      context,
      value: value.tool,
      path: `${path}.tool`,
      options: ['brush', 'eraser'],
    })
    return
  }

  const required =
    value.tool === 'brush'
      ? ['id', 'tool', 'color', 'width', 'opacity', 'points']
      : ['id', 'tool', 'width', 'points']

  if (!checkRecord({ context, value, path, required, optional: ['pressures'] })) {
    return
  }

  checkId({ context, value: value.id, path: `${path}.id` })
  checkNumber({
    context,
    value: value.width,
    path: `${path}.width`,
    min: CANONICAL_LIMITS.minStrokeWidth,
    max: CANONICAL_LIMITS.maxStrokeWidth,
  })
  checkPoints({ context, value: value.points, path: `${path}.points` })

  if ('pressures' in value) {
    checkPressures({ context, value: value.pressures, points: value.points, path: `${path}.pressures` })
  }

  if (value.tool === 'brush') {
    checkColor({ context, value: value.color, path: `${path}.color` })
    checkNumber({ context, value: value.opacity, path: `${path}.opacity`, min: 0, max: 1 })
  }
}

/** One pressure per point, each in [0, 1]. */
function checkPressures({
  context,
  value,
  points,
  path,
}: {
  context: Context
  value: unknown
  points: unknown
  path: string
}) {
  const pressures = checkArray({ context, value, path, max: CANONICAL_LIMITS.pointsPerStroke })

  if (!pressures) {
    return
  }

  if (!Array.isArray(points) || pressures.length * 2 !== points.length) {
    report({ context, path, message: 'expected one pressure per point' })
    return
  }

  const bad = pressures.findIndex(
    (pressure) => typeof pressure !== 'number' || !Number.isFinite(pressure) || pressure < 0 || pressure > 1,
  )

  if (bad !== -1) {
    report({ context, path: `${path}[${bad}]`, message: 'expected a finite number in [0, 1]' })
  }
}

function checkPlacement({
  context,
  value,
  path,
}: {
  context: Context
  value: Record<string, unknown>
  path: string
}) {
  checkNumber({ context, value: value.x, path: `${path}.x`, min: 0, max: 1 })
  checkNumber({ context, value: value.y, path: `${path}.y`, min: 0, max: 1 })
  checkNumber({
    context,
    value: value.scale,
    path: `${path}.scale`,
    min: 0,
    max: CANONICAL_LIMITS.maxObjectScale,
    minExclusive: true,
  })
  checkNumber({
    context,
    value: value.rotation,
    path: `${path}.rotation`,
    min: -MAX_ANGLE,
    max: MAX_ANGLE,
    minExclusive: true,
  })

  if ('scaleY' in value) {
    checkNumber({
      context,
      value: value.scaleY,
      path: `${path}.scaleY`,
      min: 0,
      max: CANONICAL_LIMITS.maxObjectScale,
      minExclusive: true,
    })

    // One form per look: a uniform object leaves `scaleY` out.
    if (value.scaleY === value.scale) {
      report({ context, path: `${path}.scaleY`, message: 'equal to scale; leave it out' })
    }
  }
}

/** A fill's repeat: an uploaded image, or one of the base's two patterns. */
function checkFillSource({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (!isRecord(value)) {
    report({ context, path, message: 'expected an object' })
    return
  }

  if ('assetId' in value) {
    if (!checkRecord({ context, value, path, required: ['assetId', 'aspect'] })) {
      return
    }

    if (typeof value.assetId !== 'string' || !ASSET_ID_PATTERN.test(value.assetId)) {
      report({ context, path: `${path}.assetId`, message: 'expected an asset id' })
    }

    checkNumber({
      context,
      value: value.aspect,
      path: `${path}.aspect`,
      min: 1 / CANONICAL_LIMITS.maxImageAspect,
      max: CANONICAL_LIMITS.maxImageAspect,
    })
    return
  }

  if ('pattern' in value) {
    if (!checkRecord({ context, value, path, required: ['pattern', 'colors'] })) {
      return
    }

    checkEnum({ context, value: value.pattern, path: `${path}.pattern`, options: FILL_PATTERNS })
    checkColorPair({ context, value: value.colors, path: `${path}.colors` })
    return
  }

  report({ context, path, message: 'expected an assetId or a pattern' })
}

function checkFill({
  context,
  value,
  path,
}: {
  context: Context
  value: Record<string, unknown>
  path: string
}) {
  checkFillSource({ context, value: value.source, path: `${path}.source` })
  checkNumber({
    context,
    value: value.tile,
    path: `${path}.tile`,
    min: CANONICAL_LIMITS.minFillTile,
    max: CANONICAL_LIMITS.maxFillTile,
  })
  checkNumber({
    context,
    value: value.rotation,
    path: `${path}.rotation`,
    min: -MAX_ANGLE,
    max: MAX_ANGLE,
    minExclusive: true,
  })

  // A phase of 0 is written as no phase, and a whole repeat is 0 again.
  for (const offset of ['offsetX', 'offsetY'] as const) {
    if (offset in value) {
      checkNumber({ context, value: value[offset], path: `${path}.${offset}`, min: 0, max: 1, minExclusive: true })

      if (value[offset] === 1) {
        report({ context, path: `${path}.${offset}`, message: 'a whole repeat; leave it out' })
      }
    }
  }
}

const LAYER_COMMON_FIELDS = ['id', 'kind', 'visible', 'opacity'] as const
const PLACEMENT_FIELDS = ['x', 'y', 'scale', 'rotation'] as const

const LAYER_FIELDS: Record<CanonicalLayerKind, readonly string[]> = {
  paint: [...LAYER_COMMON_FIELDS, 'strokes'],
  image: [...LAYER_COMMON_FIELDS, ...PLACEMENT_FIELDS, 'assetId', 'aspect'],
  text: [...LAYER_COMMON_FIELDS, ...PLACEMENT_FIELDS, 'content', 'face', 'color'],
  fill: [...LAYER_COMMON_FIELDS, 'source', 'tile', 'rotation'],
}

/** The richest colour an image may be given (`saturation`); 0 is black and white. */
export const IMAGE_SATURATION_MAX = 2

/** Colours a graphic's recolour may swap: more than any library graphic has. */
export const IMAGE_RECOLOR_MAX = 32

/** Strongest curve of a word: all the way round (`text-curve.ts`). */
export const TEXT_CURVE_MAX = 1

/** Letter spacing of a word, in ems: a little tighter up to very open (1 Dec). */
export const TEXT_TRACKING = { min: -0.1, max: 0.5 } as const

/** Outline of a word, in ems of its size (1 Dec). */
export const TEXT_OUTLINE_WIDTH = { min: 0.02, max: 0.2 } as const

const LAYER_OPTIONAL_FIELDS: Record<CanonicalLayerKind, readonly string[]> = {
  paint: ['name', 'locked'],
  image: ['name', 'locked', 'flipX', 'flipY', 'scaleY', 'saturation', 'group', 'recolor'],
  text: ['name', 'locked', 'flipX', 'flipY', 'scaleY', 'curve', 'group', 'tracking', 'outline', 'bold', 'italic', 'underline', 'align'],
  fill: ['name', 'locked', 'offsetX', 'offsetY'],
}

function checkLayer({
  context,
  value,
  path,
}: {
  context: Context
  value: unknown
  path: string
}) {
  if (!isRecord(value)) {
    report({ context, path, message: 'expected an object' })
    return
  }

  const kind = value.kind

  if (kind !== 'paint' && kind !== 'image' && kind !== 'text' && kind !== 'fill') {
    checkEnum({
      context,
      value: kind,
      path: `${path}.kind`,
      options: CANONICAL_LAYER_KINDS,
    })
    return
  }

  if (
    !checkRecord({
      context,
      value,
      path,
      required: LAYER_FIELDS[kind],
      optional: LAYER_OPTIONAL_FIELDS[kind],
    })
  ) {
    return
  }

  // Flags are written only when on, so a document has one form per look.
  for (const flag of ['locked', 'flipX', 'flipY'] as const) {
    if (flag in value && value[flag] !== true) {
      report({ context, path: `${path}.${flag}`, message: 'expected true, or left out' })
    }
  }

  if (kind === 'image' && 'saturation' in value) {
    checkNumber({ context, value: value.saturation, path: `${path}.saturation`, min: 0, max: IMAGE_SATURATION_MAX })

    // One form per look: an image as uploaded leaves it out.
    if (value.saturation === 1) {
      report({ context, path: `${path}.saturation`, message: 'equal to 1; leave it out' })
    }
  }

  if (kind === 'image' && 'recolor' in value) {
    checkRecolor({ context, value: value.recolor, path: `${path}.recolor` })
  }

  if (kind === 'text' && 'curve' in value) {
    checkNumber({ context, value: value.curve, path: `${path}.curve`, min: -TEXT_CURVE_MAX, max: TEXT_CURVE_MAX })

    // One form per look: a straight word leaves it out.
    if (value.curve === 0) {
      report({ context, path: `${path}.curve`, message: 'equal to 0; leave it out' })
    }
  }

  checkId({ context, value: value.id, path: `${path}.id` })

  if (kind === 'text' && 'tracking' in value) {
    checkNumber({ context, value: value.tracking, path: `${path}.tracking`, min: TEXT_TRACKING.min, max: TEXT_TRACKING.max })

    // One form per look: even spacing leaves it out.
    if (value.tracking === 0) {
      report({ context, path: `${path}.tracking`, message: 'equal to 0; leave it out' })
    }
  }

  // One form per look: a style that is off, or centred lines, leave the field out.
  for (const flag of ['bold', 'italic', 'underline'] as const) {
    if (kind === 'text' && flag in value && value[flag] !== true) {
      report({ context, path: `${path}.${flag}`, message: 'expected true; leave it out when off' })
    }
  }

  if (kind === 'text' && 'align' in value && value.align !== 'left' && value.align !== 'right') {
    report({ context, path: `${path}.align`, message: "expected 'left' or 'right'; leave it out when centred" })
  }

  if (kind === 'text' && 'outline' in value) {
    const outline = value.outline

    if (!isRecord(outline) || !checkRecord({ context, value: outline, path: `${path}.outline`, required: ['color', 'width'], optional: [] })) {
      report({ context, path: `${path}.outline`, message: 'expected { color, width }' })
    } else {
      checkColor({ context, value: outline.color, path: `${path}.outline.color` })
      checkNumber({ context, value: outline.width, path: `${path}.outline.width`, min: TEXT_OUTLINE_WIDTH.min, max: TEXT_OUTLINE_WIDTH.max })
    }
  }

  // Shared by every member, so its form is checked, not its uniqueness.
  if (
    'group' in value &&
    (typeof value.group !== 'string' ||
      value.group.length === 0 ||
      value.group.length > CANONICAL_LIMITS.idLength ||
      !ID_PATTERN.test(value.group))
  ) {
    report({ context, path: `${path}.group`, message: 'expected a group id' })
  }

  checkBoolean({ context, value: value.visible, path: `${path}.visible` })
  checkNumber({ context, value: value.opacity, path: `${path}.opacity`, min: 0, max: 1 })

  if ('name' in value) {
    const name = value.name

    if (
      typeof name !== 'string' ||
      name.trim().length === 0 ||
      name.length > CANONICAL_LIMITS.nameLength
    ) {
      report({
        context,
        path: `${path}.name`,
        message: `expected 1–${CANONICAL_LIMITS.nameLength} characters`,
      })
    }
  }

  if (kind === 'paint') {
    const strokes = checkArray({
      context,
      value: value.strokes,
      path: `${path}.strokes`,
      max: CANONICAL_LIMITS.strokesPerLayer,
    })

    strokes?.forEach((stroke, index) => {
      checkStroke({ context, value: stroke, path: `${path}.strokes[${index}]` })
    })
    return
  }

  if (kind === 'fill') {
    checkFill({ context, value, path })
    return
  }

  checkPlacement({ context, value, path })

  if (kind === 'image') {
    if (typeof value.assetId !== 'string' || !ASSET_ID_PATTERN.test(value.assetId)) {
      report({ context, path: `${path}.assetId`, message: 'expected an asset id' })
    }

    checkNumber({
      context,
      value: value.aspect,
      path: `${path}.aspect`,
      min: 1 / CANONICAL_LIMITS.maxImageAspect,
      max: CANONICAL_LIMITS.maxImageAspect,
    })
    return
  }

  if (
    typeof value.content !== 'string' ||
    value.content.trim().length === 0 ||
    value.content.length > CANONICAL_LIMITS.textLength
  ) {
    report({
      context,
      path: `${path}.content`,
      message: `expected 1–${CANONICAL_LIMITS.textLength} characters`,
    })
  }

  checkEnum({
    context,
    value: value.face,
    path: `${path}.face`,
    options: CANONICAL_TEXT_FACES,
  })
  checkColor({ context, value: value.color, path: `${path}.color` })
}

function checkPanels({
  context,
  value,
  path,
  panelIds,
}: {
  context: Context
  value: unknown
  path: string
  panelIds: readonly string[]
}) {
  const panels = checkRecord({ context, value, path, required: panelIds })

  if (!panels) {
    return
  }

  for (const panelId of panelIds) {
    const panelPath = `${path}.${panelId}`

    if (!(panelId in panels)) {
      continue
    }

    const panel = checkRecord({
      context,
      value: panels[panelId],
      path: panelPath,
      required: ['layers'],
    })

    if (!panel) {
      continue
    }

    const layers = checkArray({
      context,
      value: panel.layers,
      path: `${panelPath}.layers`,
      max: CANONICAL_LIMITS.layersPerPanel,
    })

    layers?.forEach((layer, index) => {
      checkLayer({ context, value: layer, path: `${panelPath}.layers[${index}]` })
    })
  }
}

function checkShape({
  context,
  value,
  path,
  template,
}: {
  context: Context
  value: unknown
  path: string
  template: unknown
}) {
  const ref = template as { id?: unknown; version?: unknown } | undefined
  const known = typeof ref?.id === 'string' && typeof ref.version === 'number'
  const spec = known ? shapeSpecFor({ template: { id: ref.id as string, version: ref.version as number } }) : null
  // Without a shape map, the fields are checked as the tee's (shape v1).
  const fields: readonly ShapeField[] = spec?.fields ?? SHAPE_FIELDS
  const limits: ShapeLimits = spec?.limits ?? SHAPE_LIMITS
  const shape = checkRecord({ context, value, path, required: fields })

  if (!shape) {
    return
  }

  for (const field of fields) {
    if (field in shape) {
      checkNumber({ context, value: shape[field], path: `${path}.${field}`, ...limits[field]! })
    }
  }

  // One form per look: a neutral shape is written as no shape.
  if (isNeutralShape({ shape: shape as GarmentShape })) {
    report({ context, path, message: 'neutral; leave it out' })
  }

  if (known && !spec) {
    report({ context, path, message: 'this template has no shape' })
  }
}

/** A colourway's name: 1 to `nameLength` characters, trimmed, no control characters. */
export function isColourwayName({ value }: { value: unknown }): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= COLOURWAY_LIMITS.nameLength &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- refusing control characters is the point
    !/[\u0000-\u001f\u007f]/.test(value)
  )
}

/**
 * 2 to 4 colourways. The first is the design as drawn: an id and a name
 * only. Each other one names its cloth, and may name a print colour.
 */
function checkColourways({ context, value, path }: { context: Context; value: unknown; path: string }) {
  if (!Array.isArray(value)) {
    report({ context, path, message: 'expected an array' })
    return
  }

  if (value.length < COLOURWAY_LIMITS.min || value.length > COLOURWAY_LIMITS.max) {
    report({
      context,
      path,
      message: `expected ${COLOURWAY_LIMITS.min} to ${COLOURWAY_LIMITS.max} colourways; leave out a single one`,
    })
    return
  }

  value.forEach((entry, index) => {
    const entryPath = `${path}[${index}]`
    const first = index === 0
    const colourway = checkRecord({
      context,
      value: entry,
      path: entryPath,
      required: first ? ['id', 'name'] : ['id', 'name', 'cloth'],
      optional: first ? [] : ['print'],
    })

    if (!colourway) {
      return
    }

    checkId({ context, value: colourway.id, path: `${entryPath}.id` })

    if (!isColourwayName({ value: colourway.name })) {
      report({ context, path: `${entryPath}.name`, message: `expected 1–${COLOURWAY_LIMITS.nameLength} characters, trimmed` })
    }

    if ('cloth' in colourway) {
      checkColor({ context, value: colourway.cloth, path: `${entryPath}.cloth` })
    }

    if ('print' in colourway) {
      checkColor({ context, value: colourway.print, path: `${entryPath}.print` })
    }
  })
}

/**
 * The template's panels when its id and version resolve, else the tee's. An
 * upcoming template's panels aren't known to this build, so the document's
 * own are taken, as long as there are 1 to `upcomingPanels` of them with
 * stable ids.
 */
function panelIdsForValidation({ context, template, panels }: { context: Context; template: unknown; panels: unknown }) {
  const ref = template as { id?: unknown; version?: unknown } | undefined

  if (isUpcomingTemplate({ templateId: ref?.id }) && isRecord(panels)) {
    const ids = Object.keys(panels)

    if (ids.length === 0 || ids.length > CANONICAL_LIMITS.upcomingPanels) {
      report({ context, path: '$.panels', message: `expected 1 to ${CANONICAL_LIMITS.upcomingPanels} panels` })
    }

    for (const panelId of ids) {
      if (panelId.length > CANONICAL_LIMITS.idLength || !ID_PATTERN.test(panelId)) {
        report({ context, path: `$.panels.${panelId}`, message: 'expected a stable panel id' })
      }
    }

    return ids
  }

  return typeof ref?.id === 'string' && typeof ref.version === 'number'
    ? templatePanelIds({ template: { id: ref.id, version: ref.version } })
    : [...CANONICAL_PANEL_IDS]
}

export function validateCanonicalDocument({
  value,
}: {
  value: unknown
}): ValidationResult {
  const context: Context = { issues: [], ids: new Set() }

  const root = checkRecord({
    context,
    value,
    path: '$',
    required: ['schemaVersion', 'template', 'base', 'panels'],
    optional: ['shape', 'pattern', 'colourways', 'avatar', 'trims', 'background'],
  })

  if (root) {
    if (
      'schemaVersion' in root &&
      root.schemaVersion !== CANONICAL_SCHEMA_VERSION
    ) {
      report({
        context,
        path: '$.schemaVersion',
        message: `expected ${CANONICAL_SCHEMA_VERSION}`,
      })
    }

    if ('template' in root) {
      checkTemplate({ context, value: root.template, path: '$.template' })
    }

    if ('base' in root) {
      checkBase({ context, value: root.base, path: '$.base', panels: isRecord(root.panels) ? Object.keys(root.panels) : [] })
    }

    if ('panels' in root) {
      checkPanels({
        context,
        value: root.panels,
        path: '$.panels',
        panelIds: panelIdsForValidation({ context, template: root.template, panels: root.panels }),
      })
    }

    if ('shape' in root) {
      checkShape({ context, value: root.shape, path: '$.shape', template: root.template })
    }

    if ('avatar' in root) {
      checkAvatar({ context, value: root.avatar, path: '$.avatar' })
    }

    if ('background' in root) {
      checkBackground({ context, value: root.background, path: '$.background' })
    }

    if ('pattern' in root) {
      if ('shape' in root) {
        report({ context, path: '$.pattern', message: 'a pattern replaces the shape; store one or the other' })
      }

      checkPattern({
        value: root.pattern,
        path: '$.pattern',
        panels: isRecord(root.panels) ? Object.keys(root.panels) : [],
        templateId: (root.template as { id?: unknown } | undefined)?.id,
        report: (path, message) => report({ context, path, message }),
      })
    }

    if ('colourways' in root) {
      checkColourways({ context, value: root.colourways, path: '$.colourways' })
    }

    if ('trims' in root) {
      checkGarmentTrims({
        value: root.trims,
        path: '$.trims',
        panels: isRecord(root.panels) ? Object.keys(root.panels) : [],
        report: (path, message) => report({ context, path, message }),
      })
    }
  }

  if (context.issues.length > 0) {
    return { ok: false, issues: context.issues }
  }

  return { ok: true, document: value as CanonicalDocument }
}

export function createEmptyCanonicalDocument({
  templateId = 'tee-crew-short',
  version,
}: {
  templateId?: TemplateId
  /** A specific version (tests of an older template); default: the current one. */
  version?: number
} = {}): CanonicalDocument {
  const pinned = version === undefined ? null : resolveTemplate({ id: templateId, version })
  const manifest = pinned?.ok ? pinned.manifest : currentTemplateFor({ templateId })
  const template = { id: manifest.id, version: manifest.version }
  // A jacket whose model is only its body starts with its collar and fastening as trims.
  const trims = garmentStartTrims({ template })

  return {
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    template,
    // The template's own material colour, so an untouched garment renders as before.
    base: { kind: 'solid', color: manifest.material.color as `#${string}` },
    panels: Object.fromEntries(
      Object.keys(manifest.regions).map((panel) => [panel, { layers: [] }]),
    ),
    ...(trims ? { trims } : {}),
  }
}

/**
 * Bring a stored document to the current form before validating it (shape
 * v1). Documents saved before shapes have no `shape`, which reads as
 * neutral, so they pass through unchanged; a neutral or partial `shape`
 * block (as an older writer or hand edit could leave) is folded to the one
 * stored form: dropped when neutral, missing fields filled with 0. Anything
 * else is left for the validator to refuse. Pure: returns a new object only
 * when something changed.
 */
export function migrateCanonicalDocument({ value }: { value: unknown }): unknown {
  if (!isRecord(value) || !('shape' in value)) {
    return value
  }

  const shape = value.shape

  if (shape === null || shape === undefined) {
    const { shape: _dropped, ...rest } = value
    return rest
  }

  const template = isRecord(value.template) ? value.template : null
  const spec =
    template && typeof template.id === 'string' && typeof template.version === 'number'
      ? shapeSpecFor({ template: { id: template.id, version: template.version } })
      : null
  // Without a shape map, the fields are read as the tee's (shape v1).
  const fields: readonly string[] = spec?.fields ?? SHAPE_FIELDS

  if (!isRecord(shape) || Object.keys(shape).some((key) => !fields.includes(key))) {
    return value
  }

  if (isNeutralShape({ shape: shape as GarmentShape })) {
    const { shape: _dropped, ...rest } = value
    return rest
  }

  const filled = Object.fromEntries(fields.map((field) => [field, field in shape ? shape[field] : 0]))
  return { ...value, shape: filled }
}

/** Migrate, then validate: how every stored document is read. */
export function readCanonicalDocument({ value }: { value: unknown }): ValidationResult {
  return validateCanonicalDocument({ value: migrateCanonicalDocument({ value }) })
}

/** The document's shape, its template's neutral one (the tee's without a map) when it stores none. */
export function shapeOf({ document }: { document: Pick<CanonicalDocument, 'shape' | 'template'> }): CanonicalShape {
  const spec = shapeSpecFor({ template: document.template })
  return document.shape ?? (spec ? neutralShapeFor({ spec }) : Object.fromEntries(SHAPE_FIELDS.map((field) => [field, 0])))
}

/**
 * Atlas-relative size of an image layer: contained in a `scale`-sided
 * square, longest side equal to `scale`. Aspect 1 is the legacy square.
 * A stretched image (`scaleY`, reader R2) takes its height from `scaleY`
 * by the same rule, its width still from `scale`.
 */
export function imageBox({
  scale,
  scaleY = scale,
  aspect,
}: {
  scale: number
  scaleY?: number
  aspect: number
}) {
  return aspect >= 1
    ? { width: scale, height: scaleY / aspect }
    : { width: scale * aspect, height: scaleY }
}

/** The asset a layer draws, if any: an image's, or an image fill's (reader R2). */
export function layerAssetId({ layer }: { layer: CanonicalLayer }): string | null {
  if (layer.kind === 'image') {
    return layer.assetId
  }

  if (layer.kind === 'fill' && 'assetId' in layer.source) {
    return layer.source.assetId
  }

  return null
}
