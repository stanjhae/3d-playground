import { AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, Copy, Group, Lock, Trash2, Ungroup, X } from 'lucide-react'

import { isLockedLayer } from '../../lib/design-document'
import { useEditorStore } from '../../lib/editor-store'
import type { PlaceableLayer } from '../../lib/layer-hit'
import { INK_COLORS } from '../../lib/paint-colors'
import { announce } from '../../lib/studio-announcer'
import { chromeKickerClass, railFrameClass } from '../../lib/studio-chrome'
import { STUDIO_SHORTCUT } from '../../lib/studio-keys'
import { Swatch } from '../ui/Swatch'
import { ALIGN_ACTIONS, arrangeSelection } from './MultiSelectionToolbar'
import { ProColour } from './ProColour'
import { groupActionFor, runGroupToggle } from './studio-actions'
import { selectionColour } from './SelectionToolbar'

/** The panel's height over its width, from its canvas on screen (6:7 when it isn't drawn). */
export function panelAspectOf({ panel }: { panel: string }) {
  const canvas = document.querySelector<HTMLCanvasElement>(`[data-panel-frame="${panel}"] canvas`)
  return canvas && canvas.width > 0 ? canvas.height / canvas.width : 7 / 6
}

const ACTION =
  'flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-flv-line font-body text-xs text-flv-ink transition-colors hover:border-flv-ink disabled:opacity-40'

/**
 * The inspector while several items are picked together (1 Dec): how many,
 * align and space them, one colour for all, and Duplicate, Remove, Lock or
 * Deselect. The same as the toolbar beside them, for anyone working from
 * the side panel or the keyboard.
 */
export function MultiInspector({ layers }: { layers: readonly PlaceableLayer[] }) {
  const garmentId = useEditorStore((state) => state.garmentId)
  const store = useEditorStore.getState
  const ids = layers.map((layer) => layer.id)
  const grouping = groupActionFor({ layerIds: ids })
  const count = `${layers.length} items`
  const aspect = panelAspectOf({ panel: layers[0]?.panel ?? 'front' })
  const colours = layers.map((layer) => selectionColour({ layer, garmentId }))
  const colour = colours.every((value) => value !== null) ? (colours.at(-1) ?? null) : null
  const locked = layers.every((layer) => isLockedLayer({ layer }))

  return (
    <aside className={railFrameClass()} aria-label="Selected items">
      <p className={chromeKickerClass()}>Selected items</p>
      <p className="font-body text-sm text-flv-ink">
        {count} selected. <span className="text-flv-muted">Shift-click one to add it or take it out.</span>
      </p>

      <div className="flex flex-col gap-1.5">
        <span className="font-body text-xs font-medium text-flv-ink">Align</span>
        <div role="group" aria-label="Align" className="grid grid-cols-6 gap-1.5">
          {ALIGN_ACTIONS.map((action) => (
            <button
              key={action.edge}
              type="button"
              aria-label={action.label}
              data-tip={action.label}
              className={ACTION}
              onClick={() => arrangeSelection({ layers, aspect, how: action.edge })}
            >
              <action.icon aria-hidden className="size-4" />
            </button>
          ))}
        </div>
        <div role="group" aria-label="Space evenly" className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            aria-label="Space evenly across"
            data-tip={layers.length < 3 ? 'Needs three or more' : 'Space evenly across'}
            disabled={layers.length < 3}
            className={ACTION}
            onClick={() => arrangeSelection({ layers, aspect, how: 'across' })}
          >
            <AlignHorizontalDistributeCenter aria-hidden className="size-4" />
            Across
          </button>
          <button
            type="button"
            aria-label="Space evenly up"
            data-tip={layers.length < 3 ? 'Needs three or more' : 'Space evenly up'}
            disabled={layers.length < 3}
            className={ACTION}
            onClick={() => arrangeSelection({ layers, aspect, how: 'up' })}
          >
            <AlignVerticalDistributeCenter aria-hidden className="size-4" />
            Up
          </button>
        </div>
      </div>

      {colour ? (
        <div className="flex flex-col gap-2 border-t border-flv-line pt-3">
          <span className="font-body text-xs font-medium text-flv-ink">Colour of all</span>
          <div className="flex flex-wrap gap-2">
            {INK_COLORS.map((ink) => (
              <Swatch
                key={ink.id}
                name={ink.name}
                color={ink.value}
                selected={colours.every((value) => value?.toLowerCase() === ink.value.toLowerCase())}
                onClick={() => store().updateLayers({ layerIds: ids, patch: { color: ink.value } })}
              />
            ))}
          </div>
          <ProColour label="Colour of all" value={colour} onChange={({ color }) => store().updateLayers({ layerIds: ids, patch: { color } })} />
        </div>
      ) : null}

      <div role="toolbar" aria-label={`Actions for ${count}`} className="grid grid-cols-5 gap-1.5 border-t border-flv-line pt-3">
        {grouping ? (
          <button
            type="button"
            aria-label={`${grouping === 'group' ? 'Group' : 'Ungroup'} ${count}`}
            data-tip={grouping === 'group' ? 'Group: move them together' : 'Ungroup'}
            data-shortcut={grouping === 'group' ? STUDIO_SHORTCUT.group : STUDIO_SHORTCUT.ungroup}
            className={ACTION}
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
          className={ACTION}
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
          className={ACTION}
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
          className={ACTION}
          onClick={() => {
            store().updateLayers({ layerIds: ids, patch: { locked: !locked } })
            announce({ message: locked ? `${count} unlocked.` : `${count} locked.` })
          }}
        >
          <Lock aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Deselect"
          data-tip="Deselect"
          data-shortcut="Esc"
          className={ACTION}
          onClick={() => store().selectLayer({ selectedLayerId: null })}
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
    </aside>
  )
}
