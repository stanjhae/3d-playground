import { useEffect, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { garmentPanels } from '../../lib/garments'
import { armTouchGraphicDrag, startGraphicDrag, touchGraphicDragActive } from '../../lib/graphic-drag'
import type { GraphicAsset } from '../../lib/graphics-library'
import { decodeLayerImage } from '../../lib/layer-images'

/**
 * Adds a graphic to the side being worked on, and says where it went: a tap
 * adds at once, so nobody waits to tap the cloth. The note holds only while
 * that graphic is still the selection: removed, undone or deselected, it goes.
 */
export function useAddGraphic({ next }: { next: string }) {
  const addGraphic = useEditorStore((state) => state.addGraphic)
  const garmentId = useEditorStore((state) => state.garmentId)
  const paintPanel = useEditorStore((state) => state.paintPanel)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<{ layerId: string; message: string } | null>(null)
  const addedStillSelected = useEditorStore((state) => added !== null && state.selectedLayerId === added.layerId)
  const side = (garmentPanels({ garmentId }).find((panel) => panel.id === paintPanel)?.label ?? 'front').toLowerCase()

  function add({ asset }: { asset: GraphicAsset }) {
    setError(null)
    addGraphic({ src: asset.src })
    const layerId = useEditorStore.getState().selectedLayerId
    setAdded(layerId ? { layerId, message: `${asset.label} added to the ${side}. ${next}` } : null)
    void decodeLayerImage({ src: asset.src }).then((buffer) => {
      if (!buffer) {
        setError(`${asset.label} could not load onto the cloth. Try another mark.`)
      }
    })
  }

  return { add, message: added && addedStillSelected ? added.message : null, error }
}

/**
 * Graphics as tiles: click or tap one to add it, or drag it onto the garment
 * (a finger holds it first). On touch only a still, short press adds: a
 * finger that moved was scrolling, and one that held was lifting the graphic
 * (client review, 19 Dec: scrolling the library put graphics on the shirt).
 */
export function GraphicTiles({
  label,
  assets,
  onAdd,
  className,
}: {
  label: string
  assets: readonly GraphicAsset[]
  onAdd: ({ asset }: { asset: GraphicAsset }) => void
  className?: string
}) {
  const list = useRef<HTMLUListElement | null>(null)
  const cancelTouchDrag = useRef<(() => void) | null>(null)
  const notATap = useRef(false)

  // A finger carrying a graphic must not scroll the library under it. The
  // listener is there from the first touch, so the browser waits for it.
  useEffect(() => {
    const element = list.current

    if (!element) {
      return
    }

    function holdScroll(event: TouchEvent) {
      if (touchGraphicDragActive() && event.cancelable) {
        event.preventDefault()
      }
    }

    element.addEventListener('touchmove', holdScroll, { passive: false })
    return () => {
      element.removeEventListener('touchmove', holdScroll)
    }
  }, [])

  useEffect(() => () => cancelTouchDrag.current?.(), [])

  return (
    <ul
      ref={list}
      aria-label={label}
      className={cn('grid touch-pan-y gap-2', className)}
    >
      {assets.map((asset) => (
        <li key={asset.id}>
          <button
            type="button"
            data-tip={asset.tags.length > 0 ? `${asset.label}: ${asset.tags.join(', ')}` : asset.label}
            draggable
            data-graphic-tile={asset.id}
            onDragStart={(event) => {
              startGraphicDrag({ dataTransfer: event.dataTransfer, src: asset.src })
            }}
            // HTML5 drag never starts from a finger: hold the tile, then
            // drag it onto a panel or the cloth (`armTouchGraphicDrag`).
            onPointerDown={(event) => {
              notATap.current = false

              if (event.pointerType !== 'touch' || !event.isPrimary) {
                return
              }

              const tile = event.currentTarget
              // The browser's own long-press drag would cancel this one.
              tile.draggable = false
              cancelTouchDrag.current?.()
              cancelTouchDrag.current = armTouchGraphicDrag({
                pointerId: event.pointerId,
                clientX: event.clientX,
                clientY: event.clientY,
                src: asset.src,
                onEnd: ({ tap }) => {
                  notATap.current = !tap
                  tile.draggable = true
                  cancelTouchDrag.current = null
                },
              })
            }}
            onContextMenu={(event) => {
              if (touchGraphicDragActive()) {
                event.preventDefault()
              }
            }}
            onClick={(event) => {
              // A key press or a screen reader's click (detail 0) always adds.
              if (notATap.current && event.detail > 0) {
                notATap.current = false
                return
              }

              onAdd({ asset })
            }}
            className="flex min-h-24 w-full touch-pan-y flex-col items-center justify-center gap-2 border border-flv-line bg-flv-paper p-2 select-none [-webkit-touch-callout:none] hover:border-flv-accent"
          >
            <img
              src={asset.src}
              alt=""
              width={96}
              height={56}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-14 w-full object-contain"
            />
            <span className="text-center font-body text-xs leading-tight font-medium text-flv-ink">{asset.label}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
