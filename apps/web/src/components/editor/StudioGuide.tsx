import { ArrowRight } from 'lucide-react'

import { trackNextPressed } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { chromeMutedClass } from '../../lib/studio-chrome'
import { TRIMS } from '../../lib/studio-flags'
import {
  STUDIO_TOOL_INTROS,
  STUDIO_TOOL_NAMES,
  type StudioToolId,
  nextStudioTool,
  nextToolLabel,
  toolEmptyState,
  toolIsEmpty,
} from '../../lib/studio-hints'
import { announce } from '../../lib/studio-announcer'
import { useTouchFirst } from '../../lib/viewport'
import { buttonClass } from '../ui/Button'
import { activeRailEntry, openRailEntry } from './StudioRail'

/**
 * The guided first run (client feedback Phase 3, 12 Dec: "it takes me a
 * while to figure out what I can do"). Each panel says in a line what its
 * tool is for, names the first thing to do while nothing of its kind is on
 * the garment, and ends with Next, which walks the tools in the order a
 * design is made (`designOrder`).
 */

/** One line under a panel's title: what the tool does. */
export function ToolIntro({ tool }: { tool: StudioToolId }) {
  return (
    <p className={chromeMutedClass()} data-tool-intro={tool}>
      {STUDIO_TOOL_INTROS[tool]}
    </p>
  )
}

/** While the garment has nothing of this tool's kind: the first action, said plainly. */
export function ToolEmptyState({ tool }: { tool: StudioToolId }) {
  const touch = useTouchFirst()
  const empty = useEditorStore((state) => toolIsEmpty({ tool, layers: state.document.layers, trims: state.document.trims }))
  const text = toolEmptyState({ tool, touch })

  if (!empty || !text) {
    return null
  }

  return (
    <p data-tool-empty={tool} className="rounded-lg bg-flv-soft px-3 py-2 font-body text-sm text-flv-ink">
      {text}
    </p>
  )
}

/**
 * Next, at the foot of the open panel: opens the next tool as the rail
 * would (and the phone's bar scrolls to it), says the new panel aloud, and
 * brings its title into view. None on Publish, the last; the header's
 * Publish stays where it is.
 */
export function NextToolButton({ className }: { className?: string }) {
  const from = useEditorStore((state) => activeRailEntry({ step: state.createStep, tool: state.designTool }).id as StudioToolId)
  const to = nextStudioTool({ from, trims: TRIMS })

  if (!to) {
    return null
  }

  return (
    <button
      type="button"
      data-next-tool={to}
      className={cn(buttonClass({ variant: 'secondary', wide: true }), 'shrink-0', className)}
      onClick={(event) => {
        void trackNextPressed({ from, to })
        openRailEntry({ id: to })
        announce({ message: `${STUDIO_TOOL_NAMES[to]}. ${STUDIO_TOOL_INTROS[to]}` })
        // The new panel starts at its title, not wherever the last one was scrolled to.
        const tools = event.currentTarget.closest('[data-studio-part="tools"]')
        requestAnimationFrame(() => tools?.scrollTo({ top: 0 }))
      }}
    >
      {nextToolLabel({ to })}
      <ArrowRight aria-hidden className="size-4" />
    </button>
  )
}
