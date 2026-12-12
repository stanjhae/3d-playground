import type { ReactNode } from 'react'
import { ArrowLeftRight, Copy, Group, Lock, LockOpen, Trash2, Ungroup, X } from 'lucide-react'

import { cn } from '../../lib/cn'
import { type DesignLayer, isLockedLayer } from '../../lib/design-document'
import { useEditorStore, useSelectionIds } from '../../lib/editor-store'
import { HOUSE_COPY } from '../../lib/house-copy'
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
export function SelectionActions({ className }: { className?: string }) {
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
      {/* The other side in one press: the back of a front print, the other sleeve. */}
      <button
        type="button"
        disabled={!layer || fill}
        aria-label={HOUSE_COPY.copyOpposite}
        data-tip={tip(HOUSE_COPY.copyOpposite)}
        className={actionClass()}
        onClick={() => {
          if (layer && !fill) {
            store().copyLayerToOpposite({ layerId: layer.id })
          }
        }}
      >
        <ArrowLeftRight aria-hidden className="size-4" />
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
