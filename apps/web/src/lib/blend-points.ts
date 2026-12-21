import { create } from 'zustand'

import { BLEND_LIMITS } from './base-gradient.ts'
import type { CanonicalBlendPoint, CanonicalDocument, Color } from './canonical-document.ts'
import type { DesignDocument } from './design-document.ts'
import { canonicalPanel, mirrorToRender, renderPanel, rendersMirrored } from './render-projection.ts'
import { colourName, PALETTE_STANDARD } from './colour-palette.ts'
import { getCanonicalDocument, useEditorStore } from './editor-store.ts'
import { announce } from './studio-announcer.ts'
import { resolveTemplate } from './template-manifest.ts'

/**
 * Colour blend areas in the studio (21 Dec): which point is picked, whether
 * the next tap on the garment places a new one, and a point being dragged
 * (shown live, saved as one change when the finger lifts). The saved points
 * are the document's `base.points` (`canonical-document.ts`).
 */
export type BlendPointsView = {
  /** "Add a colour point" is armed: the next tap on the garment (3D or a flat side) places it. */
  placing: boolean
  /** The picked point, by its place in `base.points`. */
  selected: number | null
  /** A point mid-drag, at a canonical panel point: drawn live, not yet saved. */
  dragging: { index: number; panel: string; x: number; y: number } | null
}

export const useBlendPoints = create<BlendPointsView>(() => ({ placing: false, selected: null, dragging: null }))

/** What each handle, flat or 3D, is labelled: "Colour point 2, deep red, on the back". */
export function blendPointName({ index, colorName, panelLabel }: { index: number; colorName: string; panelLabel: string }) {
  return `Colour point ${index + 1}, ${colorName}, on the ${panelLabel.toLowerCase()}`
}

/** A render panel point (what the 3D garment and the flat sides hit) as a canonical point. */
export function canonicalBlendPlace({ template, panel, x, y }: { template: CanonicalDocument['template']; panel: string; x: number; y: number }) {
  const canonical = canonicalPanel({ renderPanel: panel as never, template })
  const mirrored = rendersMirrored({ template, panel: canonical })
  return { panel: canonical, x: mirrorToRender({ mirrored, value: { x } }).x, y }
}

/** A canonical point as a render panel point, for drawing its handle. */
export function renderBlendPlace({ template, point }: { template: CanonicalDocument['template']; point: { panel: string; x: number; y: number } }) {
  const mirrored = rendersMirrored({ template, panel: point.panel })
  return { panel: renderPanel({ panel: point.panel, template }) as string, x: mirrorToRender({ mirrored, value: { x: point.x } }).x, y: point.y }
}

/** The points with the one being dragged where it is now. */
export function draggedPoints({ points, dragging }: { points: readonly CanonicalBlendPoint[]; dragging: BlendPointsView['dragging'] }): CanonicalBlendPoint[] {
  return points.map((point, index) => (dragging && dragging.index === index ? { ...point, panel: dragging.panel, x: dragging.x, y: dragging.y } : point))
}

/**
 * The render document with a dragged point drawn where it is now: every
 * base-fill stamp's points, moved. The rest of the document is the same
 * object, so nothing else redraws.
 */
export function withDraggedPoint({
  document,
  canonical,
  dragging,
}: {
  document: DesignDocument
  canonical: CanonicalDocument
  dragging: BlendPointsView['dragging']
}): DesignDocument {
  if (!dragging || canonical.base.kind !== 'blend') {
    return document
  }

  const moved = renderBlendPlace({ template: canonical.template, point: dragging })
  return {
    ...document,
    layers: document.layers.map((layer) =>
      layer.kind === 'pattern' && layer.gradient?.points
        ? {
            ...layer,
            gradient: {
              ...layer.gradient,
              points: layer.gradient.points.map((point, index) => (index === dragging.index ? { ...point, panel: moved.panel, x: moved.x, y: moved.y } : point)),
            },
          }
        : layer,
    ),
  }
}

/**
 * Where a new point's colour comes from: the brush's colour if no point has
 * it yet, else the first studio palette colour none has, so each new point
 * shows as its own area.
 */
export function nextPointColor({ points, inHand, palette }: { points: readonly CanonicalBlendPoint[]; inHand: Color; palette: readonly Color[] }): Color {
  const used = new Set(points.map((point) => point.color.toLowerCase()))
  return (used.has(inHand.toLowerCase()) ? palette.find((color) => !used.has(color.toLowerCase())) : inHand) ?? inHand
}

export function canAddPoint({ points }: { points: readonly unknown[] }) {
  return points.length < BLEND_LIMITS.maxPoints
}

export function canRemovePoint({ points }: { points: readonly unknown[] }) {
  return points.length > BLEND_LIMITS.minPoints
}

/** "Front", "Left sleeve": a canonical panel as its template names it. */
export function blendPanelLabel({ template, panel }: { template: CanonicalDocument['template']; panel: string }) {
  const resolved = resolveTemplate(template)
  return (resolved.ok ? resolved.manifest.regions[panel]?.label : undefined) ?? panel.charAt(0).toUpperCase() + panel.slice(1)
}

/** One arrow-key nudge of a point, as a share of its panel. */
export const BLEND_NUDGE = 0.02

/** A point moved by an arrow key (`dx`, `dy` in nudges, up positive), held inside its panel. */
export function nudgedPoint<T extends { x: number; y: number }>({ point, dx, dy }: { point: T; dx: number; dy: number }): T {
  const held = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
  return { ...point, x: held(point.x + dx * BLEND_NUDGE), y: held(point.y + dy * BLEND_NUDGE) }
}

/**
 * A tap on the garment while "Add a colour point" is armed: a new point at
 * that render panel point, in a colour no point has yet, picked and saved
 * as one change. True when it was placed.
 */
export function placeBlendPoint({ panel, x, y }: { panel: string; x: number; y: number }) {
  const state = useEditorStore.getState()
  const canonical = getCanonicalDocument()
  const base = canonical.base

  if (base.kind !== 'blend' || !canAddPoint({ points: base.points })) {
    useBlendPoints.setState({ placing: false })
    return false
  }

  const place = canonicalBlendPlace({ template: canonical.template, panel, x, y })
  const color = nextPointColor({ points: base.points, inHand: state.paintColor as Color, palette: PALETTE_STANDARD.map((entry) => entry.value as Color) })
  const placed = state.setBlendPoints({ points: [...base.points, { ...place, color }] })
  useBlendPoints.setState({ placing: false, ...(placed ? { selected: base.points.length } : {}) })

  if (placed) {
    announce({ message: `Colour point ${base.points.length + 1} placed on the ${blendPanelLabel({ template: canonical.template, panel: place.panel }).toLowerCase()}, ${colourName({ color })}.` })
  }

  return placed
}

/** A point moved to a render panel point (a drag's end): one change. */
export function moveBlendPoint({ index, panel, x, y }: { index: number; panel: string; x: number; y: number }) {
  const canonical = getCanonicalDocument()
  const base = canonical.base

  if (base.kind !== 'blend' || !base.points[index]) {
    return false
  }

  const place = canonicalBlendPlace({ template: canonical.template, panel, x, y })
  return useEditorStore.getState().setBlendPoints({ points: base.points.map((point, at) => (at === index ? { ...point, ...place } : point)) })
}
