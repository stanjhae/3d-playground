import { groupMemberIds, hasCopiedLayer, layerPlacement, selectionIds, useEditorStore } from '../../lib/editor-store'
import { groupAction, shiftMoves } from '../../lib/multi-select'
import type { PlaceableLayer } from '../../lib/layer-hit'
import { showsDesignRails } from '../../lib/create-steps'
import { garmentPanels } from '../../lib/garments'
import { layerVoice } from '../../lib/layer-hit'
import { isLockableLayer, isLockedLayer } from '../../lib/design-document'
import {
  layerEdgeMessage,
  layerLockedMessage,
  layerLockMessage,
  layerMovedMessage,
} from '../../lib/layer-list'
import { placementVoice } from '../../lib/placement-voice'
import { LOCKED_NOTICE, announce, flashNotice } from '../../lib/studio-announcer'
import { useCloudSaveStore } from './CloudSave'
import { useShortcutsHelp } from '../../lib/shortcuts-help'
import { type StudioKeyAction, isTypingTarget } from '../../lib/studio-keys'
import { panelViewOf, stepZoom, usePanelViews, zoomLabel } from '../../lib/panel-zoom'
import { canDownloadDesignImage, downloadDesignImage } from './DownloadImage'

/**
 * ⌘S. A cloud design sends what is waiting and says how it went; a guest's
 * sketch is already kept in this browser, and is told how to keep it for good.
 */
function saveNow() {
  const { controller, state } = useCloudSaveStore.getState()

  if (!controller || !state) {
    flashNotice({ message: 'Kept on this device. Sign in to save it to your account.' })
    return
  }

  if (state.status === 'saved') {
    flashNotice({ message: 'Saved' })
    return
  }

  flashNotice({ message: 'Saving…' })
  void controller.settle().then((after) => {
    flashNotice({ message: after.status === 'saved' ? 'Saved' : (after.message ?? 'Not saved yet. It will keep trying.') })
  })
}

/** "Undo" on the notice a delete shows. */
const UNDO_ACTION = { label: 'Undo', run: () => useEditorStore.getState().undoLast() }

const TOOL_NAMES = { brush: 'Brush', eraser: 'Eraser', text: 'Text', graphics: 'Graphics' } as const

/**
 * What the studio can act on right now: the selected item, if it can be
 * moved or locked, and whether there is a copy, a flat side or an image to
 * work with. The keys and the command palette both ask this, so a command
 * is offered exactly when its key would work.
 */
export function studioActionContext() {
  const state = useEditorStore.getState()
  const inDesign = showsDesignRails({ step: state.createStep })
  const layer = state.selectedLayerId
    ? state.document.layers.find((entry) => entry.id === state.selectedLayerId)
    : undefined
  const placeable =
    inDesign && (layer?.kind === 'graphic' || layer?.kind === 'text' || layer?.kind === 'pattern') ? layer : null
  const lockable = inDesign && isLockableLayer({ layer }) ? layer : null
  // Several picked together: what a key does, it does to all of them.
  const selection = placeable ? selectionIds(state) : []
  const multi = selection.length > 1
  const onSide = inDesign
    ? state.document.layers.filter(
        (entry) =>
          (entry.kind === 'graphic' || entry.kind === 'text' || entry.kind === 'pattern') &&
          entry.panel === state.paintPanel &&
          entry.visible &&
          !isLockedLayer({ layer: entry }),
      )
    : []

  const grouped = placeable !== null && placeable.kind !== 'pattern' && placeable.group !== undefined

  return {
    selection,
    multi,
    canGroup: multi || grouped,
    onSide: onSide.map((entry) => entry.id),
    canSelectAll: onSide.length > 1,
    layer,
    placeable,
    lockable,
    inDesign,
    drawing: state.activeStroke !== null,
    canPaste: hasCopiedLayer(),
    canLock: lockable !== null,
    // The active flat side is on screen to zoom.
    canZoom: typeof document !== 'undefined' && document.querySelector(`[data-panel-frame="${state.paintPanel}"]`) !== null,
    canExport: canDownloadDesignImage(),
    canDeselect: inDesign && layer !== undefined,
  }
}

/**
 * Does what a studio key (or the same command in the palette) means, and
 * says so to screen readers. `target` is where a key was pressed, if it was.
 */
export function runStudioAction({ action, target = null }: { action: StudioKeyAction; target?: EventTarget | null }) {
  const state = useEditorStore.getState()
  const { layer, placeable, lockable, selection, multi, onSide } = studioActionContext()

  if (action.type === 'group') {
    runGroupToggle({ layerIds: selection, ungroup: action.ungroup })
    return
  }

  if (action.type === 'selectAll') {
    state.selectLayers({ layerIds: onSide })
    announce({ message: `${onSide.length} items selected.` })
    return
  }

  if (multi && runOnSelection({ action, selection })) {
    return
  }

  if (action.type === 'undo') {
    state.undoLast()
    return
  }

  if (action.type === 'redo') {
    state.redoLast()
    return
  }

  if (action.type === 'zoom') {
    const views = usePanelViews.getState()

    if (action.direction === 'fit') {
      views.fit({ panel: state.paintPanel })
    } else {
      views.setView({
        panel: state.paintPanel,
        view: stepZoom({ view: panelViewOf({ views: views.views, panel: state.paintPanel }), direction: action.direction }),
      })
    }

    const zoom = panelViewOf({ views: usePanelViews.getState().views, panel: state.paintPanel }).zoom
    announce({ message: `Zoom ${zoomLabel({ zoom })}.` })
    return
  }

  if (action.type === 'export') {
    void downloadDesignImage()
    return
  }

  if (action.type === 'save') {
    saveNow()
    return
  }

  if (action.type === 'help') {
    useShortcutsHelp.getState().toggle()
    return
  }

  if (action.type === 'deselect') {
    // Esc deselects from the type field (a word just placed with Enter),
    // and leaves it so the next keys are the studio's. Any other field
    // (a name, a search, a note) keeps Esc to itself.
    if (isTypingTarget({ target })) {
      if (!(target instanceof HTMLElement) || !target.closest('[data-type-field]')) {
        return
      }

      target.blur()
    }

    state.selectLayer({ selectedLayerId: null })
    announce({ message: layer ? `${layerVoice({ layer })} deselected.` : 'Deselected.' })
    return
  }

  if (action.type === 'cancelStroke') {
    state.discardStroke()
    announce({ message: 'Stroke cancelled.' })
    return
  }

  if (action.type === 'tool') {
    state.setDesignTool({ designTool: action.tool === 'brush' || action.tool === 'eraser' ? 'draw' : action.tool })

    if (action.tool === 'brush' || action.tool === 'eraser') {
      state.setPaintTool({ paintTool: action.tool })
    }

    announce({ message: `${TOOL_NAMES[action.tool]} selected.` })
    return
  }

  if (action.type === 'paste') {
    const before = state.selectedLayerId
    state.pasteLayer()
    const after = useEditorStore.getState()

    if (after.selectedLayerId !== before) {
      const pasted = after.document.layers.find((entry) => entry.id === after.selectedLayerId)
      announce({ message: pasted ? `${layerVoice({ layer: pasted })} pasted.` : 'Pasted.' })
    }
    return
  }

  if (action.type === 'lock') {
    if (lockable) {
      const locked = !isLockedLayer({ layer: lockable })
      state.updateLayer({ layerId: lockable.id, patch: { locked } })
      announce({ message: layerLockMessage({ name: layerVoice({ layer: lockable }), locked }) })
    }
    return
  }

  if (!placeable) {
    return
  }

  // A locked item stays put until it is unlocked (W3); the store refuses
  // these too, so this only says why nothing happened.
  if (
    isLockedLayer({ layer: placeable }) &&
    (action.type === 'nudge' || action.type === 'resize' || action.type === 'delete' || action.type === 'arrange')
  ) {
    announce({ message: layerLockedMessage({ name: layerVoice({ layer: placeable }) }) })
    return
  }

  if (action.type === 'duplicate') {
    state.duplicateLayer({ layerId: placeable.id })

    if (useEditorStore.getState().selectedLayerId !== placeable.id) {
      announce({ message: `${layerVoice({ layer: placeable })} duplicated.` })
    }
    return
  }

  if (action.type === 'arrange') {
    const before = layerPlacement({ layerId: placeable.id })
    state.moveLayer({ layerId: placeable.id, direction: action.direction })
    const after = layerPlacement({ layerId: placeable.id })
    const name = layerVoice({ layer: placeable })
    announce({
      message:
        !after || after.index === before?.index
          ? layerEdgeMessage({ name, direction: action.direction })
          : layerMovedMessage({ name, direction: action.direction, placement: after, panelLabel: garmentPanels({ garmentId: state.garmentId }).find((entry) => entry.id === after.panel)?.label ?? after.panel }),
    })
    return
  }

  if (action.type === 'copy') {
    state.copyLayer({ layerId: placeable.id })
    announce({ message: `${layerVoice({ layer: placeable })} copied.` })
    return
  }

  if (action.type === 'cut') {
    if (isLockedLayer({ layer: placeable })) {
      flashNotice({ message: LOCKED_NOTICE })
      return
    }

    state.copyLayer({ layerId: placeable.id })
    state.removeLayer({ layerId: placeable.id })
    flashNotice({ message: `${layerVoice({ layer: placeable })} cut. Paste puts it back.` })
    return
  }

  if (action.type === 'nudge' || action.type === 'resize') {
    if (action.type === 'nudge') {
      state.nudgeLayer({ layerId: placeable.id, dx: action.dx, dy: action.dy })
    } else {
      state.resizeLayer({ layerId: placeable.id, delta: action.delta })
    }

    // Said after each key, so someone who can't see the panel knows where it went.
    const after = useEditorStore.getState().document.layers.find((entry) => entry.id === placeable.id)
    const said = after && (after.kind === 'graphic' || after.kind === 'text' || after.kind === 'pattern') ? placementVoice({ layer: after, before: placeable }) : null
    const name = layerVoice({ layer: placeable })
    announce({
      message:
        said ??
        (action.type === 'nudge' ? `${name} is at the edge of the side.` : `${name} is as ${action.delta > 0 ? 'big' : 'small'} as it goes.`),
    })
    return
  }

  if (action.type === 'delete') {
    state.removeLayer({ layerId: placeable.id })
    // On screen too, with the way back: a slip of Backspace is easy (audit, 11 Dec).
    flashNotice({ message: `${layerVoice({ layer: placeable })} deleted`, action: UNDO_ACTION })
    // Focus was on the deleted row's controls: keep it in the list.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.querySelector<HTMLElement>('[data-layer-control="select"]')?.focus()
      }
    })
  }
}

/**
 * What a key does to several items at once. True when it was theirs to
 * do; restacking and copying stay with the one the inspector shows.
 */
function runOnSelection({ action, selection }: { action: StudioKeyAction; selection: string[] }) {
  const state = useEditorStore.getState()
  const layers = selection.flatMap((id) => {
    const entry = state.document.layers.find((candidate) => candidate.id === id)
    return entry && (entry.kind === 'graphic' || entry.kind === 'text' || entry.kind === 'pattern') ? [entry] : []
  })
  const count = `${layers.length} items`

  if (action.type === 'delete') {
    state.removeLayers({ layerIds: selection })
    flashNotice({ message: `${count} removed`, action: UNDO_ACTION })
    return true
  }

  if (action.type === 'duplicate') {
    state.duplicateLayers({ layerIds: selection })
    announce({ message: `${count} duplicated.` })
    return true
  }

  if (action.type === 'copy') {
    state.copyLayers({ layerIds: selection })
    announce({ message: `${count} copied. Paste puts them on the side you're working on.` })
    return true
  }

  if (action.type === 'cut') {
    state.copyLayers({ layerIds: selection })
    state.removeLayers({ layerIds: selection })
    flashNotice({ message: `${count} cut. Paste puts them back.` })
    return true
  }

  if (action.type === 'nudge') {
    const movable = layers.filter((entry) => !isLockedLayer({ layer: entry }))
    state.placeLayers({
      moves: shiftMoves({ starts: movable.map((entry) => ({ layerId: entry.id, x: entry.x, y: entry.y })), dx: action.dx, dy: action.dy }),
      session: `nudge:${selection.join(',')}`,
    })
    announce({ message: `${movable.length} items moved.` })
    return true
  }

  // Several resize together with a corner drag of the group; a key resizes one.
  if (action.type === 'resize') {
    announce({ message: 'Pick one item to resize it from the keyboard.' })
    return true
  }

  if (action.type === 'lock') {
    const lock = layers.some((entry) => !isLockedLayer({ layer: entry }))
    state.updateLayers({ layerIds: selection, patch: { locked: lock } })
    announce({ message: lock ? `${count} locked.` : `${count} unlocked.` })
    return true
  }

  return false
}

/** What Group would do for these items now (see `groupAction`). */
export function groupActionFor({ layerIds }: { layerIds: readonly string[] }) {
  const state = useEditorStore.getState()
  const layers = layerIds.flatMap((id) => {
    const entry = state.document.layers.find((candidate) => candidate.id === id)
    return entry && (entry.kind === 'graphic' || entry.kind === 'text' || entry.kind === 'pattern') ? [entry as PlaceableLayer] : []
  })
  const first = layers[0]
  return groupAction({ layers, wholeGroupSize: first ? groupMemberIds({ document: state.document, layerId: first.id }).length : 1 })
}

/**
 * Groups the items, or ungroups them: `ungroup` asks for that (⇧⌘G);
 * otherwise the button's own choice (Ungroup for one whole group).
 */
export function runGroupToggle({ layerIds, ungroup }: { layerIds: readonly string[]; ungroup?: boolean }) {
  const state = useEditorStore.getState()
  // A single grouped item stands for its whole group.
  const ids = layerIds.length === 1 ? groupMemberIds({ document: state.document, layerId: layerIds[0]! }) : [...layerIds]
  const what = ungroup === undefined ? groupActionFor({ layerIds: ids }) : ungroup ? 'ungroup' : 'group'

  if (what === 'ungroup') {
    state.ungroupLayers({ layerIds: ids })
    announce({ message: `${ids.length} items ungrouped.` })
    return
  }

  if (what === 'group' && ids.length > 1) {
    state.groupLayers({ layerIds: ids })
    state.selectLayers({ layerIds: ids })
    announce({ message: `${ids.length} items grouped. They move together now.` })
  }
}
