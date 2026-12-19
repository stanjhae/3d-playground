import { create } from 'zustand'

import type { Rect } from './selection-frame'

/**
 * Where the selection frame is on screen right now, so the action bar can
 * ride beside it (`RidingSelectionActions`). A surface reports its frame
 * (the 3D garment today, as `scene`; a flat side may as `flat:<panel>`).
 * `active` is the surface the pointer last went down on, whose frame the
 * bar follows when several show one. Display only: never saved.
 */
export type FrameSource = 'flat' | 'scene'

/**
 * A frame as one surface reports it: `reach` (its handles' reach) in CSS
 * pixels from `element`'s top-left corner, and `stage`, the element the bar
 * stays inside. Both elements are measured again whenever it is read, so a
 * scroll or a resize never leaves the bar behind.
 */
export type ReportedFrame = { key: string; reach: Rect; element: HTMLElement; stage: HTMLElement }

/** A frame placed on the page now, in viewport pixels. */
export type PlacedFrame = { key: string; reach: Rect; stage: Rect }

type SelectionFrameState = {
  /** By surface: `scene`, or `flat:<panel>` for each flat side. */
  frames: Partial<Record<string, ReportedFrame>>
  active: FrameSource
  /** The riding bar is on screen, so the fixed one stands aside. */
  riding: boolean
}

export const useSelectionFrame = create<SelectionFrameState>(() => ({ frames: {}, active: 'scene', riding: false }))

function same(a: Rect, b: Rect) {
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.right - b.right) < 0.5 && Math.abs(a.bottom - b.bottom) < 0.5
}

/** A surface's frame (null: it shows none). Unchanged frames don't notify. */
export function reportFrame({ source, frame }: { source: string; frame: ReportedFrame | null }) {
  const now = useSelectionFrame.getState().frames[source]

  if (!frame && !now) {
    return
  }

  if (frame && now && now.key === frame.key && same(now.reach, frame.reach) && now.element === frame.element && now.stage === frame.stage) {
    return
  }

  useSelectionFrame.setState((state) => ({ frames: { ...state.frames, [source]: frame ?? undefined } }))
}

/**
 * The frame the bar rides beside: the active surface's first, else any
 * other's, and only one whose element is still on screen (a hidden 3D
 * canvas keeps its last report). `stage` is measured now.
 */
export function ridingFrame(): PlacedFrame | null {
  const { frames, active } = useSelectionFrame.getState()
  const entries = Object.entries(frames).filter((entry): entry is [string, ReportedFrame] => entry[1] !== undefined)
  entries.sort(([a], [b]) => Number(!a.startsWith(active)) - Number(!b.startsWith(active)))

  for (const [, frame] of entries) {
    if (!frame.element.isConnected || !frame.stage.isConnected) {
      continue
    }

    const box = frame.element.getBoundingClientRect()
    const stage = frame.stage.getBoundingClientRect()

    if (box.width > 1 && box.height > 1 && stage.width > 1 && stage.height > 1) {
      return {
        key: frame.key,
        reach: { left: box.left + frame.reach.left, top: box.top + frame.reach.top, right: box.left + frame.reach.right, bottom: box.top + frame.reach.bottom },
        stage: { left: stage.left, top: stage.top, right: stage.right, bottom: stage.bottom },
      }
    }
  }

  return null
}

export function activateFrameSource({ source }: { source: FrameSource }) {
  if (useSelectionFrame.getState().active !== source) {
    useSelectionFrame.setState({ active: source })
  }
}

/**
 * Guides shown on the 3D garment while a drag has snapped: the centre
 * line (`x`, a panel share), a trim anchor's line, and the turn the frame
 * holds. The flat side draws its own (`SnapGuideOverlay`).
 */
export type SurfaceGuides = {
  panel: string | null
  xs: number[]
  ys: number[]
  /** The angle a turn has reached, whole degrees, while the rotate handle is held. */
  turn: number | null
  /** The turn holds a snap (0, 45, 90 degrees…). */
  turnSnapped: boolean
}

export const NO_SURFACE_GUIDES: SurfaceGuides = { panel: null, xs: [], ys: [], turn: null, turnSnapped: false }

export const useSurfaceGuides = create<SurfaceGuides>(() => ({ ...NO_SURFACE_GUIDES }))

export function showSurfaceGuides(guides: Partial<SurfaceGuides>) {
  const now = useSurfaceGuides.getState()
  const next = { ...NO_SURFACE_GUIDES, ...guides }

  if (now.panel === next.panel && now.turn === next.turn && now.turnSnapped === next.turnSnapped && now.xs.join() === next.xs.join() && now.ys.join() === next.ys.join()) {
    return
  }

  useSurfaceGuides.setState(next)
}

export function clearSurfaceGuides() {
  showSurfaceGuides({})
}
