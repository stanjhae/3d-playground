import { useNavigate } from '@tanstack/react-router'
import { faceTakes } from './TextStyleRow'
import { Pencil, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'

import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { cn } from '../../lib/cn'
import type { CreateStepId } from '../../lib/create-steps'
import { isLockedLayer } from '../../lib/design-document'
import { type DesignTool, getCanonicalDocument, groupMemberIds, useEditorStore } from '../../lib/editor-store'
import { createOwnedDesign } from '../../lib/flp-api/client'
import { failureSentence } from '../../lib/flp-api/plain-messages'
import { FLV_COPY } from '../../lib/flv-copy'
import { HOUSE_COPY } from '../../lib/house-copy'
import { copyTitle, documentGarment } from '../../lib/my-studio-list'
import { garmentPanels } from '../../lib/garments'
import { startersFor } from '../../lib/starter-designs'
import { layerVoice } from '../../lib/layer-hit'
import { announce, flashNotice } from '../../lib/studio-announcer'
import { readDismissedHints, resetDismissedHints } from '../../lib/studio-hints'
import { type StudioCommand, matchCommands } from '../../lib/studio-commands'
import { INK_COLORS } from '../../lib/paint-colors'
import { COPY_TO_OTHER_SIDE } from '../../lib/selection-frame'
import { STUDIO_SHORTCUT, commandsForInput, historyShortcuts } from '../../lib/studio-keys'
import { studioWideSnapshot, useTouchFirst } from '../../lib/viewport'
import { layersDockCollapsed, useStudioChromePrefs } from '../../lib/studio-chrome-prefs'
import { useStudioMode } from '../../lib/studio-mode'
import { useCloudSaveStore } from './CloudSave'
import { renameOpenDesign } from './CloudTitle'
import { groupActionFor, runGroupToggle, runStudioAction, studioActionContext } from './studio-actions'
import { panelAspectOf } from './MultiInspector'
import { ALIGN_ACTIONS, arrangeSelection } from './MultiSelectionToolbar'

/** Whether the palette is open; the header button and ⌘K both set it. */
export const useCommandPalette = create<{ open: boolean; setOpen: ({ open }: { open: boolean }) => void }>((set) => ({
  open: false,
  setOpen: ({ open }) => set({ open }),
}))

/**
 * Every command that makes sense right now, built when the palette opens:
 * what the selected item takes, each tool and panel, undo, the view and the
 * design itself. A command is offered exactly when its key would work.
 */
/** Whether this browser has put any hint away ("Got it" or "Hide all hints"). */
function hintsDismissed() {
  try {
    return readDismissedHints({ storage: window.localStorage }).length > 0
  } catch {
    return false
  }
}

function studioCommands({ navigate }: { navigate: Navigate }): StudioCommand[] {
  const context = studioActionContext()
  const state = useEditorStore.getState()
  const mode = useStudioMode.getState()
  const lg = studioWideSnapshot()
  const history = historyShortcuts()
  const commands: StudioCommand[] = []

  function open({ step, tool }: { step: CreateStepId; tool?: DesignTool }) {
    if (tool) {
      state.setDesignTool({ designTool: tool })
    }

    if (state.createStep !== step) {
      state.setCreateStep({ createStep: step })
    }

    mode.setPanelOpen({ panelOpen: true })
  }

  const item = context.multi ? null : context.placeable

  if (context.multi) {
    const layers = context.selection.flatMap((id) => {
      const entry = state.document.layers.find((candidate) => candidate.id === id)
      return entry && (entry.kind === 'graphic' || entry.kind === 'text' || entry.kind === 'pattern') ? [entry] : []
    })
    const count = `${layers.length} items`
    const aspect = panelAspectOf({ panel: layers[0]?.panel ?? state.paintPanel })

    for (const action of ALIGN_ACTIONS) {
      commands.push({
        id: `align-${action.edge}`,
        label: action.label,
        group: 'Selected item',
        keywords: ['align', 'line up', count],
        run: () => arrangeSelection({ layers, aspect, how: action.edge }),
      })
    }

    if (layers.length > 2) {
      commands.push(
        {
          id: 'space-across',
          label: 'Space evenly across',
          group: 'Selected item',
          keywords: ['distribute', 'gap', 'horizontal'],
          run: () => arrangeSelection({ layers, aspect, how: 'across' }),
        },
        {
          id: 'space-up',
          label: 'Space evenly up',
          group: 'Selected item',
          keywords: ['distribute', 'gap', 'vertical'],
          run: () => arrangeSelection({ layers, aspect, how: 'up' }),
        },
      )
    }

    commands.push(
      {
        id: 'remove',
        label: `${HOUSE_COPY.removeItem} ${count}`,
        group: 'Selected item',
        keywords: ['delete', 'trash'],
        shortcut: STUDIO_SHORTCUT.remove,
        run: () => runStudioAction({ action: { type: 'delete' } }),
      },
      {
        id: 'duplicate',
        label: `${HOUSE_COPY.duplicateItem} ${count}`,
        group: 'Selected item',
        keywords: ['copy', 'clone'],
        shortcut: STUDIO_SHORTCUT.duplicate,
        run: () => runStudioAction({ action: { type: 'duplicate' } }),
      },
      {
        id: 'copy',
        label: `Copy ${count}`,
        group: 'Selected item',
        keywords: ['clipboard'],
        shortcut: history.undo.replace('Z', 'C'),
        run: () => runStudioAction({ action: { type: 'copy' } }),
      },
    )
  }

  if (context.canGroup) {
    const ids = context.multi ? context.selection : context.placeable ? [context.placeable.id] : []
    const what = groupActionFor({
      layerIds: ids.length === 1 ? groupMemberIds({ document: state.document, layerId: ids[0]! }) : ids,
    })

    if (what) {
      commands.push({
        id: 'group',
        label: what === 'group' ? 'Group: move them together' : 'Ungroup',
        group: 'Selected item',
        keywords: what === 'group' ? ['group', 'combine', 'together', 'join'] : ['ungroup', 'split', 'separate'],
        shortcut: what === 'group' ? STUDIO_SHORTCUT.group : STUDIO_SHORTCUT.ungroup,
        run: () => runGroupToggle({ layerIds: ids }),
      })
    }
  }

  if (context.canSelectAll && !(context.multi && context.selection.length === context.onSide.length)) {
    commands.push({
      id: 'select-all',
      label: 'Select all on this side',
      group: 'Selected item',
      keywords: ['everything', 'every', 'multi'],
      shortcut: STUDIO_SHORTCUT.selectAll,
      run: () => runStudioAction({ action: { type: 'selectAll' } }),
    })
  }

  if (item) {
    const name = layerVoice({ layer: item })
    const locked = isLockedLayer({ layer: item })
    const editable = !locked

    commands.push({
      id: 'remove',
      label: `${HOUSE_COPY.removeItem} ${name}`,
      group: 'Selected item',
      keywords: ['delete', 'trash'],
      shortcut: STUDIO_SHORTCUT.remove,
      run: () => runStudioAction({ action: { type: 'delete' } }),
    })

    if (item.kind !== 'pattern') {
      commands.push({
        id: 'duplicate',
        label: `${HOUSE_COPY.duplicateItem} ${name}`,
        group: 'Selected item',
        keywords: ['copy', 'clone'],
        shortcut: STUDIO_SHORTCUT.duplicate,
        run: () => runStudioAction({ action: { type: 'duplicate' } }),
      })
      commands.push({
        id: 'copy',
        label: `Copy ${name}`,
        group: 'Selected item',
        keywords: ['clipboard'],
        shortcut: history.undo.replace('Z', 'C'),
        run: () => runStudioAction({ action: { type: 'copy' } }),
      })
    }

    if (editable && item.kind !== 'pattern') {
      commands.push({
        id: 'mirror',
        label: COPY_TO_OTHER_SIDE,
        group: 'Selected item',
        keywords: ['mirror', 'other side', 'back', 'front', 'sleeve'],
        run: () => {
          state.copyLayerToOpposite({ layerId: item.id })
          announce({ message: `${name} copied to the other side.` })
        },
      })
      commands.push({
        id: 'centre',
        label: `Centre ${name}`,
        group: 'Selected item',
        keywords: ['center', 'align', 'middle'],
        run: () => state.updateLayer({ layerId: item.id, patch: { x: 0.5 } }),
      })
      commands.push({
        id: 'flip-x',
        label: `Flip ${name} left to right`,
        group: 'Selected item',
        keywords: ['mirror', 'horizontal'],
        run: () => state.updateLayer({ layerId: item.id, patch: { flipX: !item.flipX } }),
      })
      commands.push({
        id: 'flip-y',
        label: `Flip ${name} upside down`,
        group: 'Selected item',
        keywords: ['vertical'],
        run: () => state.updateLayer({ layerId: item.id, patch: { flipY: !item.flipY } }),
      })
    }

    // Type styles (2 Dec): the outline and letter spacing, by name.
    if (editable && item.kind === 'text') {
      commands.push({
        id: 'outline',
        label: item.outline ? `Remove the outline from ${name}` : `Outline ${name}`,
        group: 'Selected item',
        keywords: ['stroke', 'border', 'edge', 'text'],
        run: () => {
          state.updateLayer({ layerId: item.id, patch: { outline: item.outline ? null : { color: INK_COLORS[0]?.value ?? '#1a1c22', width: 0.06 } } })
          announce({ message: item.outline ? `Outline removed from ${name}.` : `${name} outlined. Its colour and width are in the panel.` })
        },
      })
      commands.push(
        {
          id: 'spacing-wider',
          label: `Wider letter spacing for ${name}`,
          group: 'Selected item',
          keywords: ['letter spacing', 'tracking', 'wider', 'kerning'],
          run: () => state.updateLayer({ layerId: item.id, patch: { tracking: Math.round(((item.tracking ?? 0) + 0.05) * 100) / 100 } }),
        },
        {
          id: 'spacing-tighter',
          label: `Tighter letter spacing for ${name}`,
          group: 'Selected item',
          keywords: ['letter spacing', 'tracking', 'tighter', 'kerning'],
          run: () => state.updateLayer({ layerId: item.id, patch: { tracking: Math.round(((item.tracking ?? 0) - 0.05) * 100) / 100 } }),
        },
      )

      if (item.tracking) {
        commands.push({
          id: 'spacing-even',
          label: `Even letter spacing for ${name}`,
          group: 'Selected item',
          keywords: ['letter spacing', 'tracking', 'reset', 'normal'],
          run: () => state.updateLayer({ layerId: item.id, patch: { tracking: 0 } }),
        })
      }

      // Bold, italic and underline (client mockups, 11 Dec), where the face draws them.
      const takes = faceTakes({ face: item.face })

      for (const [flag, word, can] of [
        ['bold', 'bold', takes.bold],
        ['italic', 'italic', takes.italic],
        ['underline', 'underlined', true],
      ] as const) {
        if (!can) {
          continue
        }

        commands.push({
          id: `style-${flag}`,
          label: item[flag] ? `Make ${name} not ${word}` : `Make ${name} ${word}`,
          group: 'Selected item',
          keywords: [flag, 'style', 'text', 'font'],
          run: () => state.updateLayer({ layerId: item.id, patch: { [flag]: !item[flag] } }),
        })
      }
    }

    commands.push(
      {
        id: 'forward',
        label: `Bring ${name} forward`,
        group: 'Selected item',
        keywords: ['arrange', 'layer', 'up'],
        shortcut: STUDIO_SHORTCUT.forward,
        run: () => runStudioAction({ action: { type: 'arrange', direction: 'up' } }),
      },
      {
        id: 'backward',
        label: `Send ${name} backward`,
        group: 'Selected item',
        keywords: ['arrange', 'layer', 'down', 'behind'],
        shortcut: STUDIO_SHORTCUT.backward,
        run: () => runStudioAction({ action: { type: 'arrange', direction: 'down' } }),
      },
      {
        id: 'front',
        label: `Bring ${name} to the front`,
        group: 'Selected item',
        keywords: ['arrange', 'layer', 'top'],
        run: () => runStudioAction({ action: { type: 'arrange', direction: 'front' } }),
      },
      {
        id: 'back',
        label: `Send ${name} to the back`,
        group: 'Selected item',
        keywords: ['arrange', 'layer', 'bottom', 'behind'],
        run: () => runStudioAction({ action: { type: 'arrange', direction: 'back' } }),
      },
    )
  }

  if (context.canLock && context.lockable) {
    const name = context.multi ? `${context.selection.length} items` : layerVoice({ layer: context.lockable })
    // Several: Lock while any of them is free, as the key does.
    const locked = context.multi
      ? context.selection.every((id) => isLockedLayer({ layer: state.document.layers.find((entry) => entry.id === id) }))
      : isLockedLayer({ layer: context.lockable })
    commands.push({
      id: 'lock',
      label: locked ? `Unlock ${name}` : `Lock ${name}`,
      group: 'Selected item',
      keywords: ['pin', 'freeze'],
      shortcut: STUDIO_SHORTCUT.lock,
      run: () => runStudioAction({ action: { type: 'lock' } }),
    })
  }

  if (context.canDeselect) {
    commands.push({
      id: 'deselect',
      label: 'Deselect',
      group: 'Selected item',
      keywords: ['clear', 'none'],
      shortcut: 'Esc',
      run: () => runStudioAction({ action: { type: 'deselect' } }),
    })
  }

  commands.push(
    {
      id: 'garment',
      label: 'Garment',
      group: 'Tools',
      keywords: ['shirt', 'tee', 'hoodie', 'change', 'switch'],
      run: () => open({ step: 'select' }),
    },
    {
      id: 'colour',
      label: 'Materials & colours',
      group: 'Tools',
      keywords: ['colour', 'color', 'cloth', 'fabric', 'surface', 'material'],
      run: () => open({ step: 'color' }),
    },
    {
      id: 'patterns',
      label: 'Patterns',
      group: 'Tools',
      keywords: ['pattern', 'fill', 'print', 'ready-made', 'stripe', 'check', 'dots', 'tartan', 'gingham', 'floral', 'animal', 'camouflage'],
      run: () => open({ step: 'design', tool: 'patterns' }),
    },
    {
      id: 'brush',
      label: 'Brush',
      group: 'Tools',
      keywords: ['draw', 'paint', 'pen'],
      shortcut: STUDIO_SHORTCUT.brush,
      run: () => {
        open({ step: 'design', tool: 'draw' })
        state.setPaintTool({ paintTool: 'brush' })
      },
    },
    {
      id: 'eraser',
      label: 'Eraser',
      group: 'Tools',
      keywords: ['erase', 'rubber'],
      shortcut: STUDIO_SHORTCUT.erase,
      run: () => {
        open({ step: 'design', tool: 'draw' })
        state.setPaintTool({ paintTool: 'eraser' })
      },
    },
    {
      id: 'text',
      label: 'Text',
      group: 'Tools',
      keywords: ['type', 'word', 'font', 'letters'],
      shortcut: STUDIO_SHORTCUT.text,
      run: () => open({ step: 'design', tool: 'text' }),
    },
    {
      id: 'graphics',
      label: 'Graphics',
      group: 'Tools',
      keywords: ['shapes', 'marks', 'logo', 'icons'],
      shortcut: STUDIO_SHORTCUT.graphics,
      run: () => open({ step: 'design', tool: 'graphics' }),
    },
    {
      id: 'upload',
      label: 'Upload an image',
      group: 'Tools',
      keywords: ['photo', 'picture', 'png', 'jpg', 'import'],
      run: () => open({ step: 'design', tool: 'upload' }),
    },
  )

  if (state.undoCount > 0) {
    commands.push({ id: 'undo', label: 'Undo', group: 'Edit', keywords: ['back'], shortcut: history.undo, run: () => state.undoLast() })
  }

  if (state.redoCount > 0) {
    commands.push({ id: 'redo', label: 'Redo', group: 'Edit', shortcut: history.redo, run: () => state.redoLast() })
  }

  if (context.canPaste && context.inDesign) {
    commands.push({
      id: 'paste',
      label: 'Paste',
      group: 'Edit',
      keywords: ['clipboard'],
      shortcut: history.undo.replace('Z', 'V'),
      run: () => runStudioAction({ action: { type: 'paste' } }),
    })
  }

  if (context.canZoom) {
    commands.push(
      {
        id: 'zoom-in',
        label: 'Zoom in',
        group: 'View',
        keywords: ['magnify', 'closer'],
        shortcut: STUDIO_SHORTCUT.zoomIn,
        run: () => runStudioAction({ action: { type: 'zoom', direction: 'in' } }),
      },
      {
        id: 'zoom-out',
        label: 'Zoom out',
        group: 'View',
        shortcut: STUDIO_SHORTCUT.zoomOut,
        run: () => runStudioAction({ action: { type: 'zoom', direction: 'out' } }),
      },
      {
        id: 'fit',
        label: 'Fit the flat side',
        group: 'View',
        keywords: ['zoom', 'reset', '100'],
        shortcut: STUDIO_SHORTCUT.fit,
        run: () => runStudioAction({ action: { type: 'zoom', direction: 'fit' } }),
      },
    )
  }

  if (lg) {
    commands.push(
      {
        id: 'panel',
        label: mode.panelOpen ? 'Hide panel' : 'Show panel',
        group: 'View',
        keywords: ['sidebar', 'tools', 'fold', 'room'],
        run: () => mode.setPanelOpen({ panelOpen: !mode.panelOpen }),
      },
      {
        id: 'flat-sides',
        // One name for the toggle wherever it shows (client review, 19 Dec); the state says on or off.
        label: `Flat 2D sides: ${mode.flatSides ? 'on' : 'off'}`,
        group: 'View',
        keywords: ['panels', '2d', 'flat', 'show', 'hide', 'garment', '3d'],
        run: () => mode.setFlatSides({ flatSides: !mode.flatSides }),
      },
      {
        id: 'side-view',
        label: mode.sideView === 'one' ? 'Show all sides' : 'Show one side large',
        group: 'View',
        keywords: ['panels', 'focus', 'grid', 'every side', 'thumbnails'],
        run: () => mode.setSideView({ sideView: mode.sideView === 'one' ? 'all' : 'one' }),
      },
    )

    // The dock under the tools on Design (collaborator, 5 Dec, point 6).
    if (context.inDesign) {
      const chrome = useStudioChromePrefs.getState()
      const folded = layersDockCollapsed({ dock: chrome.layersDock })
      commands.push({
        id: 'layers-dock',
        label: folded ? 'Show layers and history' : 'Fold layers and history away',
        group: 'View',
        keywords: ['layers', 'history', 'dock', 'collapse', 'expand', 'room'],
        run: () => chrome.toggleLayersDock(),
      })
    }
  }

  commands.push({
    id: 'save',
    label: 'Save now',
    group: 'Design',
    keywords: ['save', 'store', 'keep', 'sync'],
    shortcut: STUDIO_SHORTCUT.save,
    run: () => runStudioAction({ action: { type: 'save' } }),
  })

  commands.push({
    id: 'help',
    label: 'Show keyboard shortcuts',
    group: 'View',
    keywords: ['keys', 'help', 'hotkeys'],
    shortcut: STUDIO_SHORTCUT.help,
    run: () => runStudioAction({ action: { type: 'help' } }),
  })

  if (hintsDismissed()) {
    commands.push({
      id: 'hints',
      label: 'Show hints again',
      group: 'View',
      keywords: ['tips', 'help', 'guide', 'tutorial', 'onboarding', 'how'],
      run: () => {
        resetDismissedHints({ storage: window.localStorage })
        announce({ message: 'Hints are back on' })
      },
    })
  }

  if (context.canExport) {
    commands.push({
      id: 'download',
      label: 'Download an image',
      group: 'Design',
      keywords: ['export', 'png', 'save', 'picture'],
      shortcut: STUDIO_SHORTCUT.download,
      run: () => runStudioAction({ action: { type: 'export' } }),
    })
  }

  for (const starter of startersFor({ panels: garmentPanels({ garmentId: state.garmentId }).map((panel) => panel.id) })) {
    commands.push({
      id: `starter-${starter.id}`,
      label: `Start from a layout: ${starter.name}`,
      group: 'Design',
      keywords: ['template', 'layout', 'starter', 'example', ...starter.description.toLowerCase().split(' ')],
      run: () => {
        open({ step: 'design' })
        state.applyStarter({ starterId: starter.id })
        announce({ message: `${starter.name} added. Undo takes it away.` })
      },
    })
  }

  commands.push({
    id: 'publish',
    label: HOUSE_COPY.publishOpen,
    group: 'Design',
    keywords: ['share', 'vote', 'post', 'link'],
    run: () => open({ step: 'share' }),
  })

  // The design as a file: its name, a copy, and the way back to the rest.
  if (state.cloud) {
    commands.push(
      {
        id: 'rename-design',
        label: 'Rename this design',
        group: 'Design',
        keywords: ['title', 'name', 'call'],
        opens: 'rename',
        run: () => undefined,
      },
      {
        id: 'duplicate-design',
        label: 'Duplicate this design',
        group: 'Design',
        keywords: ['copy', 'clone', 'save as', 'version'],
        run: () => void duplicateOpenDesign({ navigate }),
      },
    )
  }

  if (useSessionStore.getState().status === 'signed-in') {
    commands.push({
      id: 'my-studio',
      label: `Go to ${FLV_COPY.myStudio}`,
      group: 'Design',
      keywords: ['home', 'library', 'files', 'designs', 'back', 'exit', 'leave'],
      run: () => void navigate({ to: '/studio', search: {} }),
    })
  }

  return commands
}

type Navigate = ReturnType<typeof useNavigate>

/**
 * A private copy of the open design as it is on screen, unsaved changes
 * included, then opened in its place. The original stays as it was.
 */
async function duplicateOpenDesign({ navigate }: { navigate: Navigate }) {
  const cloud = useEditorStore.getState().cloud

  if (!cloud) {
    return
  }

  announce({ message: `Copying ${cloud.title}…` })

  // The original keeps the latest changes too: opening the copy stops its autosave.
  const controller = useCloudSaveStore.getState().controller

  if (controller && controller.getState().status !== 'saved') {
    const settled = await controller.settle()

    if (settled.status !== 'saved') {
      flashNotice({ message: 'Your latest changes could not be saved yet, so nothing was copied. Try again in a moment.' })
      return
    }
  }

  const document = getCanonicalDocument()
  const title = copyTitle({ title: cloud.title, garmentId: documentGarment({ document }) })
  const result = await createOwnedDesign({ request: { mutationKey: crypto.randomUUID(), title, content: document } })

  if (!result.ok) {
    if (result.code !== 'account-changed') {
      flashNotice({
        message:
          result.code === 'quota_exceeded'
            ? result.message
            : failureSentence({ lead: `${cloud.title} was not copied`, reason: result.message }),
      })
    }
    return
  }

  // Which garment, and that it began as a copy (analytics session, 8 Dec).
  void track({ name: 'design_created', properties: { garment: documentGarment({ document }), source: 'copy' } })
  await navigate({ to: '/create', search: { cloud: result.data.designId, step: 'design' } })
  flashNotice({ message: `Copied as ${title}. You're working on the copy now.` })
}

/** ⌘K, or Ctrl+K: the same keys as most design apps. */
function isPaletteKey(event: globalThis.KeyboardEvent) {
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k'
}

/**
 * The command palette (1 Dec): type what you want ("flip", "bring forward",
 * "upload") and press Enter. A beginner finds a tool by name, an expert
 * never leaves the keyboard, and each command shows its key so it's learnt.
 * A combobox over a listbox: arrows move, Enter runs, Esc closes and focus
 * goes back to where it was.
 */
export function CommandPalette() {
  const open = useCommandPalette((state) => state.open)
  const setOpen = useCommandPalette((state) => state.setOpen)

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (isPaletteKey(event)) {
        event.preventDefault()
        setOpen({ open: !useCommandPalette.getState().open })
      }
    }

    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [setOpen])

  // Never left open on another page.
  useEffect(() => () => setOpen({ open: false }), [setOpen])

  return open ? <PaletteDialog onClose={() => setOpen({ open: false })} /> : null
}

function PaletteDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement | null>(null)
  const list = useRef<HTMLDivElement | null>(null)
  // Where focus was when the palette opened, read before it takes focus
  // (an effect would run twice in development and read the search instead).
  const [returnTo] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  )
  const baseId = useId()
  const listId = `${baseId}-list`
  const navigate = useNavigate()
  // "Rename this design" asks for the name right here, in place of the search.
  const [renaming, setRenaming] = useState<string | null>(null)
  // Built once per opening, from what the studio can do at that moment.
  const touch = useTouchFirst()
  const commands = useMemo(() => commandsForInput({ commands: studioCommands({ navigate }), touch }), [navigate, touch])
  // Item commands (flip, lock, outline…) are only listed while one is picked.
  const [nothingPicked] = useState(() => {
    const context = studioActionContext()
    return context.placeable === null && !context.multi
  })
  const shown = useMemo(() => matchCommands({ commands, query }), [commands, query])
  const current = shown[Math.min(active, shown.length - 1)]

  useEffect(() => {
    input.current?.focus()
    return () => {
      const back = returnTo

      if (back?.isConnected && document.activeElement === document.body) {
        back.focus({ preventScroll: true })
      }
    }
  }, [returnTo])

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    if (current) {
      list.current?.querySelector(`[data-command="${current.id}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [current])

  /**
   * Closes, puts focus back where it was, then does `then`. Closed by a key,
   * focus moves only once the key is let go: an Enter still going down would
   * otherwise press the header's Search button and open the palette again.
   */
  function close({ byKey = false, then }: { byKey?: boolean; then?: () => void } = {}) {
    const back = returnTo
    onClose()

    function restore() {
      // Only into the gap the palette left: never out of a palette opened
      // again since, or from wherever focus has gone in the meantime.
      const lost = document.activeElement === null || document.activeElement === document.body

      if (back?.isConnected && lost && !useCommandPalette.getState().open) {
        back.focus({ preventScroll: true })
      }

      // After focus is back, so the command acts on the studio.
      then?.()
    }

    if (!byKey) {
      window.setTimeout(restore, 0)
      return
    }

    let done = false
    const timer = window.setTimeout(release, 400)

    function release() {
      if (done) {
        return
      }

      done = true
      window.clearTimeout(timer)
      window.removeEventListener('keyup', release, true)
      window.setTimeout(restore, 0)
    }

    window.addEventListener('keyup', release, true)
  }

  function run(command: StudioCommand, { byKey = false }: { byKey?: boolean } = {}) {
    if (command.opens === 'rename') {
      setRenaming(useEditorStore.getState().cloud?.title ?? '')
      return
    }

    close({ byKey, then: () => command.run() })
  }

  function onRenameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      const title = (renaming ?? '').trim()

      if (!title) {
        return
      }

      const unchanged = title === useEditorStore.getState().cloud?.title
      close({
        byKey: true,
        then: unchanged
          ? undefined
          : () => void renameOpenDesign({ title }).then((error) => flashNotice({ message: error ?? `Renamed to ${title}.` })),
      })
      return
    }

    if (event.key === 'Escape') {
      // Back to the commands, not out of the palette.
      event.preventDefault()
      event.stopPropagation()
      setRenaming(null)
      requestAnimationFrame(() => input.current?.focus())
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const last = shown.length - 1

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((index) => (last < 0 ? 0 : (Math.min(index, last) + step + last + 1) % (last + 1)))
      return
    }

    if (event.key === 'Home' || event.key === 'End') {
      if (!query) {
        event.preventDefault()
        setActive(event.key === 'Home' ? 0 : Math.max(0, last))
      }
      return
    }

    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()

      if (current) {
        run(current, { byKey: true })
      }
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close({ byKey: true })
    }
  }

  // Consecutive commands of one group under its name.
  const sections: { group: string; commands: StudioCommand[] }[] = []

  for (const command of shown) {
    const section = sections.at(-1)

    if (section?.group === command.group) {
      section.commands.push(command)
    } else {
      sections.push({ group: command.group, commands: [command] })
    }
  }

  return (
    <div className="fixed inset-0 z-[180] flex items-start justify-center bg-black/25 px-4 pt-[12vh] backdrop-blur-[2px]" onPointerDown={() => close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Commands"
        // Modal in fact as well as in name: Tab stays among its own controls (audit, 11 Dec).
        onKeyDown={(event) => {
          if (event.key !== 'Tab') {
            return
          }

          const stops = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('input, button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
          ).filter((node) => node.offsetParent !== null)
          const first = stops[0]
          const last = stops.at(-1)

          if (!first || !last) {
            event.preventDefault()
          } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }}
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-flv-line bg-white shadow-[0_24px_60px_rgb(0_0_0/0.22)]"
        onPointerDown={(event) => event.stopPropagation()}
      >
        {renaming !== null ? (
          <div className="flex flex-col">
            <div className="flex items-center gap-3 border-b border-flv-line px-4 focus-within:border-flv-accent">
              <Pencil aria-hidden className="size-4 shrink-0 text-flv-muted" />
              <input
                // A fresh field, so focus and the selected name come with it.
                key="rename"
                autoFocus
                aria-label="Design name"
                aria-describedby={`${baseId}-rename-hint`}
                autoComplete="off"
                maxLength={80}
                value={renaming}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setRenaming(event.target.value)}
                onKeyDown={onRenameKeyDown}
                className="min-h-14 min-w-0 flex-1 bg-transparent font-body text-base text-flv-ink outline-none"
              />
            </div>
            <p id={`${baseId}-rename-hint`} className="px-4 py-3 font-body text-sm text-flv-muted">
              Enter saves the new name. Esc goes back to the commands.
            </p>
          </div>
        ) : (
        <>
        <div className="flex items-center gap-3 border-b border-flv-line px-4 focus-within:border-flv-accent">
          <Search aria-hidden className="size-4 shrink-0 text-flv-muted" />
          <input
            ref={input}
            data-palette-input
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current ? `${baseId}-${current.id}` : undefined}
            aria-label="Search commands"
            placeholder="What do you want to do?"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            className="min-h-14 min-w-0 flex-1 bg-transparent font-body text-base text-flv-ink outline-none placeholder:text-flv-muted"
          />
          {touch ? null : <kbd className="hidden rounded border border-flv-line px-1.5 py-0.5 font-body text-[11px] text-flv-muted sm:block">Esc</kbd>}
        </div>
        <div ref={list} id={listId} role="listbox" aria-label="Commands" className="overflow-y-auto p-2">
          {sections.map((section, sectionIndex) => (
            <div key={`${section.group}-${sectionIndex}`} role="group" aria-labelledby={`${baseId}-g${sectionIndex}`}>
              <p
                id={`${baseId}-g${sectionIndex}`}
                role="presentation"
                className="px-3 pt-2 pb-1 font-body text-[11px] font-medium tracking-wide text-flv-muted uppercase"
              >
                {section.group}
              </p>
              {section.commands.map((command) => {
                const selected = command === current

                return (
                  <div
                    key={command.id}
                    id={`${baseId}-${command.id}`}
                    role="option"
                    aria-selected={selected}
                    data-command={command.id}
                    onPointerMove={() => setActive(shown.indexOf(command))}
                    onClick={() => run(command)}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-lg px-3 font-body text-sm text-flv-ink',
                      { 'bg-flv-soft': selected },
                    )}
                  >
                    <span className="truncate">{command.label}</span>
                    {command.shortcut ? (
                      <kbd className="shrink-0 rounded bg-flv-paper px-1.5 py-0.5 font-body text-[11px] text-flv-muted">
                        {command.shortcut}
                      </kbd>
                    ) : null}
                  </div>
                )
              })}
            </div>
          ))}
          {shown.length === 0 ? (
            <p role="status" className="px-3 py-6 text-center font-body text-sm text-flv-muted">
              Nothing matches “{query.trim()}”.
              {nothingPicked ? (
                <span className="mt-1 block">Commands for a word or graphic, such as flip or lock, show once one is selected.</span>
              ) : null}
            </p>
          ) : null}
        </div>
        </>
        )}
      </div>
    </div>
  )
}

