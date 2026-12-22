import { BringToFront, ChevronDown, Copy, Lock, PencilLine, SendToBack, Trash2, TrianglesCenterlineDashedHorizontal, TrianglesCenterlineDashedVertical } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '../../lib/cn'
import { isCanonicalGarment } from '../../lib/concept-flags'
import { TEXT_FACES, type TextFace } from '../../lib/design-document'
import type { GarmentId } from '../../lib/design-schema'
import { useEditorStore } from '../../lib/editor-store'
import { type PlaceableLayer, canvasLayerFrame, layerVoice, rotateHandleBelow } from '../../lib/layer-hit'
import { INK_COLORS } from '../../lib/paint-colors'
import { FRAME_STALK_PX, FRAME_TARGET_PX } from '../../lib/selection-frame'
import { announce } from '../../lib/studio-announcer'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { TEXT_FACE_CATALOGUE } from '../../lib/text-face-catalogue'
import { dockToolbar, placeToolbar } from '../../lib/toolbar-place'
import { ColourChoice } from './ColourChoice'

export const BUTTON =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-flv-ink hover:bg-flv-soft hover:text-flv-accent aria-expanded:bg-flv-soft'

const FLIPS = [
  { key: 'flipX', way: 'horizontal', icon: TrianglesCenterlineDashedVertical },
  { key: 'flipY', way: 'vertical', icon: TrianglesCenterlineDashedHorizontal },
] as const

export function Divider() {
  return <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-flv-line" />
}

/** The colour a mark or word wears, or null when it keeps its own (an image on the tee). */
export function selectionColour({ layer, garmentId }: { layer: PlaceableLayer; garmentId: GarmentId }) {
  if (layer.kind === 'text' || layer.kind === 'pattern') {
    return layer.color
  }

  if (isCanonicalGarment({ garmentId })) {
    return null
  }

  return layer.color ?? INK_COLORS[0]?.value ?? '#1a1c22'
}

/**
 * A small panel under (or over) a toolbar button: fixed to the window so the
 * panel's own edges never clip it. Esc or a press elsewhere closes it and
 * focus goes back to the button. A dialog, so Esc here never also deselects.
 */
export function ToolbarPopover({
  anchor,
  label,
  above,
  onClose,
  children,
}: {
  anchor: HTMLElement
  label: string
  above: boolean
  onClose: ({ refocus }: { refocus: boolean }) => void
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement | null>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const box = anchor.getBoundingClientRect()
    const element = panel.current
    const width = element?.offsetWidth ?? 0
    const height = element?.offsetHeight ?? 0
    const roomAbove = box.top - height - 8 > 8
    const roomBelow = box.bottom + 8 + height < window.innerHeight - 8
    const goAbove = above ? roomAbove || !roomBelow : !roomBelow && roomAbove
    const left = Math.min(Math.max(8, box.left + box.width / 2 - width / 2), window.innerWidth - width - 8)
    setPlace({ left, top: goAbove ? box.top - height - 8 : box.bottom + 8 })
  }, [anchor, above])

  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // Into the panel once, on the current choice.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[aria-pressed="true"], button, input')?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onClose = (args: { refocus: boolean }) => closeRef.current(args)

    function onDown(event: PointerEvent) {
      const target = event.target as Node

      if (!panel.current?.contains(target) && !anchor.contains(target)) {
        onClose({ refocus: false })
      }
    }

    function onResize() {
      onClose({ refocus: false })
    }

    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('resize', onResize)
    }
  }, [anchor])

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={label}
      className="fixed z-[150] w-max max-w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-flv-line bg-white p-3 shadow-[0_12px_32px_rgb(0_0_0/0.16)]"
      style={{ left: place?.left ?? -9999, top: place?.top ?? -9999 }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose({ refocus: true })
        }
      }}
    >
      {children}
    </div>,
    document.body,
  )
}

/**
 * Keeps a toolbar fixed to the window beside an anchor on a panel, so a
 * small panel's edges never cut it off: each frame it follows the anchor
 * (which moves as the panel pans, zooms or scrolls), and hides once it is
 * scrolled out of view. The anchor spans the item from top to bottom; the
 * toolbar goes above it or, with `data-below`, under it, kept on the
 * item's panel and inside the flat sides (`placeToolbar`), so it never
 * covers the item, the tools beside the sides or a side's name.
 */
export function useFollowAnchor({
  anchor,
  bar,
}: {
  anchor: RefObject<HTMLDivElement | null>
  bar: RefObject<HTMLDivElement | null>
}) {
  useLayoutEffect(() => {
    const element = bar.current
    const mark = anchor.current

    if (!element || !mark) {
      return
    }

    const clippers: HTMLElement[] = []

    for (let parent = mark.parentElement; parent; parent = parent.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(parent)

      if (/(auto|scroll|hidden|clip)/.test(`${overflowX} ${overflowY}`)) {
        clippers.push(parent)
      }
    }

    const frameNode = mark.closest<HTMLElement>('[data-panel-frame]')
    const boundsNode = mark.closest<HTMLElement>('[data-toolbar-bounds]')
    // The row under the one side shown (a phone's Flat view): the toolbar docks there when the side is too narrow for it.
    const dockNode = boundsNode?.querySelector<HTMLElement>('[data-toolbar-dock]') ?? null
    let frame = 0
    let last = ''

    function follow() {
      frame = requestAnimationFrame(follow)

      if (!element || !mark) {
        return
      }

      const point = mark.getBoundingClientRect()
      const viewport = { width: document.documentElement.clientWidth, height: window.innerHeight }
      const offScreen = point.bottom < 0 || point.top > viewport.height
      const hidden = offScreen || clippers.some((parent) => {
        const box = parent.getBoundingClientRect()
        return point.bottom < box.top || point.top > box.bottom || point.left < box.left || point.left > box.right
      })
      const whole = { left: 0, top: 0, right: viewport.width, bottom: viewport.height }
      const bounds = boundsNode?.getBoundingClientRect() ?? whole
      const size = { width: element.offsetWidth, height: element.offsetHeight }
      const side = frameNode?.getBoundingClientRect() ?? bounds
      const docked = dockToolbar({ size, frame: side, dock: dockNode?.getBoundingClientRect() ?? null, viewport })
      const { left, top } =
        docked ??
        placeToolbar({
          mark: { top: point.top, bottom: point.bottom, x: point.left },
          size,
          frame: side,
          bounds,
          viewport,
          preferBelow: mark.dataset.below === 'true',
        })
      const next = `${left},${top},${hidden},${Boolean(docked)}`

      if (next !== last) {
        last = next
        element.style.left = `${left}px`
        element.style.top = `${top}px`
        element.style.visibility = hidden ? 'hidden' : 'visible'
        // The zoom stands aside while the toolbar has its row.
        dockNode?.toggleAttribute('data-docked', Boolean(docked) && !hidden)
      }
    }

    follow()
    return () => {
      cancelAnimationFrame(frame)
      dockNode?.removeAttribute('data-docked')
    }
  })

}

type Open = 'font' | 'colour' | null

/**
 * Everything for the selected mark or word right beside it, like any design
 * app (1 Dec): edit a word, its font and colour, then Remove, Duplicate, Flip,
 * Bring forward, Send backward and Lock. Sits above the mark, or below it
 * when the mark is near the top of the panel; hidden while it is dragged.
 * A locked item keeps only Unlock, so it is never stuck.
 */
export function SelectionToolbar({
  layer,
  canvasWidth,
  canvasHeight,
  onEditText,
}: {
  layer: PlaceableLayer
  canvasWidth: number
  canvasHeight: number
  /** Opens the word for typing on the cloth. */
  onEditText: () => void
}) {
  const removeLayer = useEditorStore((state) => state.removeLayer)
  const duplicateLayer = useEditorStore((state) => state.duplicateLayer)
  const moveLayer = useEditorStore((state) => state.moveLayer)
  const updateLayer = useEditorStore((state) => state.updateLayer)
  const setTextFace = useEditorStore((state) => state.setTextFace)
  const garmentId = useEditorStore((state) => state.garmentId)
  const dragging = useEditorStore((state) => state.activeLayerEdit !== null)
  const [open, setOpen] = useState<Open>(null)
  const fontButton = useRef<HTMLButtonElement | null>(null)
  const colourButton = useRef<HTMLButtonElement | null>(null)
  const fontId = useId()
  const colourId = useId()

  const anchor = useRef<HTMLDivElement | null>(null)
  const bar = useRef<HTMLDivElement | null>(null)

  // A different selection starts with its menus shut.
  useEffect(() => {
    setOpen(null)
  }, [layer.id])

  useFollowAnchor({ anchor, bar })

  if (dragging) {
    return null
  }

  const locked = layer.kind !== 'pattern' && layer.locked === true
  const frame = canvasLayerFrame({ layer, width: canvasWidth, height: canvasHeight })
  const top = (frame.y - frame.height / 2 - frame.rotateGap) / canvasHeight
  const below = top < 0.14
  const left = Math.min(1, Math.max(0, frame.x / canvasWidth))
  const bottom = (frame.y + frame.height / 2) / canvasHeight
  const spanTop = Math.min(1, Math.max(0, (frame.y - frame.height / 2) / canvasHeight))
  const spanBottom = Math.min(1, Math.max(spanTop, bottom))
  // Clear of the rotate handle's whole touch target on its stalk (screen px), above the box or below it near the top.
  const handleReach = FRAME_STALK_PX + FRAME_TARGET_PX / 2
  // Below, clear of the corner and side handles' targets too, whichever way the toolbar falls.
  const reachBelow = below || rotateHandleBelow({ layer }) ? handleReach : FRAME_TARGET_PX / 2
  const name = layerVoice({ layer })
  const colour = selectionColour({ layer, garmentId })

  function close({ refocus }: { refocus: boolean }) {
    const button = open === 'font' ? fontButton.current : colourButton.current
    setOpen(null)

    if (refocus) {
      button?.focus()
    }
  }

  function toggleLock() {
    if (layer.kind === 'pattern') {
      return
    }

    updateLayer({ layerId: layer.id, patch: { locked: !locked } })
    announce({ message: locked ? `${name} unlocked.` : `${name} locked. It stays put until unlocked.` })
  }

  const lockButton =
    layer.kind === 'pattern' ? null : (
      <button
        type="button"
        aria-label={locked ? `Unlock ${name}` : `Lock ${name}`}
        aria-pressed={locked}
        data-tip={locked ? 'Unlock' : 'Lock'}
        data-shortcut={STUDIO_SHORTCUT.lock}
        className={cn(BUTTON, { 'text-flv-accent': locked })}
        onClick={toggleLock}
      >
        <Lock aria-hidden className="size-4" />
      </button>
    )

  return (
    <>
      {/* The mark, top to bottom: the toolbar goes above it, or under it near the panel's top. */}
      <div
        ref={anchor}
        aria-hidden
        data-below={below}
        className="pointer-events-none absolute w-0"
        style={{
          left: `${left * 100}%`,
          top: `calc(${spanTop * 100}% - ${handleReach}px)`,
          height: `calc(${(spanBottom - spanTop) * 100}% + ${handleReach + reachBelow}px)`,
        }}
      />
      {createPortal(
    <div
      ref={bar}
      role="toolbar"
      aria-label={`${name} actions`}
      // One row at 392 px: no gaps, and the font as Aa in its own face. A narrower phone wraps.
      // `w-max`: its width is its own, not what is left right of where it is placed, so it
      // doesn't wrap once moved there (the Flat view's wider gutters, 21 Dec).
      className="pointer-events-auto fixed z-[140] flex w-max max-w-[calc(100vw-1rem)] items-center gap-0.5 rounded-full border border-flv-line bg-white/95 p-0.5 shadow-md backdrop-blur max-sm:flex-wrap max-sm:justify-center max-sm:gap-0 max-sm:rounded-3xl"
      style={{ left: -9999, top: -9999, visibility: 'hidden' }}
      // A press here is for the toolbar, not a stroke on the panel below.
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {locked ? (
        lockButton
      ) : (
        <>
          {layer.kind === 'text' ? (
            <>
              <button
                type="button"
                aria-label={`Edit the words of ${name}`}
                data-tip="Edit text"
                className={BUTTON}
                onClick={onEditText}
              >
                <PencilLine aria-hidden className="size-4" />
              </button>
              <button
                ref={fontButton}
                type="button"
                aria-label={`Font of ${name}: ${TEXT_FACE_CATALOGUE[layer.face].label}`}
                aria-expanded={open === 'font'}
                aria-controls={open === 'font' ? fontId : undefined}
                data-tip="Font"
                className={cn(BUTTON, 'sm:w-auto sm:gap-0.5 sm:px-2.5')}
                onClick={() => setOpen(open === 'font' ? null : 'font')}
              >
                <span
                  aria-hidden
                  className="max-w-20 truncate text-sm"
                  style={{
                    fontFamily: `"${TEXT_FACE_CATALOGUE[layer.face].family}", ${TEXT_FACE_CATALOGUE[layer.face].fallback}`,
                    fontWeight: TEXT_FACE_CATALOGUE[layer.face].weight,
                  }}
                >
                  <span className="sm:hidden">Aa</span>
                  <span className="max-sm:hidden">{TEXT_FACE_CATALOGUE[layer.face].label}</span>
                </span>
                <ChevronDown aria-hidden className="size-3.5 text-flv-muted max-sm:hidden" />
              </button>
            </>
          ) : null}
          {colour ? (
            <button
              ref={colourButton}
              type="button"
              aria-label={`Colour of ${name}`}
              aria-expanded={open === 'colour'}
              aria-controls={open === 'colour' ? colourId : undefined}
              data-tip="Colour"
              className={BUTTON}
              onClick={() => setOpen(open === 'colour' ? null : 'colour')}
            >
              <span aria-hidden className="size-5 rounded-full border border-black/15" style={{ backgroundColor: colour }} />
            </button>
          ) : null}
          {layer.kind === 'text' || colour ? (
            <span className="contents max-sm:hidden">
              <Divider />
            </span>
          ) : null}
          <button
            type="button"
            aria-label={`Remove ${name}`}
            data-tip="Remove"
            data-shortcut={STUDIO_SHORTCUT.remove}
            className={BUTTON}
            onClick={() => {
              removeLayer({ layerId: layer.id })
              announce({ message: `${name} removed. Undo brings it back.` })
            }}
          >
            <Trash2 aria-hidden className="size-4" />
          </button>
          {layer.kind === 'pattern' ? null : (
            <button
              type="button"
              aria-label={`Duplicate ${name}`}
              data-tip="Duplicate"
              data-shortcut={STUDIO_SHORTCUT.duplicate}
              className={BUTTON}
              onClick={() => {
                duplicateLayer({ layerId: layer.id })
              }}
            >
              <Copy aria-hidden className="size-4" />
            </button>
          )}
          {/* Turn it over where it is, as on the 3D garment's bar. */}
          {layer.kind === 'pattern'
            ? null
            : FLIPS.map(({ key, way, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  aria-label={`Flip ${name} ${way}ly`}
                  aria-pressed={layer[key] === true}
                  data-tip={`Flip ${way}`}
                  className={cn(BUTTON, { 'bg-flv-soft text-flv-accent': layer[key] === true })}
                  onClick={() => {
                    updateLayer({ layerId: layer.id, patch: { [key]: !layer[key] } })
                    announce({ message: `${name} flipped ${way}ly.` })
                  }}
                >
                  <Icon aria-hidden className="size-4" />
                </button>
              ))}
          <button
            type="button"
            aria-label={`Bring ${name} forward`}
            data-tip="Bring forward"
            data-shortcut={STUDIO_SHORTCUT.forward}
            className={BUTTON}
            onClick={() => {
              moveLayer({ layerId: layer.id, direction: 'up' })
            }}
          >
            <BringToFront aria-hidden className="size-4" />
          </button>
          {/* Behind another mark too, without hunting for the Layers panel (tester, 22 Nov). */}
          <button
            type="button"
            aria-label={`Send ${name} backward`}
            data-tip="Send backward"
            data-shortcut={STUDIO_SHORTCUT.backward}
            className={BUTTON}
            onClick={() => {
              moveLayer({ layerId: layer.id, direction: 'down' })
            }}
          >
            <SendToBack aria-hidden className="size-4" />
          </button>
          {lockButton}
        </>
      )}
      {open === 'font' && layer.kind === 'text' && fontButton.current ? (
        <ToolbarPopover anchor={fontButton.current} label={`Font of ${name}`} above={!below} onClose={close}>
          <div id={fontId} className="grid w-56 grid-cols-2 gap-1.5">
            {TEXT_FACES.map((face: TextFace) => {
              const info = TEXT_FACE_CATALOGUE[face]
              const current = layer.face === face

              return (
                <button
                  key={face}
                  type="button"
                  aria-pressed={current}
                  onClick={() => {
                    updateLayer({ layerId: layer.id, patch: { face } })
                    // The next word starts in the same face.
                    setTextFace({ textFace: face })
                  }}
                  style={{ fontFamily: `"${info.family}", ${info.fallback}`, fontWeight: info.weight }}
                  className={cn('min-h-11 rounded-lg border px-2 text-base', {
                    'border-flv-accent text-flv-accent': current,
                    'border-flv-line text-flv-ink hover:border-flv-ink': !current,
                  })}
                >
                  {info.label}
                </button>
              )
            })}
          </div>
        </ToolbarPopover>
      ) : null}
      {open === 'colour' && colour && colourButton.current ? (
        <ToolbarPopover anchor={colourButton.current} label={`Colour of ${name}`} above={!below} onClose={close}>
          <div id={colourId} className="flex w-64 flex-col gap-3">
            <ColourChoice
              label={`${layer.kind === 'text' ? 'Word' : 'Item'} colour`}
              value={colour}
              onChange={({ color }) => updateLayer({ layerId: layer.id, patch: { color } })}
            />
          </div>
        </ToolbarPopover>
      ) : null}
    </div>,
        document.body,
      )}
    </>
  )
}
