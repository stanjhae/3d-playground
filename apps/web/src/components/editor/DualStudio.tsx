import { type CSSProperties, useEffect, useRef, type ReactNode } from 'react'

import { cn } from '../../lib/cn'
import { showsDualStudio, showsPaintPane } from '../../lib/create-steps'
import { garmentCanPaint } from '../../lib/garments'
import { useEditorStore } from '../../lib/editor-store'
import { useMoodBoard } from '../../lib/mood-board-shared'
import { isOtherPointer } from '../../lib/pointer-owner'
import { isTypingTarget, studioKeyAction } from '../../lib/studio-keys'
import { turnDegrees, turnKeyStep } from '../../lib/selection-frame'
import { announce } from '../../lib/studio-announcer'
import { STUDIO_SPLIT_VAR, dualStudioGridClass, studioSceneClass, studioSplitColumns } from '../../lib/studio-chrome'
import { SIDES_SPLIT_MAX, SIDES_SPLIT_MIN, useStudioMode } from '../../lib/studio-mode'
import { STUDIO_LAYOUT } from '../../lib/studio-flags'
import { useStudioWide } from '../../lib/viewport'
import { Splitter } from '../ui/Splitter'
import { CameraPresetBar } from './CameraPresetBar'
import { PaintCanvas } from './PaintCanvas'
import { RidingSelectionActions, SelectionActions } from './SelectionActions'
import { runStudioAction, studioActionContext } from './studio-actions'

export function DualStudio({
  children,
}: {
  children: ReactNode
}) {
  const garmentId = useEditorStore((state) => state.garmentId)
  const createStep = useEditorStore((state) => state.createStep)
  const studioView = useEditorStore((state) => state.studioView)
  const lgUp = useStudioWide()
  const flatSidesChosen = useStudioMode((state) => state.flatSides)
  // The mood board takes the stage's right at lg: while it is open the flat
  // sides fold away (without changing the setting), so the garment it drops
  // onto keeps its room. Beside both, it was squeezed out of sight.
  const moodBoardOpen = useMoodBoard((state) => state.open)
  const flatSides = flatSidesChosen && !(lgUp && moodBoardOpen)
  const setFlatSides = useStudioMode((state) => state.setFlatSides)
  const sidesSplit = useStudioMode((state) => state.sidesSplit)
  const setSidesSplit = useStudioMode((state) => state.setSidesSplit)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const canPaint = garmentCanPaint({ garmentId })
  const dual = canPaint && showsDualStudio({ step: createStep })
  const paintPane = canPaint && showsPaintPane({ step: createStep })

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) {
        return
      }

      const context = studioActionContext()
      // Alt (Option) + ← or → turns the picked mark or word, a degree (fifteen with Shift),
      // as its rotate handle does; plain arrows nudge and ⌘/Ctrl + arrows resize.
      const turn = turnKeyStep({ key: event.key, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey })
      const turning = context.placeable

      if (turn !== null && turning && turning.kind !== 'pattern' && !turning.locked && context.inDesign && !isTypingTarget({ target: event.target })) {
        event.preventDefault()
        const rotation = turning.rotation + turn
        useEditorStore.getState().updateLayer({ layerId: turning.id, patch: { rotation } })
        announce({ message: `Rotated to ${turnDegrees(rotation)}°.` })
        return
      }

      const action = studioKeyAction({
        key: event.key,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        target: event.target,
        hasSelection: context.placeable !== null,
        drawing: context.drawing,
        canPaste: context.canPaste,
        inDesign: context.inDesign,
        canLock: context.canLock,
        canZoom: context.canZoom,
        canExport: context.canExport,
        canDeselect: context.canDeselect,
        canSelectAll: context.canSelectAll,
        canGroup: context.canGroup,
      })

      if (!action) {
        return
      }

      event.preventDefault()
      runStudioAction({ action, target: event.target })
    }

    function endPaintStroke(event: PointerEvent) {
      if (isOtherPointer({ pointerId: event.pointerId })) {
        return
      }

      const state = useEditorStore.getState()

      if (event.type === 'pointercancel') {
        state.cancelStroke({ pointerType: event.pointerType })
      } else {
        state.endStroke()
      }

      state.endLayerEdit()
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerup', endPaintStroke)
    window.addEventListener('pointercancel', endPaintStroke)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerup', endPaintStroke)
      window.removeEventListener('pointercancel', endPaintStroke)
    }
  }, [])

  // One tree for every step: a different one remounts the 3D canvas and it
  // has to start again. Lay steps out by changing these classes and slots.
  // Below lg the create route draws the canvas in the page flow instead.
  return (
    <div
      ref={gridRef}
      className={dual ? dualStudioGridClass({ flatSides }) : studioSceneClass()}
      style={dual ? ({ [STUDIO_SPLIT_VAR]: studioSplitColumns({ split: sidesSplit }) } as CSSProperties) : undefined}
    >
      {lgUp && paintPane && flatSides ? (
        <div className="h-full min-h-0" data-hint-anchor="garment draw">
          <PaintCanvas layout="quad" />
        </div>
      ) : null}
      {/* How the stage is shared between the flat sides and the garment: drag, or arrow keys. */}
      {lgUp && paintPane && flatSides ? (
        <Splitter
          label="Resize flat sides"
          orientation="vertical"
          value={sidesSplit * 100}
          min={SIDES_SPLIT_MIN * 100}
          max={SIDES_SPLIT_MAX * 100}
          step={5}
          valueText={`Flat sides ${Math.round(sidesSplit * 100)}% of the stage`}
          onChange={({ value }) => setSidesSplit({ split: value / 100 })}
          fromDrag={({ start, dx }) => {
            // The two columns share the grid's width, less its padding and the splitter's own column.
            const grid = gridRef.current
            const style = grid ? getComputedStyle(grid) : null
            const width = grid && style
              ? grid.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight) - 12
              : 1
            return start + (dx / Math.max(1, width)) * 100
          }}
          className="h-full pointer-events-auto"
        />
      ) : null}
      <div
        className={cn('relative h-full min-h-48 lg:min-h-80', {
          hidden: dual && studioView === 'draw',
          'lg:block': true,
        })}
      >
        {children}
        {/*
          Remove, Duplicate and the rest for what is picked: one fixed corner
          above the garment in every tool (collaborator, 5 Dec). At lg it
          shares the top with the flat sides button, in one row that wraps in
          a narrow 3D pane instead of laying one over the other.
        */}
        {dual && lgUp ? (
          <div data-stage-overlay className="@container pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start gap-2">
            {/* A toggle: the flat sides fold away, so the garment can take the whole stage (one name, client review 19 Dec). */}
            {moodBoardOpen ? null : (
              <button
                type="button"
                aria-pressed={flatSides}
                onClick={() => {
                  setFlatSides({ flatSides: !flatSides })
                }}
                className="pointer-events-auto min-h-9 border border-flv-line bg-white/90 px-3 font-body text-sm font-medium whitespace-nowrap text-flv-ink hover:text-flv-accent"
              >
                Flat 2D sides
              </button>
            )}
            <SelectionActions className="ml-auto" />
          </div>
        ) : dual && !STUDIO_LAYOUT ? (
          // On a phone the Flat sides / 3D switch holds the top, so it sits just below.
          // With the 11 Dec layout (`STUDIO_LAYOUT`) it heads the tool panel instead (create route).
          <SelectionActions className="absolute top-16 right-3 z-10" />
        ) : null}
        {/*
          The same actions riding beside the selection frame while one shows (Word's mini toolbar). Not on a
          phone: there it lay over the shirt by the word, where a tap moves the word, and the bar heading the
          tool panel, off the garment, has the same actions.
        */}
        {dual && lgUp ? <RidingSelectionActions /> : null}
        {/* Turn the tee to check a side while designing, as on the publish step. */}
        {dual && lgUp ? (
          <div className="@container pointer-events-auto absolute inset-x-3 bottom-3 z-10 flex justify-center">
            {/* A size container: the bar takes two rows in a narrow pane (`CameraPresetBar`). */}
            <CameraPresetBar />
          </div>
        ) : null}
      </div>
    </div>
  )
}
