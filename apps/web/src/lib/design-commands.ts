import {
  activePaintLayer,
  cloneDocument,
  createObjectId,
  isLockedLayer,
  type DesignDocument,
  type DesignLayer,
  type GraphicLayer,
  type PanelId,
  type PatternLayer,
  type Stroke,
  type StructuralParams,
  type TextFace,
  type TextLayer,
} from './design-document'

export type LayerPatch = {
  x?: number
  y?: number
  scale?: number
  /** Height scale of a stretched word or image (canonical `scaleY`); equal to `scale` makes it uniform. */
  scaleY?: number
  rotation?: number
  opacity?: number
  color?: string
  visible?: boolean
  content?: string
  face?: TextFace
  label?: string
  /** Mirror about the item's own axis; false puts it back. Words and images only. */
  flipX?: boolean
  flipY?: boolean
  /** Lock the item where it is; false unlocks it. Paint, images and words only. */
  locked?: boolean
  /** An image's colour strength: 0 black and white, 1 as uploaded, up to 2. */
  saturation?: number
  /** A word's arc, −1…1; 0 is straight. */
  curve?: number
  /** The group it is picked and moved with; null takes it out (grouping). */
  group?: string | null
  /** A word's letter spacing in ems; 0 is even. */
  tracking?: number
  /** A word's outline, colour and width in ems; null takes it off. */
  outline?: { color: string; width: number } | null
  /** A library graphic's colour swaps, original to new, whole; null gives it its own colours back. */
  recolor?: Record<string, string> | null
  /** A word's bold, italic and underline; false takes it off. */
  bold?: boolean
  italic?: boolean
  underline?: boolean
  /** How a word's lines line up; 'centre' is the default. */
  align?: TextAlign
}
import type { TextAlign } from './canonical-document.ts'
import { applyTextStylePatch } from './text-style.ts'
import type { MaterialOverride } from './design-schema'
import { normalizeRecolor } from './svg-recolor'

export type DesignCommand =
  | { type: 'addStroke'; stroke: Stroke }
  | { type: 'eraseStroke'; strokeId: string }
  /** Without `panel`, every panel (concept garments, tests). */
  | { type: 'clearPaint'; panel?: PanelId }
  | { type: 'addGraphic'; layer: GraphicLayer }
  | { type: 'addPattern'; layer: PatternLayer }
  | { type: 'removeLayer'; layerId: string }
  | { type: 'addText'; layer: TextLayer }
  | { type: 'updateText'; layerId: string; content: string }
  | {
      type: 'updateLayer'
      layerId: string
      patch: LayerPatch
    }
  /** Show or hide several layers as one undo step ("Hide others", "Unhide all"). */
  | { type: 'setVisibility'; layerIds: string[]; visible: boolean }
  /** An image, word or print moves to another panel, placed by `patch`, as one step. */
  | { type: 'moveLayerToPanel'; layerId: string; panel: PanelId; patch?: LayerPatch }
  | { type: 'setStructural'; structural: StructuralParams }
  | { type: 'applyFabric'; override: MaterialOverride }
  /** Several changes as one undo step (a move or restyle of a multi-selection). */
  | { type: 'batch'; commands: DesignCommand[] }

export type CommandStack = {
  document: DesignDocument
  past: DesignDocument[]
  future: DesignDocument[]
}

export function createCommandStack({
  document,
}: {
  document: DesignDocument
}): CommandStack {
  return {
    document: cloneDocument({ document }),
    past: [],
    future: [],
  }
}

/**
 * The only changes a locked layer takes are being unlocked and being shown
 * or hidden: hiding changes the view, not the item, so it works while locked.
 */
function isLockFreePatch({ patch }: { patch: LayerPatch }) {
  const keys = Object.entries(patch).filter(([, value]) => value !== undefined)
  return keys.length > 0 && keys.every(([key, value]) => (key === 'locked' && value === false) || key === 'visible')
}

/**
 * Whether `command` would change a locked layer (W3). Locked items can't be
 * moved, restyled, renamed or removed until they are unlocked (hiding and
 * showing them is fine); a
 * locked paint layer keeps its ink, and new strokes go on a layer above.
 */
export function editsLockedLayer({
  document,
  command,
}: {
  document: DesignDocument
  command: DesignCommand
}): boolean {
  const lockedLayer = (layerId: string) =>
    isLockedLayer({ layer: document.layers.find((layer) => layer.id === layerId) })

  if (command.type === 'batch') {
    return command.commands.some((entry) => editsLockedLayer({ document, command: entry }))
  }

  if (command.type === 'updateLayer') {
    return lockedLayer(command.layerId) && !isLockFreePatch({ patch: command.patch })
  }

  if (command.type === 'removeLayer' || command.type === 'updateText' || command.type === 'moveLayerToPanel') {
    return lockedLayer(command.layerId)
  }

  if (command.type === 'eraseStroke') {
    return document.layers.some(
      (layer) =>
        layer.kind === 'paint' && layer.locked && layer.strokes.some((stroke) => stroke.id === command.strokeId),
    )
  }

  return false
}

function applyToDocument({
  document,
  command,
}: {
  document: DesignDocument
  command: DesignCommand
}): DesignDocument {
  if (command.type === 'batch') {
    return command.commands.reduce((current, entry) => applyToDocument({ document: current, command: entry }), document)
  }

  const next = cloneDocument({ document })

  if (command.type === 'addStroke') {
    activePaintLayer({ document: next }).strokes.push({
      ...command.stroke,
      points: command.stroke.points.map((point) => ({ ...point })),
    })
    return next
  }

  if (command.type === 'eraseStroke') {
    for (const layer of next.layers) {
      if (layer.kind === 'paint' && !layer.locked) {
        layer.strokes = layer.strokes.filter(
          (stroke) => stroke.id !== command.strokeId,
        )
      }
    }
    return next
  }

  if (command.type === 'clearPaint') {
    for (const layer of next.layers) {
      // Clearing ink leaves locked ink where it is.
      if (layer.kind === 'paint' && !layer.locked) {
        layer.strokes = command.panel ? layer.strokes.filter((stroke) => stroke.panel !== command.panel) : []
      }
    }
    return next
  }

  if (command.type === 'addGraphic') {
    next.layers.push({ ...command.layer })
    return next
  }

  if (command.type === 'addPattern') {
    next.layers.push({ ...command.layer })
    return next
  }

  if (command.type === 'addText') {
    next.layers.push({ ...command.layer })
    return next
  }

  if (command.type === 'updateText') {
    for (const layer of next.layers) {
      if (layer.kind === 'text' && layer.id === command.layerId) {
        layer.content = command.content
      }
    }
    return next
  }

  if (command.type === 'updateLayer') {
    for (const layer of next.layers) {
      if (layer.id !== command.layerId) {
        continue
      }

      if (
        layer.kind === 'graphic' ||
        layer.kind === 'text' ||
        layer.kind === 'pattern'
      ) {
        if (command.patch.x !== undefined) {
          layer.x = command.patch.x
        }

        if (command.patch.y !== undefined) {
          layer.y = command.patch.y
        }

        if (command.patch.scale !== undefined) {
          layer.scale = command.patch.scale
        }

        if (command.patch.scaleY !== undefined && layer.kind !== 'pattern') {
          layer.scaleY = command.patch.scaleY
        }

        // One form per look: a stretch scaled back to square is uniform.
        if (layer.kind !== 'pattern' && layer.scaleY === layer.scale) {
          delete layer.scaleY
        }

        if (command.patch.rotation !== undefined) {
          layer.rotation = command.patch.rotation
        }

        if (command.patch.visible !== undefined) {
          layer.visible = command.patch.visible
        }

        if (command.patch.opacity !== undefined) {
          layer.opacity = Math.min(1, Math.max(0, command.patch.opacity))
        }

        if (command.patch.color !== undefined) {
          if (layer.kind === 'text' || layer.kind === 'pattern') {
            layer.color = command.patch.color
          }

          if (layer.kind === 'graphic') {
            layer.color = command.patch.color
          }
        }
      }

      if (layer.kind === 'graphic' || layer.kind === 'text') {
        for (const flag of ['flipX', 'flipY'] as const) {
          if (command.patch[flag] === true) {
            layer[flag] = true
          } else if (command.patch[flag] === false) {
            delete layer[flag]
          }
        }
      }

      if (layer.kind === 'graphic' && command.patch.recolor !== undefined) {
        const recolor = normalizeRecolor({ recolor: command.patch.recolor })

        if (recolor) {
          layer.recolor = recolor
        } else {
          delete layer.recolor
        }
      }

      // Grouping: images and words only; null takes it out of its group.
      if (layer.kind === 'graphic' || layer.kind === 'text') {
        if (typeof command.patch.group === 'string') {
          layer.group = command.patch.group
        } else if (command.patch.group === null) {
          delete layer.group
        }
      }

      if (layer.kind === 'paint' || layer.kind === 'graphic' || layer.kind === 'text') {
        if (command.patch.locked === true) {
          layer.locked = true
        } else if (command.patch.locked === false) {
          delete layer.locked
        }
      }

      if (layer.kind === 'text') {
        if (command.patch.tracking !== undefined) {
          if (command.patch.tracking === 0) {
            delete layer.tracking
          } else {
            layer.tracking = command.patch.tracking
          }
        }

        if (command.patch.outline === null) {
          delete layer.outline
        } else if (command.patch.outline !== undefined) {
          layer.outline = { ...command.patch.outline }
        }

        applyTextStylePatch({ layer, patch: command.patch })

        if (command.patch.content !== undefined) {
          layer.content = command.patch.content
        }

        if (command.patch.face !== undefined) {
          layer.face = command.patch.face
        }
      }

      if (command.patch.label !== undefined) {
        const nextLabel = command.patch.label.trim().slice(0, 40)
        layer.label = nextLabel.length > 0 ? nextLabel : undefined
      }

      if (layer.kind === 'paint' && command.patch.visible !== undefined) {
        layer.visible = command.patch.visible
      }
    }
    return next
  }

  if (command.type === 'removeLayer') {
    next.layers = next.layers.filter((layer) => layer.id !== command.layerId)
    if (!next.layers.some((layer) => layer.kind === 'paint')) {
      next.layers.push({
        id: createObjectId({ prefix: 'paint' }),
        kind: 'paint',
        visible: true,
        strokes: [],
      })
    }
    return next
  }

  if (command.type === 'setVisibility') {
    for (const layer of next.layers) {
      if (command.layerIds.includes(layer.id) && layer.kind !== 'art') {
        layer.visible = command.visible
      }
    }
    return next
  }

  if (command.type === 'moveLayerToPanel') {
    const placed = command.patch
      ? applyToDocument({ document: next, command: { type: 'updateLayer', layerId: command.layerId, patch: command.patch } })
      : next
    const index = placed.layers.findIndex((layer) => layer.id === command.layerId)
    const layer = placed.layers[index]

    if (!layer || (layer.kind !== 'graphic' && layer.kind !== 'text' && layer.kind !== 'pattern')) {
      return placed
    }

    if (layer.panel !== command.panel) {
      // On top of its new panel's stack.
      placed.layers.splice(index, 1)
      placed.layers.push({ ...layer, panel: command.panel })
    }

    return placed
  }

  if (command.type === 'setStructural') {
    next.structural = { ...next.structural, ...command.structural }
    return next
  }

  next.overrides = [...next.overrides, { ...command.override }]
  return next
}

export function applyCommand({
  stack,
  command,
}: {
  stack: CommandStack
  command: DesignCommand
}): CommandStack {
  // Refused outright, so a locked item's refusal is not an undo step.
  if (editsLockedLayer({ document: stack.document, command })) {
    return stack
  }

  return {
    document: applyToDocument({ document: stack.document, command }),
    past: [...stack.past, cloneDocument({ document: stack.document })],
    future: [],
  }
}

export function undoCommand({
  stack,
}: {
  stack: CommandStack
}): CommandStack {
  const previous = stack.past[stack.past.length - 1]

  if (!previous) {
    return stack
  }

  return {
    document: cloneDocument({ document: previous }),
    past: stack.past.slice(0, -1),
    future: [cloneDocument({ document: stack.document }), ...stack.future],
  }
}

export function redoCommand({
  stack,
}: {
  stack: CommandStack
}): CommandStack {
  const next = stack.future[0]

  if (!next) {
    return stack
  }

  return {
    document: cloneDocument({ document: next }),
    past: [...stack.past, cloneDocument({ document: stack.document })],
    future: stack.future.slice(1),
  }
}

export function canUndo({ stack }: { stack: CommandStack }) {
  return stack.past.length > 0
}

export function canRedo({ stack }: { stack: CommandStack }) {
  return stack.future.length > 0
}

export function isDesignLayer({ layer }: { layer: DesignLayer }) {
  return Boolean(layer.id && layer.kind)
}
