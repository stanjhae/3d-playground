import type { GradientDirection } from './base-gradient.ts'
import { MOTIF_IDS } from './base-motifs.ts'
import type { GarmentShape } from './garment-shape-params.ts'
import type { CanonicalPattern } from './pattern/pattern-document.ts'
import {
  type Design,
  type GarmentId,
  type MaterialOverride,
  resolveGarmentId,
} from './design-schema.ts'
import { isSafeLayerSrc, sanitizeArtMap } from './look-thumbnail.ts'
import type { GarmentTrims } from './trims/garment-trims.ts'

/** The tee's render panels; v1 documents only ever use these. */
export const PANEL_IDS = ['front', 'back', 'left', 'right'] as const

/**
 * A render panel. The tee's are `PANEL_IDS`; a template-built garment's
 * are its canonical panel ids (`template-manifest.ts`).
 */
export type PanelId = string

/** Legacy panel id from drafts published before four-sided panels. */
const LEGACY_PANEL_ALIASES: Record<string, PanelId> = {
  sleeve: 'left',
}

const OPPOSITE_PANELS: Record<PanelId, PanelId> = {
  front: 'back',
  back: 'front',
  left: 'right',
  right: 'left',
}

export function oppositePanel({ panel }: { panel: PanelId }): PanelId {
  return OPPOSITE_PANELS[panel]
}

export const LAYER_KINDS = ['paint', 'graphic', 'text', 'art', 'pattern'] as const

export type LayerKind = (typeof LAYER_KINDS)[number]

export const STROKE_TOOLS = ['brush', 'eraser', 'fill'] as const

export type StrokeTool = (typeof STROKE_TOOLS)[number]

export const TEXT_FACES = ['display', 'sans', 'slab', 'condensed', 'script', 'marker', 'mono', 'blackletter'] as const

export type TextFace = (typeof TEXT_FACES)[number]

export const NECK_IDS = ['crew', 'v'] as const

export type NeckId = (typeof NECK_IDS)[number]

export const HEM_IDS = ['crop', 'long'] as const

export type HemId = (typeof HEM_IDS)[number]

export const SLEEVE_IDS = ['short', 'long'] as const

export type SleeveId = (typeof SLEEVE_IDS)[number]

export const PATTERN_IDS = ['stripe', 'check', 'gradient', ...MOTIF_IDS] as const

export type PatternId = (typeof PATTERN_IDS)[number]

export type StrokePoint = {
  x: number
  y: number
  p?: number
}

export type Stroke = {
  id: string
  panel: PanelId
  points: StrokePoint[]
  color: string
  width: number
  tool: StrokeTool
}

export type PaintLayer = {
  id: string
  kind: 'paint'
  visible: boolean
  strokes: Stroke[]
  label?: string
  /** Whole-layer opacity; absent means 1 (#158). */
  opacity?: number
  /** Can't be drawn into, erased or cleared until unlocked; absent when unlocked. */
  locked?: true
}

/**
 * How a panel's atlas rectangle lies on the garment (template @3 and later).
 * `stretchY` is the atlas height that looks as long on the cloth as one unit
 * of atlas width; `panelAspect` is the panel's true width / height.
 */
export type PanelSurface = {
  stretchY: number
  panelAspect: number
  /** The panel's atlas rectangle, on template-built garments (else `DEFAULT_PANEL_UV`). */
  uv?: { u0: number; v0: number; u1: number; v1: number }
}

export type GraphicLayer = {
  id: string
  kind: 'graphic'
  panel: PanelId
  src: string
  x: number
  y: number
  scale: number
  /** Height scale when stretched (canonical `scaleY`, reader R2); absent means `scale`. */
  scaleY?: number
  /** Colour strength (canonical `saturation`): 0 black and white; absent as uploaded. */
  saturation?: number
  /** A library SVG's colours swapped, original to new (canonical `recolor`); absent keeps its own. */
  recolor?: Record<string, string>
  rotation: number
  opacity: number
  color?: string
  visible: boolean
  label?: string
  /** Natural width / height of an uploaded image; absent means square. */
  aspect?: number
  /** Absent on older templates, which draw in atlas proportions. */
  surface?: PanelSurface
  /**
   * The asset has no bytes to draw (`src` is empty): the atlas draws a
   * hatched placeholder at the layer's box instead (#154).
   */
  missing?: true
  /** Mirrored about the object's own axes. */
  flipX?: boolean
  flipY?: boolean
  /** Picked and moved together with the others sharing it, on its side (grouping). */
  group?: string
  /** Can't be selected on the panel or changed until unlocked; absent when unlocked. */
  locked?: true
}

export type TextLayer = {
  id: string
  kind: 'text'
  panel: PanelId
  content: string
  face: TextFace
  color: string
  x: number
  y: number
  scale: number
  /** Height scale when stretched (canonical `scaleY`, reader R2); absent means `scale`. */
  scaleY?: number
  /** Set along an arc, −1…1 (canonical `curve`); absent is straight. */
  curve?: number
  /** Extra room between letters, in ems (canonical `tracking`); absent is even. */
  tracking?: number
  /** A line round each letter, under its fill; width in ems (canonical `outline`). */
  outline?: { color: string; width: number }
  /** Set in the face's bold (canonical `bold`); absent is regular. */
  bold?: true
  /** Set in italic, the face's own or slanted (canonical `italic`); absent is upright. */
  italic?: true
  /** A line under each line (canonical `underline`); absent is none. */
  underline?: true
  /** How its lines line up (canonical `align`); absent is centred. */
  align?: 'left' | 'right'
  rotation: number
  opacity: number
  visible: boolean
  label?: string
  /** Absent on older templates, which draw in atlas proportions. */
  surface?: PanelSurface
  /** Mirrored about the object's own axes. */
  flipX?: boolean
  flipY?: boolean
  /** Picked and moved together with the others sharing it, on its side (grouping). */
  group?: string
  /** Can't be selected on the panel or changed until unlocked; absent when unlocked. */
  locked?: true
}

/**
 * A pattern covering its whole panel (canonical `fill`, reader R2), in
 * render space. Projected from v2 only: the v1 parser has no such kind.
 */
export type FillLayer = {
  id: string
  kind: 'fill'
  panel: PanelId
  source:
    | { kind: 'image'; src: string; aspect: number; missing?: true }
    | { kind: 'pattern'; patternId: 'stripe' | 'check'; colors: [string, string] }
  /** One repeat, as a fraction of the panel's atlas width. */
  tile: number
  rotation: number
  /** Phase as a fraction of one repeat along the pattern's own axes; absent is 0. */
  offsetX?: number
  offsetY?: number
  opacity: number
  visible: boolean
  label?: string
  /** Absent on older templates, which draw in atlas proportions. */
  surface?: PanelSurface
  locked?: true
}

export type ArtLayer = {
  id: string
  kind: 'art'
  src: string
  locked: true
  visible: boolean
  label?: string
}

export type PatternLayer = {
  id: string
  kind: 'pattern'
  patternId: PatternId
  panel: PanelId
  color: string
  x: number
  y: number
  scale: number
  rotation: number
  opacity: number
  visible: boolean
  label?: string
  /**
   * One stripe + gap repeat, as a fraction of atlas width, drawn at the
   * atlas's own resolution (the canonical base `period`, #161). Absent
   * keeps the legacy stamp: a 64px tile scaled to the stamp.
   */
  period?: number
  /**
   * A base stripe or check on a template that places its panels in one
   * print space (`frame`, the tee's `@6`): the pattern covers the whole
   * panel and is phased from that space's origin rather than the stamp's
   * corner, at the canonical `angle`, so it lines up across the side seams.
   * `mirrorX` says the panel renders mirrored (render x = 1 − canonical x).
   */
  garmentPhase?: { frame: { x0: number; x1: number; y0: number; y1: number }; mirrorX: boolean; angle: number }
  /**
   * A gradient base (21 Dec, `base-gradient.ts`): the panel is filled with
   * the blend, read from where each pixel sits on the whole garment. With a
   * print space (`print-space.ts`) the atlas places it; else, on a template
   * whose panels carry a `frame`, the frame and the garment's `box` (the
   * union of every panel's frame) do; else the panel's own rectangle.
   */
  gradient?: {
    colors: [string, string]
    direction: GradientDirection
    midpoint: number
    /**
     * Colour blend areas (21 Dec): the colour points, each on a render panel
     * at a render panel point. With them the blend is by nearness to each
     * point (`base-gradient.ts`); `colors`, `direction` and `midpoint` then
     * only say what a build without points draws instead.
     */
    points?: Array<{ panel: string; x: number; y: number; color: string }>
    /** With `points` on a template whose panels carry frames: every render panel's frame, so a point is placed on its own panel. */
    framesByPanel?: Record<string, { frame: { x0: number; x1: number; y0: number; y1: number }; mirrorX: boolean }>
    frame?: { x0: number; x1: number; y0: number; y1: number }
    box?: { x0: number; x1: number; y0: number; y1: number }
    mirrorX?: boolean
  }
}

export type DesignLayer =
  | PaintLayer
  | GraphicLayer
  | TextLayer
  | ArtLayer
  | PatternLayer
  | FillLayer

export type StructuralParams = {
  neck?: NeckId
  hem?: HemId
  sleeve?: SleeveId
}

export type DesignDocument = {
  garmentId: GarmentId
  garmentVersion: number
  structural: StructuralParams
  overrides: MaterialOverride[]
  layers: DesignLayer[]
  /** True width / height of each panel; absent on older templates (6:7). */
  panelAspects?: Partial<Record<PanelId, number>>
  /**
   * Atlas rectangle of each panel, for template-built garments. Absent for
   * the tee and v1 documents, which use `DEFAULT_PANEL_UV`.
   */
  panelUv?: Record<PanelId, { u0: number; v0: number; u1: number; v1: number }>
  /** Print atlas size in pixels, for template-built garments (else 512). */
  atlasSize?: number
  /** The model a template-built garment renders on (else the garment's own). */
  modelSrc?: string
  /** Where a template-built garment stands, for the camera (`studio-camera.ts`). */
  modelFrame?: ModelFrame
  /** Parametric shape for the 3D model (`garment-shape.ts`); absent when neutral. */
  shape?: GarmentShape
  /**
   * Pattern mode: the garment is these pieces sewn and draped (`PatternGarment`),
   * printed through each piece's frame. Absent when the design has no pattern.
   */
  pattern?: PatternRender
  /**
   * Trims anywhere (`trims/garment-trims.ts`), on render panels: dressed on
   * the garment by `GarmentTrims`. Absent when the design has none.
   */
  trims?: GarmentTrims
}

/** What the renderer needs to drape and print a pattern (frames come from its template). */
export type PatternRender = {
  pattern: CanonicalPattern
  /** Canonical panel → the render panel whose atlas rectangle it prints in. */
  renderPanels: Record<string, PanelId>
}

/** A real model's extent and its sleeves (by side), in metres. */
export type ModelFrame = {
  min: [number, number, number]
  max: [number, number, number]
  /** Sleeve panel centres by render panel, the sleeve presets' names (`left` is the wearer's right). */
  sleeves: { left?: [number, number, number]; right?: [number, number, number] }
}

const PANEL_ID_SET = new Set<string>(PANEL_IDS)
const LAYER_KIND_SET = new Set<string>(LAYER_KINDS)
const STROKE_TOOL_SET = new Set<string>(STROKE_TOOLS)
const TEXT_FACE_SET = new Set<string>(TEXT_FACES)
const NECK_ID_SET = new Set<string>(NECK_IDS)
const HEM_ID_SET = new Set<string>(HEM_IDS)
const SLEEVE_ID_SET = new Set<string>(SLEEVE_IDS)
const PATTERN_ID_SET = new Set<string>(PATTERN_IDS)

export function createObjectId({ prefix }: { prefix: string }) {
  const entropy =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

  return `${prefix}-${entropy}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

function asString({ value, fallback = '' }: { value: unknown; fallback?: string }) {
  return typeof value === 'string' ? value : fallback
}

function asNumber({
  value,
  fallback,
}: {
  value: unknown
  fallback: number
}) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asBoolean({
  value,
  fallback,
}: {
  value: unknown
  fallback: boolean
}) {
  return typeof value === 'boolean' ? value : fallback
}

function parsePanelId({ value }: { value: unknown }): PanelId {
  const raw = asString({ value })
  const aliased = LEGACY_PANEL_ALIASES[raw]

  if (aliased) {
    return aliased
  }

  return PANEL_ID_SET.has(raw) ? (raw as PanelId) : 'front'
}

function parseOpacity({ value }: { value: unknown }) {
  return Math.min(
    1,
    Math.max(0, asNumber({ value, fallback: 1 })),
  )
}

function parseLabel({ value }: { value: unknown }): string | undefined {
  const label = asString({ value }).trim().slice(0, 40)
  return label.length > 0 ? label : undefined
}

/** Locks are kept only when on, so an unlocked layer reads as it always did. */
function parseLocked({ value }: { value: unknown }): { locked?: true } {
  return value === true ? { locked: true } : {}
}

function parseStrokePoint({ value }: { value: unknown }): StrokePoint | null {
  if (!isRecord(value)) {
    return null
  }

  const x = asNumber({ value: value.x, fallback: Number.NaN })
  const y = asNumber({ value: value.y, fallback: Number.NaN })

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null
  }

  const point: StrokePoint = { x, y }
  const pressure = asNumber({ value: value.p, fallback: Number.NaN })

  if (Number.isFinite(pressure)) {
    point.p = pressure
  }

  return point
}

function parseStroke({ value }: { value: unknown }): Stroke | null {
  if (!isRecord(value)) {
    return null
  }

  const id = asString({ value: value.id }).trim()
  const color = asString({ value: value.color }).trim()
  const tool = asString({ value: value.tool })

  if (!id || !color || !Array.isArray(value.points)) {
    return null
  }

  const points = value.points
    .map((point) => parseStrokePoint({ value: point }))
    .filter((point): point is StrokePoint => point !== null)

  return {
    id,
    panel: parsePanelId({ value: value.panel }),
    points,
    color,
    width: Math.max(0.002, asNumber({ value: value.width, fallback: 0.02 })),
    tool: STROKE_TOOL_SET.has(tool) ? (tool as StrokeTool) : 'brush',
  }
}

function parsePaintLayer({
  record,
  id,
}: {
  record: Record<string, unknown>
  id: string
}): PaintLayer {
  const strokes = Array.isArray(record.strokes)
    ? record.strokes
        .map((value) => parseStroke({ value }))
        .filter((stroke): stroke is Stroke => stroke !== null)
    : []

  return {
    id,
    kind: 'paint',
    visible: asBoolean({ value: record.visible, fallback: true }),
    strokes,
    ...(parseLabel({ value: record.label })
      ? { label: parseLabel({ value: record.label }) }
      : {}),
    ...(record.opacity !== undefined && parseOpacity({ value: record.opacity }) < 1
      ? { opacity: parseOpacity({ value: record.opacity }) }
      : {}),
    ...parseLocked({ value: record.locked }),
  }
}

function parseGraphicLayer({
  record,
  id,
}: {
  record: Record<string, unknown>
  id: string
}): GraphicLayer | null {
  const src = asString({ value: record.src }).trim()

  if (!isSafeLayerSrc({ src })) {
    return null
  }

  const color = asString({ value: record.color }).trim()

  return {
    id,
    kind: 'graphic',
    panel: parsePanelId({ value: record.panel }),
    src,
    x: asNumber({ value: record.x, fallback: 0.5 }),
    y: asNumber({ value: record.y, fallback: 0.5 }),
    scale: asNumber({ value: record.scale, fallback: 0.32 }),
    rotation: asNumber({ value: record.rotation, fallback: 0 }),
    opacity: parseOpacity({ value: record.opacity }),
    ...(color ? { color } : {}),
    visible: asBoolean({ value: record.visible, fallback: true }),
    ...(parseLabel({ value: record.label })
      ? { label: parseLabel({ value: record.label }) }
      : {}),
    ...parseLocked({ value: record.locked }),
  }
}

function parseTextLayer({
  record,
  id,
}: {
  record: Record<string, unknown>
  id: string
}): TextLayer | null {
  const content = asString({ value: record.content })
  const face = asString({ value: record.face, fallback: 'display' })

  return {
    id,
    kind: 'text',
    panel: parsePanelId({ value: record.panel }),
    content,
    face: TEXT_FACE_SET.has(face) ? (face as TextFace) : 'display',
    color: asString({ value: record.color, fallback: '#1a1c22' }),
    x: asNumber({ value: record.x, fallback: 0.5 }),
    y: asNumber({ value: record.y, fallback: 0.42 }),
    scale: asNumber({ value: record.scale, fallback: 0.12 }),
    rotation: asNumber({ value: record.rotation, fallback: 0 }),
    opacity: parseOpacity({ value: record.opacity }),
    visible: asBoolean({ value: record.visible, fallback: true }),
    ...(parseLabel({ value: record.label })
      ? { label: parseLabel({ value: record.label }) }
      : {}),
    ...parseLocked({ value: record.locked }),
  }
}

function parseArtLayer({
  record,
  id,
}: {
  record: Record<string, unknown>
  id: string
}): ArtLayer | null {
  const src = sanitizeArtMap({ artMap: asString({ value: record.src }).trim() })

  if (!src) {
    return null
  }

  return {
    id,
    kind: 'art',
    src,
    locked: true,
    visible: asBoolean({ value: record.visible, fallback: true }),
    ...(parseLabel({ value: record.label })
      ? { label: parseLabel({ value: record.label }) }
      : {}),
  }
}

export function parseLayer({ value }: { value: unknown }): DesignLayer | null {
  if (!isRecord(value)) {
    return null
  }

  const kind = asString({ value: value.kind })
  const id = asString({ value: value.id }).trim()

  if (!id || !LAYER_KIND_SET.has(kind)) {
    return null
  }

  if (kind === 'paint') {
    return parsePaintLayer({ record: value, id })
  }

  if (kind === 'graphic') {
    return parseGraphicLayer({ record: value, id })
  }

  if (kind === 'text') {
    return parseTextLayer({ record: value, id })
  }

  if (kind === 'pattern') {
    return parsePatternLayer({ record: value, id })
  }

  return parseArtLayer({ record: value, id })
}

function parsePatternLayer({
  record,
  id,
}: {
  record: Record<string, unknown>
  id: string
}): PatternLayer | null {
  const patternId = asString({ value: record.patternId })

  if (!PATTERN_ID_SET.has(patternId)) {
    return null
  }

  return {
    id,
    kind: 'pattern',
    patternId: patternId as PatternId,
    panel: parsePanelId({ value: record.panel }),
    color: asString({ value: record.color, fallback: '#1a1c22' }),
    x: asNumber({ value: record.x, fallback: 0.5 }),
    y: asNumber({ value: record.y, fallback: 0.5 }),
    scale: asNumber({ value: record.scale, fallback: 0.42 }),
    rotation: asNumber({ value: record.rotation, fallback: 0 }),
    opacity: parseOpacity({ value: record.opacity }),
    visible: asBoolean({ value: record.visible, fallback: true }),
    ...(parseLabel({ value: record.label })
      ? { label: parseLabel({ value: record.label }) }
      : {}),
    ...(typeof record.period === 'number' && Number.isFinite(record.period) && record.period > 0
      ? { period: record.period }
      : {}),
  }
}

export function parseStructural({
  value,
}: {
  value: unknown
}): StructuralParams {
  if (!isRecord(value)) {
    return {}
  }

  const next: StructuralParams = {}
  const neck = asString({ value: value.neck })
  const hem = asString({ value: value.hem })
  const sleeve = asString({ value: value.sleeve })

  if (NECK_ID_SET.has(neck)) {
    next.neck = neck as NeckId
  }

  if (HEM_ID_SET.has(hem)) {
    next.hem = hem as HemId
  }

  if (SLEEVE_ID_SET.has(sleeve)) {
    next.sleeve = sleeve as SleeveId
  }

  return next
}

export function createEmptyPaintLayer(): PaintLayer {
  return {
    id: createObjectId({ prefix: 'paint' }),
    kind: 'paint',
    visible: true,
    strokes: [],
  }
}

export function createEmptyDocument({
  garmentId,
}: {
  garmentId?: string | null
} = {}): DesignDocument {
  return {
    garmentId: resolveGarmentId({ garmentId }),
    garmentVersion: resolveGarmentId({ garmentId }) === 'tee' ? 2 : 1,
    structural: {},
    overrides: [],
    layers: [createEmptyPaintLayer()],
  }
}

export function cloneDocument({
  document,
}: {
  document: DesignDocument
}): DesignDocument {
  return structuredClone(document)
}

export function parseDocument({
  value,
}: {
  value: unknown
}): DesignDocument | null {
  if (!isRecord(value)) {
    return null
  }

  const layers = Array.isArray(value.layers)
    ? value.layers
        .map((layer) => parseLayer({ value: layer }))
        .filter((layer): layer is DesignLayer => layer !== null)
    : []

  const overrides = Array.isArray(value.overrides)
    ? value.overrides.filter((override): override is MaterialOverride => {
        return isRecord(override) && typeof override.meshName === 'string'
      })
    : []

  return {
    garmentId: resolveGarmentId({
      garmentId:
        typeof value.garmentId === 'string' ? value.garmentId : undefined,
    }),
    garmentVersion: Math.max(
      1,
      Math.floor(asNumber({ value: value.garmentVersion, fallback: 1 })),
    ),
    structural: parseStructural({ value: value.structural }),
    overrides: overrides.map((override) => ({ ...override })),
    layers: layers.length > 0 ? layers : [createEmptyPaintLayer()],
  }
}

export const MAX_PUBLISH_GRAPHIC_CHARS = 80_000

export function sanitizePublishedDocument({
  document,
}: {
  document: DesignDocument
}): DesignDocument | undefined {
  const parsed = parseDocument({ value: document })

  if (!parsed) {
    return undefined
  }

  const layers = parsed.layers
    .filter((layer) => layer.kind !== 'art')
    .map((layer) => {
      if (layer.kind !== 'graphic') {
        return layer
      }

      if (layer.src.length > MAX_PUBLISH_GRAPHIC_CHARS) {
        return null
      }

      return layer
    })
    .filter(
      (
        layer,
      ): layer is Exclude<DesignLayer, { kind: 'art' }> => layer !== null,
    )

  if (
    layers.every(
      (layer) => layer.kind === 'paint' && layer.strokes.length === 0,
    )
  ) {
    const hasStructural = Object.keys(parsed.structural).length > 0
    const hasOverrides = parsed.overrides.length > 0

    if (!hasStructural && !hasOverrides) {
      return {
        ...parsed,
        layers: layers.length > 0 ? layers : [createEmptyPaintLayer()],
      }
    }
  }

  return {
    ...parsed,
    layers: layers.length > 0 ? layers : [createEmptyPaintLayer()],
  }
}

export function documentFromDesign({
  design,
}: {
  design: Pick<
    Design,
    'garmentId' | 'overrides' | 'artMap' | 'structural' | 'document'
  >
}): DesignDocument {
  if (design.document) {
    const fromStored = parseDocument({ value: design.document })

    if (fromStored) {
      return fromStored
    }
  }

  const document = createEmptyDocument({ garmentId: design.garmentId })
  document.overrides = design.overrides.map((override) => ({ ...override }))
  document.structural = parseStructural({ value: design.structural })

  const artMap = design.artMap
    ? sanitizeArtMap({ artMap: design.artMap })
    : ''

  if (artMap) {
    document.layers.unshift({
      id: createObjectId({ prefix: 'art' }),
      kind: 'art',
      src: artMap,
      locked: true,
      visible: true,
    })
  }

  return document
}

export function documentHasInk({
  document,
}: {
  document: DesignDocument
}) {
  return document.layers.some((layer) => {
    if (!layer.visible) {
      return false
    }

    if (layer.kind === 'paint') {
      return layer.strokes.length > 0
    }

    if (layer.kind === 'text') {
      return layer.content.trim().length > 0
    }

    return (
      layer.kind === 'graphic' ||
      layer.kind === 'art' ||
      layer.kind === 'pattern' ||
      layer.kind === 'fill'
    )
  })
}

/** A lockable layer that is locked: paint, a mark, a word or a fill (W3, R2). */
export function isLockedLayer({ layer }: { layer: DesignLayer | undefined | null }) {
  return Boolean(isLockableLayer({ layer }) && (layer as { locked?: true }).locked)
}

/** Layers that take a lock: the v2 paint, image, text and fill kinds. */
export function isLockableLayer({ layer }: { layer: DesignLayer | undefined | null }) {
  return Boolean(
    layer && (layer.kind === 'paint' || layer.kind === 'graphic' || layer.kind === 'text' || layer.kind === 'fill'),
  )
}

export function activePaintLayer({
  document,
}: {
  document: DesignDocument
}): PaintLayer {
  // Locked ink is left alone (W3); new strokes go on a layer of their own.
  const found = document.layers.find(
    (layer): layer is PaintLayer => layer.kind === 'paint' && layer.visible && !layer.locked,
  )

  if (found) {
    return found
  }

  const created = createEmptyPaintLayer()
  document.layers.push(created)
  return created
}
