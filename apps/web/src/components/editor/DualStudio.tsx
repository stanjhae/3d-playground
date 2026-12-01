import { useEffect, type ReactNode } from 'react'

import { cn } from '../../lib/cn'
import { showsDualStudio, showsPaintPane } from '../../lib/create-steps'
import { garmentCanPaint } from '../../lib/garments'
import { useEditorStore } from '../../lib/editor-store'
import { isOtherPointer } from '../../lib/pointer-owner'
import { studioKeyAction } from '../../lib/studio-keys'
import { dualStudioGridClass, studioSceneClass } from '../../lib/studio-chrome'
import { useStudioMode } from '../../lib/studio-mode'
import { useLgUp } from '../../lib/viewport'
import { CameraPresetBar } from './CameraPresetBar'
import { PaintCanvas } from './PaintCanvas'
import { runStudioAction, studioActionContext } from './studio-actions'

export function DualStudio({
  children,
}: {
  children: ReactNode
}) {
  const garmentId = useEditorStore((state) => state.garmentId)
  const createStep = useEditorStore((state) => state.createStep)
  const studioView = useEditorStore((state) => state.studioView)
  const lgUp = useLgUp()
  const flatSides = useStudioMode((state) => state.flatSides)
  const setFlatSides = useStudioMode((state) => state.setFlatSides)
  const canPaint = garmentCanPaint({ garmentId })
  const dual = canPaint && showsDualStudio({ step: createStep })
  const paintPane = canPaint && showsPaintPane({ step: createStep })

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) {
        return
      }

      const context = studioActionContext()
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
    <div className={dual ? dualStudioGridClass({ flatSides }) : studioSceneClass()}>
      {lgUp && paintPane && flatSides ? (
        <div className="h-full min-h-0" data-hint-anchor="panels">
          <PaintCanvas layout="quad" />
        </div>
      ) : null}
      <div
        className={cn('relative h-full min-h-48 lg:min-h-80', {
          hidden: dual && studioView === 'draw',
          'lg:block': true,
        })}
      >
        {children}
        {/* The flat sides fold away, so the garment can take the whole stage. */}
        {dual && lgUp ? (
          <button
            type="button"
            aria-pressed={!flatSides}
            onClick={() => {
              setFlatSides({ flatSides: !flatSides })
            }}
            className="pointer-events-auto absolute top-3 left-3 z-10 min-h-9 border border-flv-line bg-white/90 px-3 font-body text-sm font-medium text-flv-ink hover:text-flv-accent"
          >
            {flatSides ? 'Hide flat sides' : 'Show flat sides'}
          </button>
        ) : null}
        {/* Turn the tee to check a side while designing, as on the publish step. */}
        {dual && lgUp ? (
          <div className="pointer-events-auto absolute inset-x-3 bottom-3 z-10 flex justify-center">
            <CameraPresetBar />
          </div>
        ) : null}
      </div>
    </div>
  )
}
