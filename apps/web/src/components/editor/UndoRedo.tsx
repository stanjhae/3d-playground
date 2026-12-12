import { Redo2, Undo2 } from 'lucide-react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { HOUSE_COPY } from '../../lib/house-copy'
import { chromeTextClass } from '../../lib/studio-chrome'
import { historyShortcuts } from '../../lib/studio-keys'
import { useTouchFirst } from '../../lib/viewport'
import { ShortcutsButton, ShortcutsDialog } from './KeyboardHelp'

function historyButtonClass() {
  return cn(
    'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-flv-ink hover:bg-flv-soft hover:text-flv-accent disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-flv-ink',
    chromeTextClass(),
  )
}

/**
 * Undo and Redo in the studio header, on every step and screen size: the
 * stack always existed, but phones had no key to reach it.
 */
export function UndoRedo() {
  const touch = useTouchFirst()
  const undoLast = useEditorStore((state) => state.undoLast)
  const redoLast = useEditorStore((state) => state.redoLast)
  const canUndo = useEditorStore((state) => state.undoCount > 0)
  const canRedo = useEditorStore((state) => state.redoCount > 0)
  const keys = historyShortcuts()

  return (
    <div className="flex items-center">
    <div className="flex items-center" role="group" aria-label={HOUSE_COPY.history}>
      <button
        type="button"
        disabled={!canUndo}
        onClick={() => {
          undoLast()
        }}
        aria-label={HOUSE_COPY.undo}
        aria-keyshortcuts={keys.undoAria}
        data-tip={HOUSE_COPY.undo}
        data-shortcut={keys.undo}
        className={historyButtonClass()}
      >
        {/* Real arrows, larger than the old ↶ glyph (client photo 1, 11 Dec). */}
        <Undo2 aria-hidden className="size-5" strokeWidth={2.25} />
        <span className="hidden sm:inline lg:hidden xl:inline">{HOUSE_COPY.undo}</span>
      </button>
      <button
        type="button"
        disabled={!canRedo}
        onClick={() => {
          redoLast()
        }}
        aria-label={HOUSE_COPY.redo}
        aria-keyshortcuts={keys.redoAria}
        data-tip={HOUSE_COPY.redo}
        data-shortcut={keys.redo}
        className={historyButtonClass()}
      >
        <Redo2 aria-hidden className="size-5" strokeWidth={2.25} />
        <span className="hidden sm:inline lg:hidden xl:inline">{HOUSE_COPY.redo}</span>
      </button>
    </div>
      {/* The shortcuts sit with the history keys; ? opens the same dialog.
          Hidden on a phone: there is rarely a keyboard, and the room keeps
          Continue on the same row as the other step buttons. */}
      {/* No keyboard on a phone or tablet: no shortcuts button (client clip 7). */}
      {touch ? null : <ShortcutsButton className="max-md:hidden" />}
      <ShortcutsDialog />
    </div>
  )
}
