import { type ReactNode, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
// Lucide 1.x names these by their centre line: a vertical one (triangles left and right) is the
// standard Flip horizontal icon, as in Word; a horizontal one is Flip vertical.
import { TrianglesCenterlineDashedHorizontal, TrianglesCenterlineDashedVertical } from 'lucide-react'
import { Copy, Group, Lock, LockOpen, SquareSplitHorizontal, Trash2, Ungroup, X } from 'lucide-react'

import { cn } from '../../lib/cn'
import { type DesignLayer, isLockedLayer } from '../../lib/design-document'
import { useEditorStore, useSelectionIds } from '../../lib/editor-store'
import { HOUSE_COPY } from '../../lib/house-copy'
import { BAR_GAP_PX, COPY_TO_OTHER_SIDE, placeActionBar } from '../../lib/selection-frame'
import { ridingFrame, useSelectionFrame } from '../../lib/selection-frame-store'
import { layerVoice } from '../../lib/layer-hit'
import { layerLockMessage } from '../../lib/layer-list'
import { announce } from '../../lib/studio-announcer'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { placedTrims } from '../../lib/trims/garment-trims'
import { TrimActions } from '../trims/TrimActions'
import { useStudioWide } from '../../lib/viewport'
import { groupActionFor, runGroupToggle } from './studio-actions'

const NOTHING_PICKED = 'Select an item first'

function actionClass({ on = false }: { on?: boolean } = {}) {
  return cn(
    'inline-flex size-11 shrink-0 lg:size-10 items-center justify-center rounded-full text-flv-ink transition-colors hover:bg-flv-soft hover:text-flv-accent disabled:text-flv-muted disabled:opacity-50 disabled:hover:bg-transparent',
    on && 'bg-flv-soft text-flv-accent',
  )
}

/**
 * In the stage's corner the flips need a pane wide enough for one row with
 * the flat sides button: a second row would cover the artwork note. The bar
 * riding beside the selection always has them.
 */
const FLIP_WHEN_ROOM = '@max-[24rem]:hidden'

/** Items that take the bar's actions: marks, words, prints and whole-side fills. */
function isActionable(layer: DesignLayer | undefined): layer is Extract<DesignLayer, { kind: 'graphic' | 'text' | 'pattern' | 'fill' }> {
  return layer?.kind === 'graphic' || layer?.kind === 'text' || layer?.kind === 'pattern' || layer?.kind === 'fill'
}

/**
 * Remove, Duplicate and the rest for what is picked, in one fixed corner of
 * the stage (collaborator, 5 Dec): above the garment in every tool, so it
 * is never hunted for below whichever panel the tool opens. Remove and
 * Duplicate always hold the first two places; with nothing picked the bar
 * stays, greyed, so the corner never jumps. On a phone it waits for a pick
 * instead: there it sits on the garment itself, four dead buttons over the
 * shoulder (MVP pass, 8 Dec), and its buttons take a 44px finger.
 */
export function SelectionActions({ className, riding = false }: { className?: string; /** The copy that rides beside the selection frame (`RidingSelectionActions`). */ riding?: boolean }) {
  const ridingShown = useSelectionFrame((state) => state.riding)
  const layers = useEditorStore((state) => state.document.layers)
  const selection = useSelectionIds()
  const picked = selection.flatMap((id) => {
    const layer = layers.find((entry) => entry.id === id)
    return isActionable(layer) ? [layer] : []
  })
  const store = useEditorStore.getState
  const lgUp = useStudioWide()
  // Only while it is still there: an undo can take the picked trim away.
  const selectedTrimId = useEditorStore((state) => {
    const id = state.selectedTrimId
    const trims = state.document.trims
    return id && placedTrims(trims).some((entry) => entry.id === id) ? id : null
  })

  // While the bar rides beside a selection, the fixed one stands aside: one bar, never two.
  if (ridingShown && !riding) {
    return null
  }

  // A pocket or button picked in the Trims tool (marks and trims are never picked together).
  if (selectedTrimId && picked.length === 0) {
    return (
      <Bar className={className} label="Trim actions">
        <TrimActions trimId={selectedTrimId} actionClass={actionClass} />
      </Bar>
    )
  }

  if (picked.length > 1) {
    const ids = picked.map((layer) => layer.id)
    const count = `${picked.length} items`
    const locked = picked.every((layer) => isLockedLayer({ layer }))
    const grouping = groupActionFor({ layerIds: ids })

    return (
      <Bar className={className} label={`Actions for ${count}`}>
        <button
          type="button"
          aria-label={`Remove ${count}`}
          data-tip="Remove"
          data-shortcut={STUDIO_SHORTCUT.remove}
          className={actionClass()}
          onClick={() => {
            store().removeLayers({ layerIds: ids })
            announce({ message: `${count} removed. Undo brings them back.` })
          }}
        >
          <Trash2 aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          aria-label={`Duplicate ${count}`}
          data-tip="Duplicate"
          data-shortcut={STUDIO_SHORTCUT.duplicate}
          className={actionClass()}
          onClick={() => {
            store().duplicateLayers({ layerIds: ids })
            announce({ message: `${count} duplicated.` })
          }}
        >
          <Copy aria-hidden className="size-4" />
        </button>
        {grouping ? (
          <button
            type="button"
            aria-label={`${grouping === 'group' ? 'Group' : 'Ungroup'} ${count}`}
            data-tip={grouping === 'group' ? 'Group: move them together' : 'Ungroup'}
            data-shortcut={grouping === 'group' ? STUDIO_SHORTCUT.group : STUDIO_SHORTCUT.ungroup}
            className={actionClass()}
            onClick={() => runGroupToggle({ layerIds: ids })}
          >
            {grouping === 'group' ? <Group aria-hidden className="size-4" /> : <Ungroup aria-hidden className="size-4" />}
          </button>
        ) : null}
        <button
          type="button"
          aria-label={locked ? `Unlock ${count}` : `Lock ${count}`}
          aria-pressed={locked}
          data-tip={locked ? 'Unlock' : 'Lock'}
          data-shortcut={STUDIO_SHORTCUT.lock}
          className={actionClass({ on: locked })}
          onClick={() => {
            store().updateLayers({ layerIds: ids, patch: { locked: !locked } })
            announce({ message: locked ? `${count} unlocked.` : `${count} locked.` })
          }}
        >
          {locked ? <Lock aria-hidden className="size-4" /> : <LockOpen aria-hidden className="size-4" />}
        </button>
        <button
          type="button"
          aria-label="Deselect"
          data-tip="Deselect"
          data-shortcut="Esc"
          className={actionClass()}
          onClick={() => store().selectLayer({ selectedLayerId: null })}
        >
          <X aria-hidden className="size-4" />
        </button>
      </Bar>
    )
  }

  const layer = picked[0] ?? null

  if (!layer && !lgUp) {
    return null
  }

  const fill = layer?.kind === 'fill'
  const locked = layer !== null && !fill && layer.kind !== 'pattern' && layer.locked === true
  // A print and a whole-side fill are one per side: nothing to duplicate or lock.
  const single = layer !== null && !fill && layer.kind !== 'pattern'
  const tip = (label: string) => (layer ? label : NOTHING_PICKED)
  // Marks and words turn over (`flipX`, `flipY`); a print or a fill has nothing to flip.
  const flips = layer !== null && (layer.kind === 'graphic' || layer.kind === 'text') ? layer : null

  return (
    <Bar className={className} label="Item actions">
      <button
        type="button"
        disabled={!layer || locked}
        aria-label={HOUSE_COPY.removeItem}
        data-tip={tip(locked ? 'Unlock it to remove' : HOUSE_COPY.removeItem)}
        data-shortcut={STUDIO_SHORTCUT.remove}
        className={actionClass()}
        onClick={() => {
          if (!layer) {
            return
          }

          store().removeLayer({ layerId: layer.id })
          announce({ message: `${layer.kind === 'fill' ? 'Fill' : layerVoice({ layer })} removed. Undo brings it back.` })
        }}
      >
        <Trash2 aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        disabled={!single}
        aria-label={HOUSE_COPY.duplicateItem}
        data-tip={tip(single ? HOUSE_COPY.duplicateItem : 'One per side: nothing to duplicate')}
        data-shortcut={STUDIO_SHORTCUT.duplicate}
        className={actionClass()}
        onClick={() => {
          if (layer && single) {
            store().duplicateLayer({ layerId: layer.id })
          }
        }}
      >
        <Copy aria-hidden className="size-4" />
      </button>
      {/* Turn it over where it is: the standard flip icons, as in Word and Figma. */}
      <button
        type="button"
        disabled={!flips || locked}
        aria-label="Flip horizontal"
        aria-pressed={Boolean(flips?.flipX)}
        data-tip={tip(flips ? 'Flip horizontal' : 'This item doesn’t flip')}
        className={cn(actionClass({ on: Boolean(flips?.flipX) }), FLIP_WHEN_ROOM)}
        onClick={() => {
          if (flips && !locked) {
            store().updateLayer({ layerId: flips.id, patch: { flipX: !flips.flipX } })
            announce({ message: `${layerVoice({ layer: flips })} flipped horizontally.` })
          }
        }}
      >
        <TrianglesCenterlineDashedVertical aria-hidden data-icon="flip-horizontal" className="size-4" />
      </button>
      <button
        type="button"
        disabled={!flips || locked}
        aria-label="Flip vertical"
        aria-pressed={Boolean(flips?.flipY)}
        data-tip={tip(flips ? 'Flip vertical' : 'This item doesn’t flip')}
        className={cn(actionClass({ on: Boolean(flips?.flipY) }), FLIP_WHEN_ROOM)}
        onClick={() => {
          if (flips && !locked) {
            store().updateLayer({ layerId: flips.id, patch: { flipY: !flips.flipY } })
            announce({ message: `${layerVoice({ layer: flips })} flipped vertically.` })
          }
        }}
      >
        <TrianglesCenterlineDashedHorizontal aria-hidden data-icon="flip-vertical" className="size-4" />
      </button>
      {/* A copy on the other side in one press (the back of a front print, the other sleeve): not a flip, so its own name and icon. */}
      <button
        type="button"
        disabled={!layer || fill}
        aria-label={COPY_TO_OTHER_SIDE}
        data-tip={tip(`${COPY_TO_OTHER_SIDE}: a mirrored copy on the back or the other sleeve`)}
        className={actionClass()}
        onClick={() => {
          if (layer && !fill) {
            store().copyLayerToOpposite({ layerId: layer.id })
            announce({ message: `${layerVoice({ layer })} copied to the other side.` })
          }
        }}
      >
        <SquareSplitHorizontal aria-hidden className="size-4" />
      </button>
      <button
        type="button"
        disabled={!single}
        aria-label={locked ? 'Unlock' : 'Lock'}
        aria-pressed={locked}
        data-tip={tip(locked ? 'Unlock' : 'Lock')}
        data-shortcut={STUDIO_SHORTCUT.lock}
        className={actionClass({ on: locked })}
        onClick={() => {
          if (layer && layer.kind !== 'fill' && single) {
            store().updateLayer({ layerId: layer.id, patch: { locked: !locked } })
            announce({ message: layerLockMessage({ name: layerVoice({ layer }), locked: !locked }) })
          }
        }}
      >
        {locked ? <Lock aria-hidden className="size-4" /> : <LockOpen aria-hidden className="size-4" />}
      </button>
    </Bar>
  )
}

/** The stage's own switches and notes along its top, which the riding bar never covers. */
function stageChrome() {
  return [...document.querySelectorAll('[data-stage-overlay] > *, [data-atlas-note]')]
}

/**
 * The action bar riding beside the selection frame, as Word's mini toolbar
 * (client review, 19 Dec): above the frame by default, below it near the
 * stage's top, then to its right or left (`placeActionBar`), and never over
 * a handle's reach. It follows the 3D garment's frame (`CornerHandles`);
 * a flat side has its own riding toolbar (`SelectionToolbar`), so two bars
 * never stack there. Drawn over the page so no panel clips it.
 * Placed without a render whenever the frame, the layout or the view
 * changes (never in a loop); while a handle is held it fades, as
 * the frame changes under it. With no frame on screen it hides, and the
 * fixed bar (`SelectionActions`) stands in.
 */
export function RidingSelectionActions() {
  const holder = useRef<HTMLDivElement | null>(null)
  const shown = useSelectionFrame((state) => state.riding)
  const dragging = useEditorStore((state) => state.activeLayerEdit !== null)

  useEffect(() => {
    let raf = 0
    let watched: Element[] = []
    // Placed when something moves it, never in a loop: an idle studio requests no frames (render-idle).
    const resized = new ResizeObserver(() => schedule())
    // The artwork note comes and goes on its own: the bar makes way when it does.
    const changed = new MutationObserver(() => schedule())

    function schedule() {
      if (!raf) {
        raf = requestAnimationFrame(place)
      }
    }

    function watch({ elements, framed }: { elements: Element[]; framed: boolean }) {
      if (elements.length === watched.length && elements.every((each, index) => each === watched[index])) {
        return
      }

      resized.disconnect()
      changed.disconnect()
      elements.forEach((each) => resized.observe(each))

      // The note is mounted beside the canvas, not in it. Nothing to make way for with no frame about.
      if (framed) {
        changed.observe(document.body, { childList: true, subtree: true })
      }

      watched = elements
    }

    function place() {
      raf = 0
      const element = holder.current
      const { riding } = useSelectionFrame.getState()
      const frame = ridingFrame()
      const seen = frame !== null
      // Every reported surface and its stage, shown or hidden: one coming back into view (Flat / 3D) places the bar again.
      const reported = Object.values(useSelectionFrame.getState().frames).flatMap((each) => (each ? [each] : []))
      const chrome = stageChrome()
      watch({ elements: [...new Set([...reported.flatMap((each) => [each.element, each.stage]), ...chrome, ...(element ? [element] : [])])], framed: reported.length > 0 })

      if (seen !== riding) {
        useSelectionFrame.setState({ riding: seen })
      }

      if (!element || !frame) {
        return
      }

      const bar = { width: element.offsetWidth, height: element.offsetHeight }
      const avoid = chrome.map((each) => each.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0)
      // A pane narrower than the bar: it may spill past the pane, never past the window.
      const room = bar.width + BAR_GAP_PX * 2
      const from = Math.max(0, Math.min(frame.stage.left, window.innerWidth - room))
      const stage = { ...frame.stage, left: from, right: Math.max(Math.min(frame.stage.right, window.innerWidth), from + room) }
      const at = placeActionBar({ frame: frame.reach, stage, bar, avoid })
      element.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`
      element.dataset.side = at.side
    }

    // A new frame report (the garment drew), a switch of surface, the bar shown; a scroll, a resize, or a press that changed the view.
    const unsubscribe = useSelectionFrame.subscribe((state, before) => {
      if (state.frames !== before.frames || state.active !== before.active || state.riding !== before.riding) {
        schedule()
      }
    })
    const events = ['scroll', 'resize', 'pointerup', 'keyup'] as const
    events.forEach((name) => window.addEventListener(name, schedule, { capture: true, passive: true }))
    schedule()

    return () => {
      cancelAnimationFrame(raf)
      unsubscribe()
      resized.disconnect()
      changed.disconnect()
      events.forEach((name) => window.removeEventListener(name, schedule, { capture: true }))
      useSelectionFrame.setState({ riding: false })
    }
  }, [])

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      ref={holder}
      data-testid="riding-selection-actions"
      className={cn('pointer-events-none fixed top-0 left-0 z-30 transition-opacity', shown ? 'opacity-100' : 'invisible opacity-0', dragging && 'opacity-0')}
    >
      {shown ? <SelectionActions riding className={dragging ? 'pointer-events-none' : undefined} /> : null}
    </div>,
    document.body,
  )
}

function Bar({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      data-testid="selection-actions"
      className={cn(
        'pointer-events-auto flex items-center gap-0.5 rounded-full border border-flv-line bg-white/95 p-1 shadow-sm backdrop-blur',
        className,
      )}
    >
      {children}
    </div>
  )
}
