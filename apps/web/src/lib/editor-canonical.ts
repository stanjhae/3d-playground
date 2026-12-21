import { BLEND_LIMITS, GRADIENT_LIMITS, GRADIENT_MIDPOINT, type GradientDirection } from './base-gradient.ts'
import { isMotifId } from './base-motifs'
import {
  type CanonicalCommand,
  type CanonicalLayerPatch,
  type CanonicalStack,
  MAX_HISTORY,
  applyCanonicalCommand,
  createCanonicalStack,
  findLayer,
  lockedIssues,
  redoCanonical,
  replaceDocument,
  undoCanonical,
} from './canonical-commands.ts'
import {
  type CanonicalDocument,
  type CanonicalLayer,
  type CanonicalPanelId,
  type CanonicalStroke,
  type BlendBase,
  type CanonicalBlendPoint,
  type Color,
  type GarmentBase,
  type GradientBase,
  type ValidationIssue,
  basePair,
  baseClothColor,
  withClothColor,
  withSecondColor,
  CANONICAL_LIMITS,
  IMAGE_SATURATION_MAX,
  TEXT_CURVE_MAX,
  TEXT_OUTLINE_WIDTH,
  TEXT_TRACKING,
  panelIdsOf,
  createEmptyCanonicalDocument,
  validateCanonicalDocument,
} from './canonical-document.ts'
import type { DesignCommand, LayerPatch } from './design-commands.ts'
import type { DesignDocument, Stroke } from './design-document.ts'
import { TEXT_STYLE_KEYS, textStyleOf } from './text-style.ts'
import { glyphMessage, layerNameMessage } from './glyph-coverage.ts'
import {
  type ImportNote,
  convertLegacyDesign,
  reservedAssetId,
  strokeFromV1,
  toColor,
  wrapAngle,
} from './legacy-import.ts'
import { LIBRARY_ASSET_SOURCES, libraryAssetId } from './library-assets.ts'
import { normalizeRecolor } from './svg-recolor.ts'
import { applyColourway } from './colourways.ts'
import {
  canonicalPanel,
  mirrorToRender,
  rendersMirrored,
  toRenderDocument,
} from './render-projection.ts'

/**
 * The tee studio's v2 engine (FLP E01 #152). The editor store keeps
 * issuing its existing commands; for the tee they are translated here into
 * canonical commands, the canonical stack is the source of truth, and the
 * store's `document` is derived through `toRenderDocument`. Concept
 * garments keep the legacy v1 stack (see docs/canonical-document.md).
 */

export type TeeEngine = {
  stack: CanonicalStack
  /** Asset id → bytes the current renderer can draw (until uploads, #170). */
  assetSources: Record<string, string>
}

export type TeeStep = {
  engine: TeeEngine
  changed: boolean
  issues?: ValidationIssue[]
  /** Why a command was refused at a limit (#162); show it as is. */
  refusal?: string
}

export function createTeeEngine({
  revision = 0,
  templateId,
}: { revision?: number; templateId?: string } = {}): TeeEngine {
  return {
    stack: createCanonicalStack({ document: createEmptyCanonicalDocument({ templateId }), revision }),
    assetSources: {},
  }
}

/** Load a v1 document (draft, snapshot, look) into the tee engine. */
export function loadTeeEngine({
  engine,
  document,
}: {
  engine: TeeEngine
  document: DesignDocument
}): { engine: TeeEngine; notes: ImportNote[]; limitNotice?: string } {
  const converted = convertLegacyDesign({ value: document })

  if (!converted.ok) {
    // The converter refuses a design past the v2 limits as a whole; say
    // which limit, so the empty studio is explained (#162).
    const limit = converted.issues?.find((issue) => issue.message.startsWith('more than'))
    const panel = limit && /^\$\.panels\.(front|back|left|right)\b/.exec(limit.path)?.[1]
    return {
      engine: {
        stack: replaceDocument({ stack: engine.stack, document: createEmptyCanonicalDocument() }),
        assetSources: {},
      },
      notes: [{ path: '$', message: converted.message }],
      ...(limit
        ? {
            limitNotice: `This design is over a studio limit${panel ? ` on the ${PANEL_NAMES[panel as CanonicalPanelId]}` : ''} (${limit.message}), so it opened empty. Trim it where it was made and open it again.`,
          }
        : {}),
    }
  }

  return {
    engine: {
      stack: replaceDocument({ stack: engine.stack, document: converted.document }),
      assetSources: Object.fromEntries(
        converted.pendingAssets.map((asset) => [asset.assetId, asset.src]),
      ),
    },
    notes: [...converted.warnings, ...converted.unsupported],
    limitNotice: documentNotice({ document: converted.document }) ?? undefined,
  }
}

// Keyed by document, checked against the sources: an upload resolving
// later changes what renders without changing the document.
const projectionCache = new WeakMap<
  CanonicalDocument,
  { assetSources: TeeEngine['assetSources']; document: DesignDocument }
>()

export function teeRenderDocument({ engine }: { engine: TeeEngine }) {
  const cached = projectionCache.get(engine.stack.document)

  if (cached && cached.assetSources === engine.assetSources) {
    return cached.document
  }

  const { document } = toRenderDocument({
    document: engine.stack.document,
    assetSources: { ...LIBRARY_ASSET_SOURCES, ...engine.assetSources },
  })
  projectionCache.set(engine.stack.document, { assetSources: engine.assetSources, document })
  return document
}

// The colourway shown last, so switching back and forth reuses its drawing.
let colourwayProjection: {
  source: CanonicalDocument
  colourwayId: string
  assetSources: TeeEngine['assetSources']
  document: DesignDocument
} | null = null

/**
 * The render document in one of the design's colourways (`applyColourway`).
 * Null, the first colourway or an unknown id give `teeRenderDocument`.
 */
export function teeColourwayDocument({ engine, colourwayId }: { engine: TeeEngine; colourwayId: string | null }) {
  const source = engine.stack.document
  const applied = applyColourway({ document: source, colourwayId })

  if (applied === source || !colourwayId) {
    return teeRenderDocument({ engine })
  }

  if (
    colourwayProjection &&
    colourwayProjection.source === source &&
    colourwayProjection.colourwayId === colourwayId &&
    colourwayProjection.assetSources === engine.assetSources
  ) {
    return colourwayProjection.document
  }

  const { document } = toRenderDocument({
    document: applied,
    assetSources: { ...LIBRARY_ASSET_SOURCES, ...engine.assetSources },
  })
  colourwayProjection = { source, colourwayId, assetSources: engine.assetSources, document }
  return document
}

function baseGround({ document }: { document: CanonicalDocument }) {
  return baseClothColor({ base: document.base })
}

/**
 * A new blend's two points (colour blend areas, 21 Dec): the cloth colour
 * high on the front and the second colour low on it, so it shows at once
 * as a blend you can then move, recolour and add to.
 */
export function startingBlendPoints({ document, ground, fill }: { document: CanonicalDocument; ground: Color; fill: Color }): CanonicalBlendPoint[] {
  const panels = panelIdsOf({ document })
  const panel = panels.includes('front') ? 'front' : panels[0]!
  return [
    { panel, x: 0.5, y: 0.78, color: ground },
    { panel, x: 0.5, y: 0.18, color: fill },
  ]
}

/** A stored point: on a panel of the document, inside it, with whole-thousandth places. */
function tidyPoint({ document, point }: { document: CanonicalDocument; point: CanonicalBlendPoint }): CanonicalBlendPoint | null {
  const color = toColor({ value: point.color })

  if (!color || !panelIdsOf({ document }).includes(point.panel) || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return null
  }

  const held = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
  return { panel: point.panel, x: held(point.x), y: held(point.y), color }
}

/**
 * A blend's points set (added, moved, recoloured or removed): one `setBase`,
 * so one undo step, keeping the cloth. Null when nothing changes, when the
 * base is not a blend, or when the count leaves 2–6.
 */
export function blendPointsCommand({
  document,
  points,
}: {
  document: CanonicalDocument
  points: readonly CanonicalBlendPoint[]
}): CanonicalCommand | null {
  const base = document.base

  if (base.kind !== 'blend' || points.length < BLEND_LIMITS.minPoints || points.length > BLEND_LIMITS.maxPoints) {
    return null
  }

  const next = points.map((point) => tidyPoint({ document, point }))

  if (next.some((point) => point === null)) {
    return null
  }

  const same = next.length === base.points.length && next.every((point, index) => JSON.stringify(point) === JSON.stringify(base.points[index]))
  return same ? null : { type: 'setBase', base: { ...base, points: next as CanonicalBlendPoint[] } satisfies BlendBase }
}

export function basePatternCommand({
  engine,
  patternId,
  fillColor,
}: {
  engine: TeeEngine
  patternId: string
  fillColor: string
}): CanonicalCommand | null {
  const ground = baseGround({ document: engine.stack.document })
  const current = engine.stack.document.base
  // Switching pattern keeps the chosen size (#161), second colour and turn (2 Dec).
  const fill = current.kind === 'solid' ? (toColor({ value: fillColor }) ?? ground) : basePair({ base: current })[1]
  const repeat = current.kind === 'stripes' || current.kind === 'check' || current.kind === 'motif' ? current : null
  const period = repeat ? repeat.period : 0.08
  const angle = repeat ? (repeat.angle ?? 0) : 0
  const turned = angle ? { angle } : {}

  if (patternId === 'solid') {
    return { type: 'setBase', base: { kind: 'solid', color: ground } }
  }

  if (patternId === 'gradient') {
    // The cloth colour first, at the top; picking it again keeps its settings.
    return current.kind === 'gradient'
      ? null
      : { type: 'setBase', base: { kind: 'gradient', colors: [ground, fill], direction: 'down', midpoint: GRADIENT_MIDPOINT } }
  }

  if (patternId === 'blend') {
    // Colour blend areas: two points to start, the cloth colour first.
    return current.kind === 'blend'
      ? null
      : { type: 'setBase', base: { kind: 'blend', points: startingBlendPoints({ document: engine.stack.document, ground, fill }) } }
  }

  if (patternId === 'stripe') {
    return { type: 'setBase', base: { kind: 'stripes', colors: [ground, fill], period, angle } }
  }

  if (patternId === 'check') {
    return { type: 'setBase', base: { kind: 'check', colors: [ground, fill], period, ...turned } }
  }

  if (isMotifId(patternId)) {
    return { type: 'setBase', base: { kind: 'motif', motif: patternId, colors: [ground, fill], period, ...turned } }
  }

  return null
}

/**
 * A patterned base's colours, size or turn (2 Dec), the rest kept: one
 * `setBase`, so one undo step. Sizes are held to the canonical limits and
 * turns wrapped; a solid base, or nothing to change, is null.
 */
export function baseStyleCommand({
  base,
  colors,
  period,
  angle,
  direction,
  midpoint,
}: {
  base: GarmentBase
  colors?: [string, string]
  period?: number
  angle?: number
  /** A gradient's (21 Dec); ignored by the other kinds. */
  direction?: GradientDirection
  midpoint?: number
}): CanonicalCommand | null {
  if (base.kind === 'solid') {
    return null
  }

  if (base.kind === 'blend') {
    // Its points' colours are set point by point (`blendPointsCommand`); the pair sets the first two.
    if (!colors) {
      return null
    }

    const first = toColor({ value: colors[0] })
    const second = toColor({ value: colors[1] })

    if (!first || !second) {
      return null
    }

    const next = withSecondColor({ base: withClothColor({ base, color: first }), color: second })
    return JSON.stringify(next) === JSON.stringify(base) ? null : { type: 'setBase', base: next }
  }

  const ground = colors ? toColor({ value: colors[0] }) : base.colors[0]
  const ink = colors ? toColor({ value: colors[1] }) : base.colors[1]

  if (!ground || !ink) {
    return null
  }

  if (base.kind === 'gradient') {
    return gradientStyleCommand({ base, colors: [ground, ink], direction, midpoint })
  }

  const nextPeriod =
    period === undefined
      ? base.period
      : Math.round(Math.min(CANONICAL_LIMITS.maxPatternPeriod, Math.max(CANONICAL_LIMITS.minPatternPeriod, period)) * 1000) / 1000
  const nextAngle = angle === undefined ? (base.angle ?? 0) : wrapAngle({ value: angle })
  // The cloth goes along unchanged, an imported one included.
  const cloth = { ...(base.fabric ? { fabric: base.fabric } : {}), ...(base.customFabric ? { customFabric: base.customFabric } : {}) }
  const shared = { colors: [ground, ink] as [Color, Color], period: nextPeriod, ...cloth }
  const next: GarmentBase =
    base.kind === 'stripes'
      ? { kind: 'stripes', ...shared, angle: nextAngle }
      : base.kind === 'check'
        ? { kind: 'check', ...shared, ...(nextAngle ? { angle: nextAngle } : {}) }
        : { kind: 'motif', motif: base.motif, ...shared, ...(nextAngle ? { angle: nextAngle } : {}) }

  const same = ground === base.colors[0] && ink === base.colors[1] && nextPeriod === base.period && nextAngle === (base.angle ?? 0)
  return same ? null : { type: 'setBase', base: next }
}

/** A gradient's colours, direction or midpoint, the rest kept: one `setBase`. */
function gradientStyleCommand({
  base,
  colors,
  direction,
  midpoint,
}: {
  base: GradientBase
  colors: [Color, Color]
  direction?: GradientDirection
  midpoint?: number
}): CanonicalCommand | null {
  const nextDirection = direction ?? base.direction
  const nextMidpoint =
    midpoint === undefined || !Number.isFinite(midpoint)
      ? base.midpoint
      : Math.round(Math.min(GRADIENT_LIMITS.maxMidpoint, Math.max(GRADIENT_LIMITS.minMidpoint, midpoint)) * 1000) / 1000
  const same = colors[0] === base.colors[0] && colors[1] === base.colors[1] && nextDirection === base.direction && nextMidpoint === base.midpoint
  return same ? null : { type: 'setBase', base: { ...base, colors, direction: nextDirection, midpoint: nextMidpoint } }
}

function paintLayerFor({
  document,
  panel,
  strokeId,
  tool,
}: {
  document: CanonicalDocument
  panel: CanonicalPanelId
  strokeId: string
  tool: CanonicalStroke['tool']
}) {
  const layers = document.panels[panel].layers
  // A brush stroke stays on top of everything, as it was drawn: it joins the
  // panel's top layer only when that is visible paint. An eraser works on the
  // highest visible paint layer, wherever it sits. Locked ink is never drawn
  // into or erased (W3): a brush over it starts a layer of its own.
  const top =
    tool === 'brush'
      ? layers.at(-1)
      : [...layers].reverse().find((layer) => layer.kind === 'paint' && layer.visible && !layer.locked)

  // A full paint layer overflows into a new one; the panel's layer limit
  // then decides whether the stroke fits (#162).
  if (
    top?.kind === 'paint' &&
    top.visible &&
    !top.locked &&
    top.strokes.length < CANONICAL_LIMITS.strokesPerLayer
  ) {
    return top.id
  }

  const preferred = `paint-${panel}`
  return findLayer({ document, layerId: preferred }) ? `paint-${panel}-${strokeId}` : preferred
}

function unit({ value }: { value: number }) {
  return Math.min(1, Math.max(0, value))
}

/** A copy keeps its flips; only the ones that are on are stored. */
/** Flips and group, carried as they are (each about the item itself). */
function flipsFrom(layer: { flipX?: boolean; flipY?: boolean; group?: string }) {
  return {
    ...(layer.flipX ? { flipX: true as const } : {}),
    ...(layer.flipY ? { flipY: true as const } : {}),
    ...(layer.group ? { group: layer.group } : {}),
  }
}

/**
 * Translate a store patch. Pointer and slider input is normalised here:
 * a drag past the panel edge pins to the edge and angles wrap. Values the
 * user cannot produce by dragging are passed through for the validator.
 */
function translatePatch({
  patch,
  kind,
}: {
  patch: LayerPatch
  kind: CanonicalLayer['kind']
}): CanonicalLayerPatch {
  const next: CanonicalLayerPatch = {}

  if (patch.visible !== undefined) next.visible = patch.visible
  if (patch.opacity !== undefined) next.opacity = unit({ value: patch.opacity })

  if (patch.locked !== undefined) next.locked = patch.locked

  if (patch.label !== undefined) {
    const name = patch.label.trim().slice(0, CANONICAL_LIMITS.nameLength)

    if (name) {
      next.name = name
    }
  }

  // A fill has no placement: it covers its panel (reader R2).
  if (kind === 'paint' || kind === 'fill') {
    return next
  }

  if (patch.x !== undefined) next.x = unit({ value: patch.x })
  if (patch.y !== undefined) next.y = unit({ value: patch.y })
  if (patch.scale !== undefined) {
    next.scale = Math.min(CANONICAL_LIMITS.maxObjectScale, Math.max(0.01, patch.scale))
  }
  // Stretch one side (W): images and words only; patterns have no height of their own.
  if (patch.scaleY !== undefined && (kind === 'image' || kind === 'text')) {
    next.scaleY = Math.min(CANONICAL_LIMITS.maxObjectScale, Math.max(0.01, patch.scaleY))
  }
  if (patch.rotation !== undefined) next.rotation = wrapAngle({ value: patch.rotation })
  // Flips are about the item's own axes, so a mirrored panel keeps them as they are.
  if (patch.flipX !== undefined) next.flipX = patch.flipX
  if (patch.flipY !== undefined) next.flipY = patch.flipY
  if (patch.group !== undefined) next.group = patch.group
  if (patch.saturation !== undefined && kind === 'image') {
    next.saturation = Math.min(IMAGE_SATURATION_MAX, Math.max(0, patch.saturation))
  }
  // Colour swaps in one form: none left gives the graphic its own colours back.
  if (patch.recolor !== undefined && kind === 'image') {
    next.recolor = normalizeRecolor({ recolor: patch.recolor })
  }

  if (kind === 'text') {
    // Over-long text is refused with a message, never cut (#162).
    if (patch.content !== undefined) next.content = patch.content
    if (patch.face !== undefined) next.face = patch.face
    if (patch.curve !== undefined) next.curve = Math.min(TEXT_CURVE_MAX, Math.max(-TEXT_CURVE_MAX, patch.curve))
    if (patch.tracking !== undefined) next.tracking = Math.round(Math.min(TEXT_TRACKING.max, Math.max(TEXT_TRACKING.min, patch.tracking)) * 1000) / 1000
    for (const key of TEXT_STYLE_KEYS) {
      if (patch[key] !== undefined) (next as Record<string, unknown>)[key] = patch[key]
    }
    if (patch.outline === null) next.outline = null
    if (patch.outline) {
      const color = toColor({ value: patch.outline.color })

      if (color) {
        next.outline = {
          color,
          width: Math.min(TEXT_OUTLINE_WIDTH.max, Math.max(TEXT_OUTLINE_WIDTH.min, patch.outline.width)),
        }
      }
    }
    if (patch.color !== undefined) {
      const color = toColor({ value: patch.color })

      if (color) {
        next.color = color
      }
    }
  }

  return next
}

/** Map one store command to a canonical command, or null to skip it. */
export function translateCommand({
  engine,
  command,
}: {
  engine: TeeEngine
  command: DesignCommand
}): { command: CanonicalCommand; assetSources: Record<string, string> } | null {
  if (command.type === 'batch') {
    // Each part against the same document: a batch changes separate layers.
    const parts = command.commands
      .map((entry) => translateCommand({ engine, command: entry }))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)

    if (parts.length === 0) {
      return null
    }

    return {
      command: { type: 'batch', commands: parts.map((part) => part.command) },
      assetSources: Object.assign({}, engine.assetSources, ...parts.map((part) => part.assetSources)),
    }
  }

  const document = engine.stack.document
  const same = engine.assetSources
  // Store commands are in render space; mirrored panels (the @2 back)
  // map back to canonical x here. Mirroring is its own inverse.
  const mirrored = (panel: CanonicalPanelId) =>
    rendersMirrored({ template: document.template, panel })
  const fromRender = <T extends { x?: number; rotation?: number }>(panel: CanonicalPanelId, value: T) =>
    mirrorToRender({ mirrored: mirrored(panel), value })

  if (command.type === 'addStroke') {
    const panels = panelIdsOf({ document })
    const converted = strokeFromV1({
      value: command.stroke,
      panelOf: (render) => {
        const panel = canonicalPanel({ renderPanel: render, template: document.template })
        return panels.includes(panel) ? panel : null
      },
    })

    if (!converted) {
      return null
    }

    if (mirrored(converted.panel)) {
      converted.stroke.points = converted.stroke.points.map((value, index) =>
        index % 2 === 0 ? 1 - value : value,
      )
    }

    return {
      assetSources: same,
      command: {
        type: 'addStroke',
        panel: converted.panel,
        layerId: paintLayerFor({
          document,
          panel: converted.panel,
          strokeId: converted.stroke.id,
          tool: converted.stroke.tool,
        }),
        stroke: converted.stroke,
      },
    }
  }

  if (command.type === 'eraseStroke') {
    return { assetSources: same, command: { type: 'removeStroke', strokeId: command.strokeId } }
  }

  if (command.type === 'clearPaint') {
    const panels = command.panel ? [canonicalPanel({ renderPanel: command.panel, template: document.template })] : panelIdsOf({ document: document })
    const commands: CanonicalCommand[] = panels.flatMap((panel) =>
      document.panels[panel].layers
        // Clearing ink leaves locked ink where it is (W3).
        .filter((layer) => layer.kind === 'paint' && !layer.locked)
        .map((layer) => ({ type: 'clearPaintLayer' as const, layerId: layer.id })),
    )
    return commands.length > 0 ? { assetSources: same, command: { type: 'batch', commands } } : null
  }

  if (command.type === 'addGraphic') {
    // A placeholder (#154) has no bytes to copy from; it stays where it is.
    if (!command.layer.src) {
      return null
    }

    const layer = fromRender(canonicalPanel({ renderPanel: command.layer.panel, template: document.template }), command.layer)
    const libraryId = libraryAssetId({ src: layer.src })
    // A copy of a placed upload keeps its finalized asset id (S01 #170).
    const knownId = Object.keys(same).find((id) => same[id] === layer.src)
    const assetId = libraryId ?? knownId ?? reservedAssetId({ src: layer.src })

    return {
      assetSources: libraryId || knownId ? same : { ...same, [assetId]: layer.src },
      command: {
        type: 'addLayer',
        panel: canonicalPanel({ renderPanel: layer.panel, template: document.template }),
        layer: {
          id: layer.id,
          kind: 'image',
          visible: layer.visible,
          opacity: unit({ value: layer.opacity }),
          ...(layer.label ? { name: layer.label.slice(0, CANONICAL_LIMITS.nameLength) } : {}),
          x: unit({ value: layer.x }),
          y: unit({ value: layer.y }),
          scale: Math.min(CANONICAL_LIMITS.maxObjectScale, Math.max(0.01, layer.scale)),
          rotation: wrapAngle({ value: layer.rotation }),
          assetId,
          aspect: layer.aspect ?? 1,
          // A copy keeps its colour strength too; as uploaded it is left out.
          ...(layer.saturation === undefined || layer.saturation === 1
            ? {}
            : { saturation: Math.min(IMAGE_SATURATION_MAX, Math.max(0, layer.saturation)) }),
          // And its swapped colours.
          ...(normalizeRecolor({ recolor: layer.recolor }) ? { recolor: normalizeRecolor({ recolor: layer.recolor })! } : {}),
          ...flipsFrom(layer),
        },
      },
    }
  }

  if (command.type === 'addText') {
    const layer = fromRender(canonicalPanel({ renderPanel: command.layer.panel, template: document.template }), command.layer)
    const color = toColor({ value: layer.color })

    if (!layer.content.trim() || !color) {
      return null
    }

    return {
      assetSources: same,
      command: {
        type: 'addLayer',
        panel: canonicalPanel({ renderPanel: layer.panel, template: document.template }),
        layer: {
          id: layer.id,
          kind: 'text',
          visible: layer.visible,
          opacity: unit({ value: layer.opacity }),
          ...(layer.label ? { name: layer.label.slice(0, CANONICAL_LIMITS.nameLength) } : {}),
          x: unit({ value: layer.x }),
          y: unit({ value: layer.y }),
          scale: Math.min(CANONICAL_LIMITS.maxObjectScale, Math.max(0.01, layer.scale)),
          rotation: wrapAngle({ value: layer.rotation }),
          content: layer.content,
          face: layer.face,
          color,
          // A copy keeps its arc; a straight word leaves it out.
          ...(layer.curve ? { curve: Math.min(TEXT_CURVE_MAX, Math.max(-TEXT_CURVE_MAX, layer.curve)) } : {}),
          // A copy keeps its spacing and outline too.
          ...(layer.tracking ? { tracking: Math.min(TEXT_TRACKING.max, Math.max(TEXT_TRACKING.min, layer.tracking)) } : {}),
          ...(layer.outline && toColor({ value: layer.outline.color })
            ? {
                outline: {
                  color: toColor({ value: layer.outline.color })!,
                  width: Math.min(TEXT_OUTLINE_WIDTH.max, Math.max(TEXT_OUTLINE_WIDTH.min, layer.outline.width)),
                },
              }
            : {}),
          // And its bold, italic, underline and alignment.
          ...textStyleOf(layer),
          ...flipsFrom(layer),
        },
      },
    }
  }

  if (command.type === 'updateText') {
    return {
      assetSources: same,
      command: { type: 'updateLayer', layerId: command.layerId, patch: { content: command.content } },
    }
  }

  if (command.type === 'updateLayer' || command.type === 'removeLayer') {
    // The base pattern shows up as `base-fill-*` stamps in the projection.
    if (command.layerId.startsWith('base-fill')) {
      const base = document.base

      if (base.kind === 'solid') {
        return null
      }

      if (command.type === 'removeLayer') {
        return { assetSources: same, command: { type: 'setBase', base: { kind: 'solid', color: baseClothColor({ base }) } } }
      }

      const fill = command.patch.color ? toColor({ value: command.patch.color }) : null
      return fill
        ? { assetSources: same, command: { type: 'setBase', base: withSecondColor({ base, color: fill }) } }
        : null
    }

    if (command.type === 'removeLayer') {
      return { assetSources: same, command: { type: 'removeLayer', layerId: command.layerId } }
    }

    const found = findLayer({ document, layerId: command.layerId })

    if (!found) {
      return null
    }

    return {
      assetSources: same,
      command: {
        type: 'updateLayer',
        layerId: command.layerId,
        patch: translatePatch({ patch: fromRender(found.panel, command.patch), kind: found.layer.kind }),
      },
    }
  }

  if (command.type === 'setVisibility') {
    // One undo step: every layer that exists and would change, together.
    const commands: CanonicalCommand[] = command.layerIds.flatMap((layerId) => {
      const found = findLayer({ document, layerId })
      return found && found.layer.visible !== command.visible
        ? [{ type: 'updateLayer' as const, layerId, patch: { visible: command.visible } }]
        : []
    })
    return commands.length > 0 ? { assetSources: same, command: { type: 'batch', commands } } : null
  }

  if (command.type === 'moveLayerToPanel') {
    const found = findLayer({ document, layerId: command.layerId })

    if (!found || found.layer.kind === 'paint') {
      return null
    }

    const panel = canonicalPanel({ renderPanel: command.panel, template: document.template })
    // The patch is in render space on the panel it lands on.
    const patch = translatePatch({ patch: fromRender(panel, command.patch ?? {}), kind: found.layer.kind })
    const place: CanonicalCommand[] = Object.keys(patch).length > 0 ? [{ type: 'updateLayer', layerId: command.layerId, patch }] : []

    return {
      assetSources: same,
      command:
        panel === found.panel
          ? place[0] ?? { type: 'batch', commands: [] }
          : { type: 'batch', commands: [{ type: 'moveLayerToPanel', layerId: command.layerId, panel }, ...place] },
    }
  }

  if (command.type === 'applyFabric') {
    const color = toColor({ value: command.override.color })

    if (!color) {
      return null
    }

    const base = document.base
    return {
      assetSources: same,
      command: {
        type: 'setBase',
        base: base.kind === 'solid' ? { kind: 'solid', color } : withClothColor({ base, color: color as Color }),
      },
    }
  }

  // addPattern and setStructural are concept-only: the tee template is fixed.
  return null
}

export function runTeeCommand({
  engine,
  command,
}: {
  engine: TeeEngine
  command: CanonicalCommand
}): TeeStep {
  const document = engine.stack.document
  const over = limitOverages({ document })

  // A document that is already over a limit (a recovered or imported one)
  // only takes commands that bring it back under (#162). Those skip the
  // command layer, so a locked layer is checked here first (W3).
  if (over.length > 0) {
    const locked = lockedIssues({ document, command })

    if (locked) {
      return { engine, changed: false, issues: locked }
    }

    const relieved = relieveCommand({ document, command })

    if (!relieved) {
      return { engine, changed: false, refusal: limitMessage({ counter: over[0]! }) }
    }

    if (JSON.stringify(relieved) === JSON.stringify(document)) {
      return { engine, changed: false }
    }

    // Removals cannot add excess; the check guards any later relief kind.
    if (
      !validateCanonicalDocument({ value: relieved }).ok &&
      limitExcess({ document: relieved }) > limitExcess({ document })
    ) {
      return { engine, changed: false, refusal: limitMessage({ counter: over[0]! }) }
    }

    return {
      changed: true,
      engine: {
        ...engine,
        stack: {
          document: relieved,
          revision: engine.stack.revision + 1,
          past: [...engine.stack.past, document].slice(-MAX_HISTORY),
          future: [],
        },
      },
    }
  }

  const refused = limitRefusal({ document, command })

  if (refused) {
    return { engine, changed: false, refusal: limitMessage({ counter: refused, refused: true }) }
  }

  const undrawable = glyphRefusal({ document, command })

  if (undrawable) {
    return { engine, changed: false, refusal: undrawable }
  }

  const result = applyCanonicalCommand({ stack: engine.stack, command })

  if (!result.ok) {
    return { engine, changed: false, issues: result.issues }
  }

  return { engine: { ...engine, stack: result.stack }, changed: result.changed }
}

export function runTranslated({
  engine,
  command,
  also,
}: {
  engine: TeeEngine
  command: DesignCommand
  /** A canonical change made with it, as the same undo step (a fabric's drape, B3). */
  also?: CanonicalCommand
}): TeeStep {
  const translated = translateCommand({ engine, command })

  if (!translated) {
    return also ? runTeeCommand({ engine, command: also }) : { engine, changed: false }
  }

  const step = runTeeCommand({
    engine,
    command: also ? { type: 'batch', commands: [translated.command, also] } : translated.command,
  })
  return step.changed
    ? { ...step, engine: { ...step.engine, assetSources: translated.assetSources } }
    : step
}

/**
 * The paint layer `addStroke` would put this stroke in, so a live eraser
 * can preview inside that layer only (#159). The id may be a new layer's.
 */
export function strokeLayerId({ engine, stroke }: { engine: TeeEngine; stroke: Stroke }) {
  const translated = translateCommand({ engine, command: { type: 'addStroke', stroke } })
  return translated?.command.type === 'addStroke' ? translated.command.layerId : null
}

/**
 * The message for a stroke that could never be kept, such as one that would
 * need a new layer on a full panel, so it is refused as the pen goes down
 * instead of vanishing when it lifts. Null when it fits.
 */
export function strokeRefusal({ engine, stroke }: { engine: TeeEngine; stroke: Stroke }) {
  const translated = translateCommand({ engine, command: { type: 'addStroke', stroke } })

  if (!translated) {
    return null
  }

  const counter = limitRefusal({ document: engine.stack.document, command: translated.command })
  return counter ? limitMessage({ counter, refused: true }) : null
}

export function undoTee({ engine }: { engine: TeeEngine }): TeeEngine {
  return { ...engine, stack: undoCanonical({ stack: engine.stack }) }
}

export function redoTee({ engine }: { engine: TeeEngine }): TeeEngine {
  return { ...engine, stack: redoCanonical({ stack: engine.stack }) }
}

// Limits (E09 #162). The numbers are the validator's own `CANONICAL_LIMITS`;
// the editor refuses a command before it reaches them so a save never fails
// on a limit, and the studio shows counters as a panel nears one.

export type LimitKind = 'layers' | 'strokes' | 'points' | 'text'

export type LimitCounter = {
  kind: LimitKind
  panel: CanonicalPanelId
  used: number
  max: number
}

/** Counters show from this share of a limit up. */
export const LIMIT_WARNING_SHARE = 0.8

export const LIMIT_MAX: Record<LimitKind, number> = {
  layers: CANONICAL_LIMITS.layersPerPanel,
  strokes: CANONICAL_LIMITS.strokesPerLayer,
  points: CANONICAL_LIMITS.pointsPerStroke,
  text: CANONICAL_LIMITS.textLength,
}

const PANEL_NAMES: Record<CanonicalPanelId, string> = {
  front: 'front',
  back: 'back',
  left: "wearer's left sleeve",
  right: "wearer's right sleeve",
}

/**
 * `refused` words it as the command that would cross the limit; otherwise
 * it describes a document at (or, recovered or imported, over) it.
 */
export function limitMessage({
  counter,
  refused = false,
}: {
  counter: LimitCounter
  refused?: boolean
}) {
  const { kind, used, max } = counter
  const where = PANEL_NAMES[counter.panel]
  const excess = used - max

  if (refused && kind === 'points') {
    return `A stroke holds up to ${max} points; this one has ${used}. Draw it as shorter strokes.`
  }

  if (refused && kind === 'text') {
    return `Text holds up to ${max} characters; this would be ${used}. Shorten it and try again.`
  }

  if (kind === 'layers') {
    return excess > 0
      ? `The ${where} has ${used} layers; the limit is ${max}. Delete ${excess} to keep editing and saving.`
      : `The ${where} has ${used} of ${max} layers. Delete one to add more.`
  }

  if (kind === 'strokes') {
    return excess > 0
      ? `A paint layer on the ${where} has ${used} strokes; the limit is ${max}. Erase ${excess} or clear the ink to keep editing and saving.`
      : `A paint layer on the ${where} has ${used} of ${max} strokes. Erase some or clear the ink to draw more.`
  }

  if (kind === 'points') {
    return excess > 0
      ? `A stroke on the ${where} has ${used} points; the limit is ${max}. Erase it to keep editing and saving.`
      : `This stroke has ${used} of ${max} points. Lift and start a new stroke to keep drawing.`
  }

  return `A word on the ${where} has ${used} characters; the limit is ${max}. Shorten or delete it to keep editing and saving.`
}

/** The fullest layer, paint layer, stroke and word on one panel. */
export function panelLimitCounters({
  document,
  panel,
}: {
  document: CanonicalDocument
  panel: CanonicalPanelId
}): LimitCounter[] {
  const layers = document.panels[panel].layers
  let strokes = 0
  let points = 0
  let text = 0

  for (const layer of layers) {
    if (layer.kind === 'paint') {
      strokes = Math.max(strokes, layer.strokes.length)

      for (const stroke of layer.strokes) {
        points = Math.max(points, stroke.points.length / 2)
      }
    }

    if (layer.kind === 'text') {
      text = Math.max(text, layer.content.length)
    }
  }

  return [
    { kind: 'layers', panel, used: layers.length, max: LIMIT_MAX.layers },
    { kind: 'strokes', panel, used: strokes, max: LIMIT_MAX.strokes },
    { kind: 'points', panel, used: points, max: LIMIT_MAX.points },
    { kind: 'text', panel, used: text, max: LIMIT_MAX.text },
  ]
}

export function nearLimit({ counter }: { counter: LimitCounter }) {
  return counter.used >= counter.max * LIMIT_WARNING_SHARE
}

/** Every limit the document is already over, front panel first. */
export function limitOverages({ document }: { document: CanonicalDocument }) {
  return panelIdsOf({ document: document }).flatMap((panel) =>
    panelLimitCounters({ document, panel }).filter((counter) => counter.used > counter.max),
  )
}

/** What a document that is over its limits shows on load, or null. */
export function overLimitNotice({ document }: { document: CanonicalDocument }) {
  const first = limitOverages({ document })[0]
  return first ? limitMessage({ counter: first }) : null
}

/**
 * Why `command` would put a word in a face that can't draw it (#155), or
 * null. Only commands that set a word's text or face are checked, so a
 * recovered word with such characters can still be moved, recoloured,
 * fixed or deleted.
 */
export function glyphRefusal({
  document,
  command,
}: {
  document: CanonicalDocument
  command: CanonicalCommand
}): string | null {
  if (command.type === 'batch') {
    for (const inner of command.commands) {
      const refused = glyphRefusal({ document, command: inner })

      if (refused) {
        return refused
      }
    }

    return null
  }

  if (command.type === 'addLayer') {
    return command.layer.kind === 'text'
      ? glyphMessage({ text: command.layer.content, face: command.layer.face })
      : null
  }

  // A layer name takes no emoji, whatever the layer (tester pass 3).
  if (command.type === 'updateLayer' && command.patch.name !== undefined) {
    const refused = layerNameMessage({ name: command.patch.name })

    if (refused) {
      return refused
    }
  }

  if (command.type === 'copyLayer' || command.type === 'updateLayer') {
    const found = findLayer({ document, layerId: command.layerId })

    if (found?.layer.kind !== 'text') {
      return null
    }

    if (command.type === 'copyLayer') {
      return glyphMessage({ text: found.layer.content, face: found.layer.face })
    }

    const { content, face } = command.patch

    if (content === undefined && face === undefined) {
      return null
    }

    return glyphMessage({ text: content ?? found.layer.content, face: face ?? found.layer.face })
  }

  return null
}

/** The first word a face can't draw, said where it is, or null. */
export function glyphNotice({ document }: { document: CanonicalDocument }) {
  for (const panel of panelIdsOf({ document: document })) {
    for (const layer of document.panels[panel].layers) {
      const message = layer.kind === 'text' ? glyphMessage({ text: layer.content, face: layer.face }) : null

      if (message) {
        return `A word on the ${PANEL_NAMES[panel]} has characters its face can't draw. ${message}`
      }
    }
  }

  return null
}

/** What a loaded (imported, recovered, restored) document says on open. */
export function documentNotice({ document }: { document: CanonicalDocument }) {
  return overLimitNotice({ document }) ?? glyphNotice({ document })
}

function limitExcess({ document }: { document: CanonicalDocument }) {
  let excess = 0

  for (const panel of panelIdsOf({ document: document })) {
    for (const layer of document.panels[panel].layers) {
      if (layer.kind === 'paint') {
        excess += Math.max(0, layer.strokes.length - LIMIT_MAX.strokes)

        for (const stroke of layer.strokes) {
          excess += Math.max(0, stroke.points.length / 2 - LIMIT_MAX.points)
        }
      }

      if (layer.kind === 'text') {
        excess += Math.max(0, layer.content.length - LIMIT_MAX.text)
      }
    }

    excess += Math.max(0, document.panels[panel].layers.length - LIMIT_MAX.layers)
  }

  return excess
}

/** The limit `command` would take `document` past, or null if it fits. */
export function limitRefusal({
  document,
  command,
}: {
  document: CanonicalDocument
  command: CanonicalCommand
}): LimitCounter | null {
  const layersOn = (panel: CanonicalPanelId): LimitCounter | null => {
    const used = document.panels[panel].layers.length
    return used >= LIMIT_MAX.layers ? { kind: 'layers', panel, used, max: LIMIT_MAX.layers } : null
  }
  const textOf = (panel: CanonicalPanelId, content: string | undefined): LimitCounter | null =>
    content !== undefined && content.length > LIMIT_MAX.text
      ? { kind: 'text', panel, used: content.length, max: LIMIT_MAX.text }
      : null

  if (command.type === 'batch') {
    // Each command counts what the ones before it added, so a batch that
    // goes over a limit gets the limit's message, not a validation failure.
    let running = document

    for (const inner of command.commands) {
      const refused = limitRefusal({ document: running, command: inner })

      if (refused) {
        return refused
      }

      const applied = applyCanonicalCommand({
        stack: createCanonicalStack({ document: running }),
        command: inner,
      })

      if (!applied.ok) {
        return null
      }

      running = applied.stack.document
    }

    return null
  }

  if (command.type === 'addLayer') {
    return (
      layersOn(command.panel) ??
      (command.layer.kind === 'text' ? textOf(command.panel, command.layer.content) : null)
    )
  }

  if (command.type === 'copyLayer') {
    return layersOn(command.panel)
  }

  if (command.type === 'moveLayerToPanel') {
    const found = findLayer({ document, layerId: command.layerId })
    return found && found.panel !== command.panel ? layersOn(command.panel) : null
  }

  if (command.type === 'updateLayer') {
    const found = findLayer({ document, layerId: command.layerId })
    return found ? textOf(found.panel, command.patch.content) : null
  }

  if (command.type === 'addStroke') {
    const points = command.stroke.points.length / 2

    if (points > LIMIT_MAX.points) {
      return { kind: 'points', panel: command.panel, used: points, max: LIMIT_MAX.points }
    }

    const found = findLayer({ document, layerId: command.layerId })

    if (!found) {
      return layersOn(command.panel)
    }

    const used = found.layer.kind === 'paint' ? found.layer.strokes.length : 0
    return used >= LIMIT_MAX.strokes
      ? { kind: 'strokes', panel: found.panel, used, max: LIMIT_MAX.strokes }
      : null
  }

  return null
}

/**
 * Apply a command that can only shrink the document — removing a layer or
 * stroke, clearing ink, shortening a word — or null for anything else.
 */
function relieveCommand({
  document,
  command,
}: {
  document: CanonicalDocument
  command: CanonicalCommand
}): CanonicalDocument | null {
  if (command.type === 'batch') {
    let current: CanonicalDocument | null = document

    for (const inner of command.commands) {
      current = current ? relieveCommand({ document: current, command: inner }) : null
    }

    return current
  }

  const next = structuredClone(document)

  if (command.type === 'removeLayer') {
    const found = findLayer({ document: next, layerId: command.layerId })

    if (!found) {
      return null
    }

    next.panels[found.panel].layers.splice(found.index, 1)
    return next
  }

  if (command.type === 'removeStroke' || command.type === 'clearPaintLayer') {
    for (const panel of panelIdsOf({ document: next })) {
      for (const layer of next.panels[panel].layers) {
        if (layer.kind !== 'paint') {
          continue
        }

        layer.strokes =
          command.type === 'clearPaintLayer'
            ? layer.id === command.layerId
              ? []
              : layer.strokes
            : layer.strokes.filter((stroke) => stroke.id !== command.strokeId)
      }
    }

    return next
  }

  if (command.type === 'updateLayer') {
    const keys = Object.keys(command.patch).filter(
      (key) => command.patch[key as keyof CanonicalLayerPatch] !== undefined,
    )
    const found = findLayer({ document: next, layerId: command.layerId })
    const content = command.patch.content

    if (
      found?.layer.kind !== 'text' ||
      keys.length !== 1 ||
      content === undefined ||
      !content.trim() ||
      content.length >= found.layer.content.length
    ) {
      return null
    }

    found.layer.content = content
    return next
  }

  return null
}
