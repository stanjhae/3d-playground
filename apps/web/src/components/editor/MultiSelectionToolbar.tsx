import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ChevronDown,
  Copy,
  Group,
  Ungroup,
  Lock,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { isLockedLayer } from '../../lib/design-document'
import { useEditorStore } from '../../lib/editor-store'
import type { PlaceableLayer } from '../../lib/layer-hit'
import { type AlignEdge, alignMoves, distributeMoves, unionBounds } from '../../lib/multi-select'
import { INK_COLORS } from '../../lib/paint-colors'
import { announce } from '../../lib/studio-announcer'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { Swatch } from '../ui/Swatch'
import { ProColour } from './ProColour'
import { groupActionFor, runGroupToggle } from './studio-actions'
import { BUTTON, Divider, ToolbarPopover, selectionColour, useFollowAnchor } from './SelectionToolbar'

export const ALIGN_ACTIONS: readonly { edge: AlignEdge; label: string; icon: LucideIcon }[] = [
  { edge: 'left', label: 'Align left edges', icon: AlignStartVertical },
  { edge: 'centre', label: 'Align centres', icon: AlignCenterVertical },
  { edge: 'right', label: 'Align right edges', icon: AlignEndVertical },
  { edge: 'top', label: 'Align top edges', icon: AlignStartHorizontal },
  { edge: 'middle', label: 'Align middles', icon: AlignCenterHorizontal },
  { edge: 'bottom', label: 'Align bottom edges', icon: AlignEndHorizontal },
]

/** Lines up several items, or spaces them evenly, as one undo step. */
export function arrangeSelection({
  layers,
  aspect,
  how,
}: {
  layers: readonly PlaceableLayer[]
  aspect: number
  how: AlignEdge | 'across' | 'up'
}) {
  const movable = layers.filter((layer) => !isLockedLayer({ layer }))
  const moves =
    how === 'across' || how === 'up'
      ? distributeMoves({ layers: movable, axis: how, aspect })
      : alignMoves({ layers: movable, edge: how, aspect })
  useEditorStore.getState().placeLayers({ moves })
  announce({ message: moves.length ? `${movable.length} items ${how === 'across' || how === 'up' ? 'spaced evenly' : 'aligned'}.` : 'Already lined up.' })
}

/**
 * The toolbar for several items picked together (1 Dec): how many, Align
 * and space them, one colour for all, then Duplicate, Remove and Lock.
 * Floats above the box round them, like the one for a single item.
 */
export function MultiSelectionToolbar({
  layers,
  canvasWidth,
  canvasHeight,
}: {
  layers: readonly PlaceableLayer[]
  canvasWidth: number
  canvasHeight: number
}) {
  const garmentId = useEditorStore((state) => state.garmentId)
  const [open, setOpen] = useState<'align' | 'colour' | null>(null)
  const alignButton = useRef<HTMLButtonElement | null>(null)
  const colourButton = useRef<HTMLButtonElement | null>(null)
  const anchor = useRef<HTMLDivElement | null>(null)
  const bar = useRef<HTMLDivElement | null>(null)
  useFollowAnchor({ anchor, bar })

  const aspect = canvasHeight / canvasWidth
  const all = unionBounds({ layers, aspect })

  if (!all) {
    return null
  }

  const ids = layers.map((layer) => layer.id)
  const grouping = groupActionFor({ layerIds: ids })
  const count = `${layers.length} items`
  const below = all.top > 0.86
  const left = Math.min(1, Math.max(0, (all.left + all.right) / 2))
  // Panel space runs bottom-up; the anchor runs top-down, over the whole box.
  const spanTop = Math.min(1, Math.max(0, 1 - all.top))
  const spanBottom = Math.min(1, Math.max(spanTop, 1 - all.bottom))
  // One colour for all only when every one of them takes a colour.
  const colours = layers.map((layer) => selectionColour({ layer, garmentId }))
  const colour = colours.every((value) => value !== null) ? (colours.at(-1) ?? null) : null
  const locked = layers.every((layer) => isLockedLayer({ layer }))
  const store = useEditorStore.getState

  function close({ refocus }: { refocus: boolean }) {
    const button = open === 'align' ? alignButton.current : colourButton.current
    setOpen(null)

    if (refocus) {
      button?.focus()
    }
  }

  return (
    <>
      <div
        ref={anchor}
        aria-hidden
        data-below={below}
        className="pointer-events-none absolute w-0"
        style={{ left: `${left * 100}%`, top: `${spanTop * 100}%`, height: `${(spanBottom - spanTop) * 100}%` }}
      />
      {createPortal(
        <div
          ref={bar}
          role="toolbar"
          aria-label={`${count} actions`}
          className="pointer-events-auto fixed z-[140] flex items-center gap-0.5 rounded-full border border-flv-line bg-white/95 p-0.5 shadow-md backdrop-blur"
          style={{ left: -9999, top: -9999, visibility: 'hidden' }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span className="px-2.5 font-body text-xs font-medium text-flv-ink">{count}</span>
          <Divider />
          <button
            ref={alignButton}
            type="button"
            aria-label={`Align ${count}`}
            aria-expanded={open === 'align'}
            data-tip="Align and space"
            className={cn(BUTTON, 'w-auto gap-0.5 px-2')}
            onClick={() => setOpen(open === 'align' ? null : 'align')}
          >
            <AlignCenterVertical aria-hidden className="size-4" />
            <ChevronDown aria-hidden className="size-3.5 text-flv-muted" />
          </button>
          {colour ? (
            <button
              ref={colourButton}
              type="button"
              aria-label={`Colour of ${count}`}
              aria-expanded={open === 'colour'}
              data-tip="Colour"
              className={BUTTON}
              onClick={() => setOpen(open === 'colour' ? null : 'colour')}
            >
              <span aria-hidden className="size-5 rounded-full border border-black/15" style={{ backgroundColor: colour }} />
            </button>
          ) : null}
          <Divider />
          {grouping ? (
            <button
              type="button"
              aria-label={`${grouping === 'group' ? 'Group' : 'Ungroup'} ${count}`}
              data-tip={grouping === 'group' ? 'Group: move them together' : 'Ungroup'}
              data-shortcut={grouping === 'group' ? STUDIO_SHORTCUT.group : STUDIO_SHORTCUT.ungroup}
              className={BUTTON}
              onClick={() => runGroupToggle({ layerIds: ids })}
            >
              {grouping === 'group' ? <Group aria-hidden className="size-4" /> : <Ungroup aria-hidden className="size-4" />}
            </button>
          ) : null}
          <button
            type="button"
            aria-label={`Duplicate ${count}`}
            data-tip="Duplicate"
            data-shortcut={STUDIO_SHORTCUT.duplicate}
            className={BUTTON}
            onClick={() => {
              store().duplicateLayers({ layerIds: ids })
              announce({ message: `${count} duplicated.` })
            }}
          >
            <Copy aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label={`Remove ${count}`}
            data-tip="Remove"
            data-shortcut={STUDIO_SHORTCUT.remove}
            className={BUTTON}
            onClick={() => {
              store().removeLayers({ layerIds: ids })
              announce({ message: `${count} removed. Undo brings them back.` })
            }}
          >
            <Trash2 aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label={locked ? `Unlock ${count}` : `Lock ${count}`}
            aria-pressed={locked}
            data-tip={locked ? 'Unlock' : 'Lock'}
            data-shortcut={STUDIO_SHORTCUT.lock}
            className={cn(BUTTON, { 'text-flv-accent': locked })}
            onClick={() => {
              store().updateLayers({ layerIds: ids, patch: { locked: !locked } })
              announce({ message: locked ? `${count} unlocked.` : `${count} locked.` })
            }}
          >
            <Lock aria-hidden className="size-4" />
          </button>
          {open === 'align' && alignButton.current ? (
            <ToolbarPopover anchor={alignButton.current} label={`Align ${count}`} above={!below} onClose={close}>
              <div className="flex w-60 flex-col gap-2">
                <div role="group" aria-label="Align" className="grid grid-cols-6 gap-1">
                  {ALIGN_ACTIONS.map((action) => (
                    <button
                      key={action.edge}
                      type="button"
                      aria-label={action.label}
                      data-tip={action.label}
                      className="flex size-9 items-center justify-center rounded-lg border border-flv-line text-flv-ink hover:border-flv-ink"
                      onClick={() => arrangeSelection({ layers, aspect, how: action.edge })}
                    >
                      <action.icon aria-hidden className="size-4" />
                    </button>
                  ))}
                </div>
                <p className="font-body text-[11px] text-flv-muted">Space evenly</p>
                <div role="group" aria-label="Space evenly" className="grid grid-cols-2 gap-1">
                  {(
                    [
                      ['across', 'Across', AlignHorizontalDistributeCenter],
                      ['up', 'Up', AlignVerticalDistributeCenter],
                    ] as const
                  ).map(([how, label, Icon]) => (
                    <button
                      key={how}
                      type="button"
                      aria-label={`Space evenly ${label.toLowerCase()}`}
                      disabled={layers.length < 3}
                      data-tip={layers.length < 3 ? 'Needs three or more' : `Space evenly ${label.toLowerCase()}`}
                      className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-flv-line px-2 font-body text-xs text-flv-ink hover:border-flv-ink disabled:opacity-40"
                      onClick={() => arrangeSelection({ layers, aspect, how })}
                    >
                      <Icon aria-hidden className="size-4" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </ToolbarPopover>
          ) : null}
          {open === 'colour' && colour && colourButton.current ? (
            <ToolbarPopover anchor={colourButton.current} label={`Colour of ${count}`} above={!below} onClose={close}>
              <div className="flex w-64 flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {INK_COLORS.map((ink) => (
                    <Swatch
                      key={ink.id}
                      name={ink.name}
                      color={ink.value}
                      selected={colours.every((value) => value?.toLowerCase() === ink.value.toLowerCase())}
                      className="size-9"
                      onClick={() => store().updateLayers({ layerIds: ids, patch: { color: ink.value } })}
                    />
                  ))}
                </div>
                <ProColour
                  label="Colour of all"
                  value={colour}
                  onChange={({ color }) => store().updateLayers({ layerIds: ids, patch: { color } })}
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
