/**
 * Selection chrome: the bounding box and handles drawn around the selected
 * mark on a panel canvas, and the outline on a picked or hovered mesh.
 * They are studio-only. Published art comes from `rasterizeLayers`, which
 * never sees the selection, and stills are taken from the 3D canvas with
 * the outline off while the views are captured (#156).
 */

import { create } from 'zustand'

import type { PanelId } from './design-document'

/** The house accent (`--color-flv-accent`): what is selected reads as the thing being edited (tester, 22 Nov). */
export const SELECTION_COLOR = '#e0141f'

/**
 * Whether a mesh is one open layer of cloth. The outline is an inflated
 * back-facing shell, so on such a mesh the shell shows through the neck,
 * armholes, cuffs and hem as a speckled lining instead of an edge: it
 * gets none. That is
 * - a garment draped from its pattern (`body-pattern`: a baked GLB, or the
 *   live drape in Pattern mode), and
 * - every piece of a template-built garment (`printUv`: it carries print
 *   UVs, `scripts/build-template.mjs`). They are simulated cloth, one layer
 *   thick: on the real tee the gold showed inside the collar and the cuffs
 *   of every new design (founder beta, 19 Nov).
 * The early drawn tee (`@1`–`@3`) is a closed shell and keeps its outline.
 */
export function isOpenClothMesh({ name, printUv = false }: { name: string; printUv?: boolean }) {
  return name === 'body-pattern' || printUv
}

export function meshOutlineVisible({
  canPick,
  isSelected,
  hovered,
  capturingAngles,
  openCloth = false,
}: {
  canPick: boolean
  isSelected: boolean
  hovered: boolean
  capturingAngles: boolean
  openCloth?: boolean
}) {
  return canPick && !capturingAngles && !openCloth && (isSelected || hovered)
}

/**
 * The side being edited is outlined on the 3D cloth (tester, 22 Nov), but a
 * line left on all the time read as a flaw: red lines on a white dress
 * (collaborator, 5 Dec). It now shows only to say which side is which:
 * for a moment after a side is picked, and while the pointer is over that
 * side's 2D panel. It is the accent at 60%, never full strength.
 */
export const ACTIVE_OUTLINE_OPACITY = 0.6
/** After a side switch the outline holds this long, then fades out… */
export const ACTIVE_OUTLINE_HOLD_MS = 400
/** …and is gone this long after the switch. */
export const ACTIVE_OUTLINE_FADE_MS = 1200
/** The fade in steps, each a repaint of the print: a few are enough at this size. */
const FADE_STEPS = 4

/**
 * How strongly to draw the active side's outline now, and in how many ms
 * that changes (null: not until something else does). Hidden outside the
 * design step and always while stills are captured.
 */
export function activeOutlineOpacity({
  designing,
  capturingAngles,
  pointerOverPanel,
  sinceSwitchMs,
}: {
  designing: boolean
  capturingAngles: boolean
  /** The pointer is over the 2D panel of the side being edited. */
  pointerOverPanel: boolean
  /** Since the side was last switched; Infinity when it never was. */
  sinceSwitchMs: number
}): { opacity: number; nextChangeMs: number | null } {
  if (!designing || capturingAngles) {
    return { opacity: 0, nextChangeMs: null }
  }

  if (pointerOverPanel) {
    return { opacity: ACTIVE_OUTLINE_OPACITY, nextChangeMs: null }
  }

  const since = Math.max(0, sinceSwitchMs)

  if (since >= ACTIVE_OUTLINE_FADE_MS) {
    return { opacity: 0, nextChangeMs: null }
  }

  if (since < ACTIVE_OUTLINE_HOLD_MS) {
    return { opacity: ACTIVE_OUTLINE_OPACITY, nextChangeMs: ACTIVE_OUTLINE_HOLD_MS - since }
  }

  // Down from full in FADE_STEPS levels, then none at the end of the fade.
  const stepMs = (ACTIVE_OUTLINE_FADE_MS - ACTIVE_OUTLINE_HOLD_MS) / FADE_STEPS
  const step = Math.min(FADE_STEPS, Math.floor((since - ACTIVE_OUTLINE_HOLD_MS) / stepMs) + 1)
  const level = 1 - step / (FADE_STEPS + 1)
  const nextAt = ACTIVE_OUTLINE_HOLD_MS + step * stepMs

  return { opacity: Math.round(ACTIVE_OUTLINE_OPACITY * level * 1000) / 1000, nextChangeMs: nextAt - since }
}

/**
 * The 2D panel the pointer is over, if any. The studio fills it in from
 * each panel's frame (`data-panel-frame`, see `watchPanelPointer`); the
 * panel canvas may also set it directly.
 */
export const usePanelPointer = create<{ panel: PanelId | null }>(() => ({ panel: null }))

/** The side whose 2D panel frame, or thumbnail or tab (`data-panel-target`), holds `target`, or null. */
export function panelFrameAt(target: EventTarget | null): PanelId | null {
  const element = target && typeof (target as Element).closest === 'function' ? (target as Element) : null
  return (
    element?.closest<HTMLElement>('[data-panel-frame]')?.dataset.panelFrame ??
    element?.closest<HTMLElement>('[data-panel-target]')?.dataset.panelTarget ??
    null
  )
}

/** Keeps `usePanelPointer` current from pointer movement over the page; returns the stop. */
export function watchPanelPointer({ root = globalThis.document }: { root?: Document } = {}) {
  if (!root) {
    return () => {}
  }

  const over = (event: Event) => {
    const panel = panelFrameAt(event.target)

    if (usePanelPointer.getState().panel !== panel) {
      usePanelPointer.setState({ panel })
    }
  }
  // Off the window altogether.
  const out = (event: Event) => {
    if (!(event as PointerEvent).relatedTarget && usePanelPointer.getState().panel !== null) {
      usePanelPointer.setState({ panel: null })
    }
  }

  root.addEventListener('pointerover', over)
  root.addEventListener('pointerout', out)

  return () => {
    root.removeEventListener('pointerover', over)
    root.removeEventListener('pointerout', out)
    usePanelPointer.setState({ panel: null })
  }
}
