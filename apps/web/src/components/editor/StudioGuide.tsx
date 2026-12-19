import { ArrowRight } from 'lucide-react'

import { trackNextPressed } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { chromeMutedClass } from '../../lib/studio-chrome'
import { advancedStepsEntry } from '../../lib/studio-entries'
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

/**
 * `trims` is the Sewing pattern & pockets entry's old id, which its panel
 * (`TrimsPanel`) still names: read as `sewing`.
 */
type GuideTool = StudioToolId | 'trims'

const entryOf = (tool: GuideTool): StudioToolId => (tool === 'trims' ? 'sewing' : tool)

/** One line under a panel's title: what the tool does. */
export function ToolIntro({ tool: named }: { tool: GuideTool }) {
  const tool = entryOf(named)
  return (
    <p className={chromeMutedClass()} data-tool-intro={tool}>
      {STUDIO_TOOL_INTROS[tool]}
    </p>
  )
}

/** While the garment has nothing of this tool's kind: the first action, said plainly. */
export function ToolEmptyState({ tool: named }: { tool: GuideTool }) {
  const tool = entryOf(named)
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
 * brings its title into view. Next walks the basic entries only
 * (`nextEntry`): from Upload it goes to Publish, with "Advanced steps"
 * beside it as a quieter link to the first advanced entry. None on Publish,
 * the last; the header's Publish stays where it is.
 */
export function NextToolButton({ className }: { className?: string }) {
  const from = useEditorStore((state) => activeRailEntry({ step: state.createStep, tool: state.designTool }).id as StudioToolId)
  const to = nextStudioTool({ from })
  const advanced = advancedStepsEntry({ from })

  if (!to) {
    return null
  }

  const go = (target: StudioToolId, button: HTMLElement) => {
    void trackNextPressed({ from, to: target })
    openRailEntry({ id: target })
    announce({ message: `${STUDIO_TOOL_NAMES[target]}. ${STUDIO_TOOL_INTROS[target]}` })
    // The new panel starts at its title, not wherever the last one was scrolled to.
    const tools = button.closest('[data-studio-part="tools"]')
    requestAnimationFrame(() => tools?.scrollTo({ top: 0 }))
  }

  const next = (
    <button
      type="button"
      data-next-tool={to}
      className={cn(buttonClass({ variant: 'secondary', wide: true }), 'shrink-0', advanced ? null : className)}
      onClick={(event) => go(to, event.currentTarget)}
    >
      {nextToolLabel({ to })}
      <ArrowRight aria-hidden className="size-4" />
    </button>
  )

  if (!advanced) {
    return next
  }

  return (
    <div className={cn('flex shrink-0 flex-col items-stretch gap-1', className)}>
      {next}
      <button
        type="button"
        data-advanced-steps={advanced}
        className="inline-flex min-h-11 items-center justify-center self-center px-3 font-body text-sm text-flv-flare-ink underline underline-offset-4 hover:text-flv-ink"
        onClick={(event) => go(advanced, event.currentTarget)}
      >
        Advanced steps
      </button>
    </div>
  )
}
