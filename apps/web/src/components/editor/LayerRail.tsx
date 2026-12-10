import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  GripVertical,
  Group,
  Lock,
  LockOpen,
  Pencil,
  Trash2,
} from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useCallback, useId, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { isLockableLayer, isLockedLayer } from '../../lib/design-document'
import { layerNameMessage } from '../../lib/glyph-coverage'
import { garmentPanels } from '../../lib/garments'
import { layerPlacement, useEditorStore, useSelectionIds } from '../../lib/editor-store'
import { FLV_COPY } from '../../lib/flv-copy'
import { HOUSE_COPY } from '../../lib/house-copy'
import {
  focusAfterDelete,
  hiddenLayerIds,
  hideOthersIds,
  LAYER_NAME_MAX,
  LOCKED_REASON,
  layerDeletedMessage,
  layerEdgeMessage,
  layerLockMessage,
  type LayerMove,
  layerListGroups,
  layerMovedMessage,
  layerRenamedMessage,
  layersVisibilityMessage,
  layerVisibilityMessage,
  renamedLayer,
  visibilityToggleLabel,
} from '../../lib/layer-list'
import { announce } from '../../lib/studio-announcer'
import { chromeKickerClass, chromeMutedClass, chromeTextClass, railFrameClass } from '../../lib/studio-chrome'
import { IS_APPLE_KEYBOARD } from '../../lib/studio-keys'
import { StarterPicker } from './StarterPicker'
import { hasTrims } from '../../lib/trims/garment-trims'
import { TrimLayers } from '../trims/TrimLayers'
import { LayerRowMenu } from './LayerRowMenu'

const MOD = IS_APPLE_KEYBOARD ? '⌘' : 'Ctrl+'

const actionClass = cn(
  'min-h-11 text-flv-muted hover:text-flv-accent aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:hover:text-flv-muted',
  chromeTextClass(),
)

/**
 * The eye, the lock and More: small icon buttons at the row's end, always
 * shown so a row's state reads at a glance. They grow to a full touch
 * target on a coarse pointer.
 */
const iconClass =
  'grid size-8 shrink-0 place-items-center rounded-sm text-flv-muted hover:bg-flv-paper hover:text-flv-accent aria-pressed:text-flv-accent aria-expanded:bg-flv-paper aria-expanded:text-flv-accent pointer-coarse:size-11'

/**
 * The Layers panel on the Design step: every item on the cloth, by panel,
 * top first. Each row shows and hides (locked or not), locks, reorders,
 * renames in place, duplicates and deletes; "Hide others" and "Unhide all"
 * work on the whole list in one undo step.
 */
export function LayerRail({ starters = true }: { starters?: boolean } = {}) {
  const layers = useEditorStore((state) => state.document.layers)
  const trimmed = useEditorStore((state) => !state.document.pattern && hasTrims(state.document.trims))
  const garmentId = useEditorStore((state) => state.garmentId)
  const selectedLayerId = useEditorStore((state) => state.selectedLayerId)
  // Several picked together are all marked; Shift- or ⌘-click adds one (multi-select).
  const selection = useSelectionIds()
  const selectLayer = useEditorStore((state) => state.selectLayer)
  const updateLayer = useEditorStore((state) => state.updateLayer)
  const setLayersVisible = useEditorStore((state) => state.setLayersVisible)
  const removeLayer = useEditorStore((state) => state.removeLayer)
  const duplicateLayer = useEditorStore((state) => state.duplicateLayer)
  const moveLayer = useEditorStore((state) => state.moveLayer)
  const moveLayerTo = useEditorStore((state) => state.moveLayerTo)
  /** A row being dragged by its grip, and the row it would land on. */
  const [drag, setDrag] = useState<{ layerId: string; panel: string | null; overId: string | null } | null>(null)
  /** The row being renamed in place, and what has been typed. */
  const [renaming, setRenaming] = useState<{ layerId: string; draft: string } | null>(null)
  const renameDone = useRef(false)
  /** Why the last name typed was not kept (emoji), shown under its row. */
  const [renameError, setRenameError] = useState<{ layerId: string; message: string } | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  /** The row whose More menu is open, and its button. */
  const [menu, setMenu] = useState<{ layerId: string; anchor: HTMLElement } | null>(null)
  const menuAnchor = useRef<HTMLElement | null>(null)
  menuAnchor.current = menu?.anchor ?? null
  const closeMenu = useCallback(({ refocus }: { refocus: boolean }) => {
    if (refocus) {
      menuAnchor.current?.focus()
    }

    setMenu(null)
  }, [])
  const headingId = useId()
  const panels = garmentPanels({ garmentId })
  const groups = layerListGroups({ layers, panels, placement: layerPlacement })
  const orderedIds = groups.flatMap((group) => group.rows.map((row) => row.layer.id))

  /** Focus a control in a row after React has re-rendered the list. */
  function focusRow({ layerId, control }: { layerId: string | null; control: string }) {
    requestAnimationFrame(() => {
      const list = listRef.current

      if (!list) {
        return
      }

      const row = layerId ? list.querySelector<HTMLElement>(`[data-layer-row="${CSS.escape(layerId)}"]`) : null
      const target =
        row?.querySelector<HTMLElement>(`[data-layer-control="${control}"]`) ??
        row?.querySelector<HTMLElement>('[data-layer-control="select"]') ??
        list.querySelector<HTMLElement>('[data-layer-control="select"]')
      target?.focus()
    })
  }

  /** The row under the pointer, if it is in the same panel as the dragged one. */
  function rowUnder({ event }: { event: ReactPointerEvent }) {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-layer-row]')
    return row && row.dataset.layerPanel === drag?.panel ? (row.dataset.layerRow ?? null) : null
  }

  function dropDrag() {
    if (!drag) {
      return
    }

    const { layerId, overId } = drag
    setDrag(null)
    const target = overId ? layerPlacement({ layerId: overId }) : null

    if (!overId || overId === layerId || !target) {
      return
    }

    moveLayerTo({ layerId, toIndex: target.index })
    const name = groups.flatMap((group) => group.rows).find((row) => row.layer.id === layerId)?.name ?? 'Item'
    const label = groups.find((group) => group.rows.some((row) => row.layer.id === layerId))?.label ?? ''
    announce({
      message: layerMovedMessage({ name, direction: 'drag', placement: layerPlacement({ layerId }), panelLabel: label }),
    })
  }

  function finishRename({ save, draft, keepOpen = false }: { save: boolean; draft: string; keepOpen?: boolean }) {
    // Enter or Esc ends it once; the blur as the field goes changes nothing.
    if (!renaming || renameDone.current) {
      return
    }

    const { layerId } = renaming
    // Names take no emoji, as words take none (tester pass 3). Enter keeps
    // the field open to fix it; leaving the field keeps the old name.
    const refused = save ? layerNameMessage({ name: draft }) : null
    setRenameError(refused ? { layerId, message: refused } : null)

    if (refused) {
      announce({ message: refused })

      if (keepOpen) {
        return
      }
    }

    renameDone.current = true
    const current = groups.flatMap((group) => group.rows).find((row) => row.layer.id === layerId)?.name ?? ''
    const name = save && !refused ? renamedLayer({ draft, current }) : null
    setRenaming(null)

    if (name) {
      updateLayer({ layerId, patch: { label: name } })
      announce({ message: layerRenamedMessage({ name }) })
    }

    focusRow({ layerId, control: 'select' })
  }

  const hidden = hiddenLayerIds({ groups })
  const others = selectedLayerId && orderedIds.includes(selectedLayerId) ? hideOthersIds({ groups, keepId: selectedLayerId }) : []

  return (
    <aside className={railFrameClass()} aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id={headingId} className={chromeKickerClass()}>
          {HOUSE_COPY.onTheCloth}
        </h2>
        {orderedIds.length > 0 ? (
          <span className="flex gap-3">
            <button
              type="button"
              aria-disabled={others.length > 0 ? undefined : true}
              data-tip={selectedLayerId ? 'Hide every other layer' : 'Pick a layer first'}
              onClick={() => {
                if (others.length === 0) {
                  return
                }

                setLayersVisible({ layerIds: others, visible: false })
                announce({ message: layersVisibilityMessage({ count: others.length, visible: false }) })
              }}
              className={actionClass}
            >
              Hide others
            </button>
            <button
              type="button"
              aria-disabled={hidden.length > 0 ? undefined : true}
              onClick={() => {
                if (hidden.length === 0) {
                  return
                }

                setLayersVisible({ layerIds: hidden, visible: true })
                announce({ message: layersVisibilityMessage({ count: hidden.length, visible: true }) })
              }}
              className={actionClass}
            >
              Unhide all
            </button>
          </span>
        ) : null}
      </div>
      {orderedIds.length === 0 && !trimmed ? (
        <>
          <p className={chromeMutedClass()}>Nothing here yet. What you add shows up here.</p>
          {/* A blank garment is hard to start: a few layouts to begin from (1 Dec). */}
          {/* Not twice: a guest's first run shows them at the top of the tools. */}
          {starters ? <StarterPicker /> : null}
        </>
      ) : null}
      <div ref={listRef} className="flex flex-col gap-3">
        {groups.map((group) => {
          const groupId = `${headingId}-${group.panel ?? 'other'}`

          return (
            <section key={group.panel ?? 'other'} aria-labelledby={groupId} className="flex flex-col gap-1">
              <h3 id={groupId} className={chromeMutedClass()}>
                {group.label}
                <span className="sr-only">, top layer first</span>
              </h3>
              <ul aria-labelledby={groupId} className="flex flex-col gap-2">
                {group.rows.map((row) => {
                  const { layer, name } = row
                  const selected = selection.includes(layer.id)
                  const grouped = (layer.kind === 'graphic' || layer.kind === 'text') && layer.group !== undefined
                  const canDuplicate = layer.kind === 'graphic' || layer.kind === 'text' || layer.kind === 'pattern'
                  const locked = isLockedLayer({ layer })
                  const lockable = isLockableLayer({ layer })
                  const movable = row.index !== null
                  const reasonId = `${headingId}-${layer.id}-locked`
                  const editing = renaming?.layerId === layer.id
                  const menuOpen = menu?.layerId === layer.id
                  const menuId = `${headingId}-${layer.id}-menu`
                  // Off while locked, with the reason beside them (W3).
                  const lockedProps = locked
                    ? { 'aria-disabled': true as const, 'aria-describedby': reasonId, title: LOCKED_REASON }
                    : {}

                  function move(direction: Exclude<LayerMove, 'drag'>) {
                    if (locked) {
                      return
                    }

                    const allowed = direction === 'up' || direction === 'front' ? row.canMoveUp : row.canMoveDown

                    if (!allowed) {
                      announce({ message: layerEdgeMessage({ name, direction }) })
                      return
                    }

                    moveLayer({ layerId: layer.id, direction })
                    announce({
                      message: layerMovedMessage({
                        name,
                        direction,
                        placement: layerPlacement({ layerId: layer.id }),
                        panelLabel: group.label,
                      }),
                    })
                    // The menu closes; focus goes back to the row's More button.
                    setMenu(null)
                    focusRow({ layerId: layer.id, control: 'more' })
                  }

                  function startRename() {
                    if (locked) {
                      return
                    }

                    renameDone.current = false
                    setRenameError(null)
                    setRenaming({ layerId: layer.id, draft: name })
                  }

                  return (
                    <li
                      key={layer.id}
                      data-layer-row={layer.id}
                      data-layer-panel={group.panel ?? undefined}
                      className={cn('flex flex-col border-t-2 border-l-2', {
                        'border-l-flv-accent bg-flv-paper/60': selected,
                        'border-l-transparent': !selected,
                        'border-t-flv-accent': drag !== null && drag.overId === layer.id && drag.layerId !== layer.id,
                        'border-t-transparent': !(drag !== null && drag.overId === layer.id && drag.layerId !== layer.id),
                        'opacity-50': drag?.layerId === layer.id,
                      })}
                    >
                      {/* One line: grip, name, then the eye, the lock and More (UX review, 26 Nov). */}
                      <div className="group/row flex min-w-0 items-center gap-0.5">
                        {movable && !locked ? (
                          // Pointer only: More's Move up / Move down and the ⌘[ ⌘] keys do the same from the keyboard.
                          <span
                            aria-hidden
                            data-layer-control="grip"
                            data-tip={`Drag to reorder ${name}`}
                            onPointerDown={(event) => {
                              event.preventDefault()
                              event.currentTarget.setPointerCapture(event.pointerId)
                              setDrag({ layerId: layer.id, panel: group.panel, overId: layer.id })
                            }}
                            onPointerMove={(event) => {
                              if (drag?.layerId === layer.id) {
                                const overId = rowUnder({ event })
                                if (overId !== drag.overId) {
                                  setDrag({ ...drag, overId })
                                }
                              }
                            }}
                            onPointerUp={dropDrag}
                            onPointerCancel={() => setDrag(null)}
                            className="grid min-h-8 w-4 shrink-0 cursor-grab touch-none place-items-center text-flv-muted opacity-60 group-hover/row:opacity-100 active:cursor-grabbing pointer-coarse:min-h-11 pointer-coarse:w-5"
                          >
                            <GripVertical className="size-3.5" />
                          </span>
                        ) : (
                          <span aria-hidden className="w-4 shrink-0 pointer-coarse:w-5" />
                        )}
                        {editing ? (
                          <input
                            // Focus goes straight to the name being edited.
                            autoFocus
                            aria-label={`New name for ${name}`}
                            aria-invalid={renameError?.layerId === layer.id ? true : undefined}
                            aria-describedby={renameError?.layerId === layer.id ? `${headingId}-${layer.id}-rename` : undefined}
                            value={renaming.draft}
                            maxLength={LAYER_NAME_MAX}
                            onChange={(event) => setRenaming({ layerId: layer.id, draft: event.target.value })}
                            onFocus={(event) => event.currentTarget.select()}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                finishRename({ save: true, draft: event.currentTarget.value, keepOpen: true })
                              } else if (event.key === 'Escape') {
                                // Esc here cancels the rename, not the selection.
                                event.preventDefault()
                                event.stopPropagation()
                                finishRename({ save: false, draft: event.currentTarget.value })
                              }
                            }}
                            onBlur={(event) => finishRename({ save: true, draft: event.currentTarget.value })}
                            className={cn('min-h-8 min-w-0 flex-1 border border-flv-accent bg-flv-paper px-2 pointer-coarse:min-h-11', chromeTextClass())}
                          />
                        ) : (
                          <button
                            type="button"
                            data-layer-control="select"
                            aria-current={selected ? 'true' : undefined}
                            data-tip={locked ? name : `${name}. Shift-click to add to the selection, double-click to rename`}
                            onClick={(event) => {
                              if (event.shiftKey || event.metaKey || event.ctrlKey) {
                                useEditorStore.getState().toggleInSelection({ layerId: layer.id })
                                return
                              }

                              selectLayer({ selectedLayerId: selected && selection.length === 1 ? null : layer.id })
                            }}
                            onDoubleClick={startRename}
                            className={cn('min-h-8 min-w-0 flex-1 truncate px-1 text-left pointer-coarse:min-h-11', chromeTextClass(), {
                              'text-flv-accent': selected,
                              'text-flv-ink hover:text-flv-accent': !selected,
                              'opacity-40': !layer.visible,
                            })}
                          >
                            {grouped ? (
                              <Group aria-hidden data-tip="In a group: picked and moved together" className="mr-1 inline size-3.5 align-[-2px] text-flv-muted" />
                            ) : null}
                            {name}
                            {grouped ? <span className="sr-only">, grouped</span> : null}
                            {layer.visible ? null : <span className="sr-only">, hidden</span>}
                            {locked ? <span className="sr-only">, locked</span> : null}
                          </button>
                        )}
                        <button
                          type="button"
                          data-layer-control="visibility"
                          aria-label={visibilityToggleLabel({ name, visible: layer.visible })}
                          title={visibilityToggleLabel({ name, visible: layer.visible })}
                          onClick={() => {
                            // Hiding is about the view, so it works while locked.
                            updateLayer({ layerId: layer.id, patch: { visible: !layer.visible } })
                            announce({ message: layerVisibilityMessage({ name, visible: !layer.visible }) })
                          }}
                          className={cn(iconClass, { 'text-flv-accent': !layer.visible })}
                        >
                          {layer.visible ? <Eye aria-hidden className="size-4" /> : <EyeOff aria-hidden className="size-4" />}
                        </button>
                        {lockable ? (
                          <button
                            type="button"
                            data-layer-control="lock"
                            aria-label={`Lock ${name}`}
                            aria-pressed={locked}
                            data-tip={locked ? `Unlock ${name}` : `Lock ${name}`}
                            onClick={() => {
                              updateLayer({ layerId: layer.id, patch: { locked: !locked } })
                              announce({ message: layerLockMessage({ name, locked: !locked }) })
                            }}
                            className={iconClass}
                          >
                            {locked ? <Lock aria-hidden className="size-4" /> : <LockOpen aria-hidden className="size-4" />}
                          </button>
                        ) : (
                          <span aria-hidden className="size-8 shrink-0 pointer-coarse:size-11" />
                        )}
                        <button
                          type="button"
                          data-layer-control="more"
                          aria-label={`More actions for ${name}`}
                          data-tip={`More actions for ${name}`}
                          aria-expanded={menuOpen}
                          aria-controls={menuOpen ? menuId : undefined}
                          onClick={(event) => {
                            const anchor = event.currentTarget
                            setMenu(menuOpen ? null : { layerId: layer.id, anchor })
                          }}
                          className={iconClass}
                        >
                          <Ellipsis aria-hidden className="size-4" />
                        </button>
                      </div>
                      {locked ? (
                        <span id={reasonId} className={cn('pb-1 pl-5 text-xs', chromeMutedClass())}>
                          Locked. {LOCKED_REASON}.
                        </span>
                      ) : null}
                      {renameError?.layerId === layer.id ? (
                        <span id={`${headingId}-${layer.id}-rename`} data-testid="rename-error" className={cn('pb-1 pl-5', chromeMutedClass())}>
                          {renameError.message}
                        </span>
                      ) : null}
                      {menuOpen && menu ? (
                        <LayerRowMenu
                          id={menuId}
                          label={`Actions for ${name}`}
                          anchor={menu.anchor}
                          onClose={closeMenu}
                          items={[
                            ...(movable
                              ? [
                                  {
                                    label: `Move ${name} up`,
                                    text: 'Move up',
                                    icon: ChevronUp,
                                    hint: `${MOD}]`,
                                    control: 'up',
                                    'aria-disabled': row.canMoveUp && !locked ? undefined : (true as const),
                                    'aria-describedby': locked ? reasonId : undefined,
                                    onSelect: () => move('up'),
                                  },
                                  {
                                    label: `Move ${name} down`,
                                    text: 'Move down',
                                    icon: ChevronDown,
                                    hint: `${MOD}[`,
                                    control: 'down',
                                    'aria-disabled': row.canMoveDown && !locked ? undefined : (true as const),
                                    'aria-describedby': locked ? reasonId : undefined,
                                    onSelect: () => move('down'),
                                  },
                                  {
                                    label: `Move ${name} to the front`,
                                    text: 'Bring to front',
                                    icon: ArrowUpToLine,
                                    hint: `⇧${MOD}]`,
                                    'aria-disabled': row.canMoveUp && !locked ? undefined : (true as const),
                                    'aria-describedby': locked ? reasonId : undefined,
                                    onSelect: () => move('front'),
                                  },
                                  {
                                    label: `Move ${name} to the back`,
                                    text: 'Send to back',
                                    icon: ArrowDownToLine,
                                    hint: `⇧${MOD}[`,
                                    'aria-disabled': row.canMoveDown && !locked ? undefined : (true as const),
                                    'aria-describedby': locked ? reasonId : undefined,
                                    onSelect: () => move('back'),
                                  },
                                ]
                              : []),
                            {
                              label: `${FLV_COPY.layerRename} ${name}`,
                              text: FLV_COPY.layerRename,
                              icon: Pencil,
                              control: 'rename',
                              ...lockedProps,
                              onSelect: () => {
                                setMenu(null)
                                startRename()
                              },
                            },
                            ...(canDuplicate
                              ? [
                                  {
                                    label: `${FLV_COPY.layerDuplicate} ${name}`,
                                    text: FLV_COPY.layerDuplicate,
                                    icon: Copy,
                                    hint: `${MOD}D`,
                                    onSelect: () => {
                                      closeMenu({ refocus: true })
                                      duplicateLayer({ layerId: layer.id })
                                    },
                                  },
                                ]
                              : []),
                            {
                              label: `${FLV_COPY.layerDelete} ${name}`,
                              text: FLV_COPY.layerDelete,
                              icon: Trash2,
                              hint: '⌫',
                              danger: true,
                              ...lockedProps,
                              onSelect: () => {
                                const next = focusAfterDelete({ orderedIds, deletedId: layer.id })
                                setMenu(null)
                                removeLayer({ layerId: layer.id })
                                announce({ message: layerDeletedMessage({ name }) })
                                focusRow({ layerId: next, control: 'select' })
                              },
                            },
                          ]}
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
        <TrimLayers headingId={headingId} />
      </div>
    </aside>
  )
}
