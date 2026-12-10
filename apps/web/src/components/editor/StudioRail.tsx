import {
  Brush,
  Disc3,
  Ellipsis,
  ImageUp,
  MessageSquare,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Send,
  Shapes,
  Shirt,
  SwatchBook,
  Type,
  type LucideIcon,
} from 'lucide-react'

import { useEffect, useId, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import type { CreateStepId } from '../../lib/create-steps'
import { type DesignTool, useEditorStore } from '../../lib/editor-store'
import { useMoodBoard } from '../../lib/mood-board-shared'
import { useStudioChromePrefs } from '../../lib/studio-chrome-prefs'
import { MOOD_BOARD, TRIMS } from '../../lib/studio-flags'
import { FEEDBACK_COPY } from '../feedback/app-feedback'
import { feedbackAvailable, openFeedback } from '../feedback/feedback-entry'
import { useStudioMode } from '../../lib/studio-mode'
import { RadioGroup } from '../ui/RadioGroup'
import { useCommandPalette } from './CommandPalette'

/**
 * One place for everything the studio does (studio redesign, 1 Dec): the
 * garment, its cloth, each design tool and publishing. Each entry opens its
 * panel beside the garment; nothing has to be done in order. The old steps
 * still name the panel in the address (`?step=`), so links and bookmarks
 * keep working. The four design tools stay one radio group ("Tools"), so
 * the arrow keys move between them as before. At lg, Hide panel folds the
 * panel away and gives the garment the room. Below lg it is a bar along the
 * bottom (studio workspace, 2 Dec): Colour, four tools and More, which holds
 * the rest, so all six fit on a phone with nothing scrolled out of sight.
 */
type RailEntry = {
  id: string
  label: string
  /** A shorter label for the phone's bottom bar, where six share the width. */
  barLabel?: string
  /** The tooltip, when it says more than the label. */
  tip?: string
  icon: LucideIcon
  step: CreateStepId
  tool?: DesignTool
}

const GARMENT: RailEntry = { id: 'garment', label: 'Garment', icon: Shirt, step: 'select' }
// Colour, fabric and surface in one panel (collaborator, 5 Dec, point 15).
// Named for what a beginner comes for (beginner audit, 10 Dec): it was "Materials".
const CLOTH: RailEntry = { id: 'cloth', label: 'Colour & fabric', barLabel: 'Colour', tip: 'Colour & fabric', icon: Palette, step: 'color' }
// Trims anywhere: pockets, buttons and a collar on any garment (behind VITE_FLP_TRIMS).
// Said plainly: "Trims" is trade jargon (beginner audit, 10 Dec, P2-1).
const TRIMS_ENTRY: RailEntry = { id: 'trims', label: 'Pockets & buttons', tip: 'Pockets, buttons & collars', icon: Disc3, step: 'design', tool: 'trims' }
const DRAW: RailEntry = { id: 'draw', label: 'Draw', icon: Brush, step: 'design', tool: 'draw' }
const TEXT: RailEntry = { id: 'text', label: 'Text', icon: Type, step: 'design', tool: 'text' }
const GRAPHICS: RailEntry = { id: 'graphics', label: 'Graphics', icon: Shapes, step: 'design', tool: 'graphics' }
const UPLOAD: RailEntry = { id: 'upload', label: 'Upload', icon: ImageUp, step: 'design', tool: 'upload' }
const TOOLS: readonly RailEntry[] = [DRAW, TEXT, GRAPHICS, ...(TRIMS ? [TRIMS_ENTRY] : []), UPLOAD]
/**
 * The phone's bar: colour first, the first thing a beginner wants (beginner
 * audit, 10 Dec, P1-7), then the four design tools. Pockets & buttons and
 * Garment go under More with Publish.
 */
const BAR_TOOLS: readonly RailEntry[] = [DRAW, TEXT, GRAPHICS, UPLOAD]
const PUBLISH: RailEntry = { id: 'publish', label: 'Publish', icon: Send, step: 'share' }
const BAR_MORE: readonly RailEntry[] = [GARMENT, ...(TRIMS ? [TRIMS_ENTRY] : []), PUBLISH]

export const RAIL_ENTRIES: readonly RailEntry[] = [GARMENT, CLOTH, ...TOOLS, PUBLISH]

export function activeRailEntry({ step, tool }: { step: CreateStepId; tool: DesignTool }) {
  return RAIL_ENTRIES.find((entry) => entry.step === step && (entry.tool === undefined || entry.tool === tool)) ?? GARMENT
}

const entryClass = ({ current, side, flare = false }: { current: boolean; side: boolean; flare?: boolean }) =>
  cn(
    'relative flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl font-body text-[11px] leading-none transition-colors',
    // Two-word labels ("Colour & fabric") wrap onto two centred lines in the side rail.
    side ? 'min-h-14 w-full px-0.5 text-center leading-tight' : 'min-h-12 min-w-0 flex-1 px-1',
    {
      'bg-flv-soft font-medium text-flv-ink': current,
      'text-flv-muted hover:bg-flv-soft hover:text-flv-ink': !current && !flare,
      // The flare's own orange is 3.1:1 on paper: fine for the icon, too
      // light for 11px words, so the label takes the darker flare ink (5:1).
      'font-medium text-flv-flare-ink hover:bg-flv-soft': !current && flare,
    },
  )

/**
 * Graphics stands out in the flare orange until it is current (collaborator,
 * 5 Dec, point 7): the library is the quickest way to a good-looking design
 * and was being missed. A "new" dot shows until it is first opened.
 */
export function railEntryFlare({ id, current }: { id: string; current: boolean }) {
  return id === 'graphics' && !current
}

export function StudioRail({ variant }: { variant: 'side' | 'bar' }) {
  const createStep = useEditorStore((state) => state.createStep)
  const designTool = useEditorStore((state) => state.designTool)
  const setCreateStep = useEditorStore((state) => state.setCreateStep)
  const setDesignTool = useEditorStore((state) => state.setDesignTool)
  const panelOpen = useStudioMode((state) => state.panelOpen)
  const setPanelOpen = useStudioMode((state) => state.setPanelOpen)
  const active = activeRailEntry({ step: createStep, tool: designTool })
  const side = variant === 'side'
  const graphicsSeen = useStudioChromePrefs((state) => state.graphicsSeen)

  function open(entry: RailEntry) {
    if (entry.tool) {
      setDesignTool({ designTool: entry.tool })
    }

    if (entry.step !== createStep) {
      setCreateStep({ createStep: entry.step })
    }

    setPanelOpen({ panelOpen: true })
  }

  function plain(entry: RailEntry) {
    const Icon = entry.icon
    const current = entry.id === active.id

    return (
      <button
        type="button"
        aria-current={current ? 'true' : undefined}
        data-tip={entry.tip ?? entry.label}
        data-rail-entry={entry.id}
        onClick={() => open(entry)}
        className={entryClass({ current, side })}
      >
        <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': current })} />
        {side ? entry.label : (entry.barLabel ?? entry.label)}
      </button>
    )
  }

  const tools = side ? TOOLS : BAR_TOOLS

  return (
    <nav
      aria-label="Studio"
      className={cn(
        side
          ? 'flv-panel flex h-full w-16 flex-col items-stretch gap-1 overflow-y-auto p-1.5'
          : 'flex items-stretch gap-1',
      )}
    >
      {side ? plain(GARMENT) : null}
      {plain(CLOTH)}
      <RadioGroup
        aria-label="Tools"
        data-hint-anchor="precise"
        className={cn('flex gap-1', side ? 'flex-col border-y border-flv-line py-1' : 'min-w-0 flex-[4] flex-row')}
      >
        {tools.map((tool) => {
          const checked = createStep === 'design' && designTool === tool.tool
          const Icon = tool.icon
          const flare = railEntryFlare({ id: tool.id, current: checked })

          return (
            <button
              key={tool.id}
              type="button"
              role="radio"
              aria-checked={checked}
              data-tip={tool.tip ?? tool.label}
              data-rail-entry={tool.id}
              data-hint-anchor={tool.id === 'draw' ? 'drawing' : undefined}
              onClick={() => open(tool)}
              className={entryClass({ current: checked, side, flare })}
            >
              <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': checked, 'text-flv-flare': flare })} />
              {tool.label}
              {tool.id === 'graphics' && !graphicsSeen ? (
                <span
                  aria-hidden
                  data-new-dot
                  className={cn('absolute size-2 rounded-full bg-flv-flare ring-2 ring-flv-paper', side ? 'top-2 right-3' : 'top-1.5 right-[calc(50%-1rem)]')}
                />
              ) : null}
            </button>
          )
        })}
      </RadioGroup>
      {side ? plain(PUBLISH) : <MoreEntries entries={BAR_MORE} active={active} onOpen={open} />}
      {side && MOOD_BOARD ? <MoodBoardToggle className={entryClass({ current: false, side })} /> : null}
      {side ? (
        <button
          type="button"
          aria-pressed={!panelOpen}
          data-tip={panelOpen ? 'Hide panel' : 'Show panel'}
          onClick={() => setPanelOpen({ panelOpen: !panelOpen })}
          className={cn(entryClass({ current: false, side }), 'mt-auto')}
        >
          {panelOpen ? <PanelLeftClose aria-hidden className="size-5" /> : <PanelLeftOpen aria-hidden className="size-5" />}
          {panelOpen ? 'Hide' : 'Show'}
        </button>
      ) : null}
    </nav>
  )
}

/**
 * More, on the phone's bottom bar: Garment, Pockets & buttons and Publish, and on a
 * phone the command search the header has no room for and Feedback, whose
 * tab on the right edge would sit over the stage there. A disclosure, so
 * Tab and Esc work as on any button that opens a list; choosing closes it.
 */
function MoreEntries({
  entries,
  active,
  onOpen,
}: {
  entries: readonly RailEntry[]
  active: RailEntry
  onOpen: (entry: RailEntry) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const button = useRef<HTMLButtonElement | null>(null)
  const list = useRef<HTMLDivElement | null>(null)
  const current = entries.some((entry) => entry.id === active.id)

  useEffect(() => {
    if (!expanded) {
      return
    }

    function onDown(event: PointerEvent) {
      const target = event.target as Node

      if (!list.current?.contains(target) && !button.current?.contains(target)) {
        setExpanded(false)
      }
    }

    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [expanded])

  const rowClass = (on: boolean) =>
    cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-3 font-body text-sm', {
      'bg-flv-soft font-medium text-flv-ink': on,
      'text-flv-ink hover:bg-flv-soft': !on,
    })

  return (
    <div
      className="relative flex min-w-0 flex-1"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          // Handled here, so the studio's Esc (deselect) skips it.
          event.preventDefault()
          event.stopPropagation()
          setExpanded(false)
          button.current?.focus()
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-current={current ? 'true' : undefined}
        data-rail-entry="more"
        onClick={() => setExpanded((value) => !value)}
        className={entryClass({ current: current || expanded, side: false })}
      >
        <Ellipsis aria-hidden className={cn('size-5', { 'text-flv-accent': current })} />
        More
      </button>
      <div
        ref={list}
        id={listId}
        hidden={!expanded}
        className="absolute right-0 bottom-full z-30 mb-2 w-56 rounded-2xl border border-flv-line bg-white p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.16)]"
      >
        {entries.map((entry) => {
          const Icon = entry.icon
          const on = entry.id === active.id

          return (
            <button
              key={entry.id}
              type="button"
              aria-current={on ? 'true' : undefined}
              data-rail-entry={entry.id}
              onClick={() => {
                setExpanded(false)
                onOpen(entry)
              }}
              className={rowClass(on)}
            >
              <Icon aria-hidden className={cn('size-5', on ? 'text-flv-accent' : 'text-flv-muted')} />
              {entry.label}
            </button>
          )
        })}
        {MOOD_BOARD ? <MoodBoardToggle className={rowClass(false)} row onDone={() => setExpanded(false)} /> : null}
        {/* The header's search has no room on a phone; wider, it is in the header. */}
        <button
          type="button"
          onClick={() => {
            setExpanded(false)
            useCommandPalette.getState().setOpen({ open: true })
          }}
          className={cn(rowClass(false), 'sm:hidden')}
        >
          <Search aria-hidden className="size-5 text-flv-muted" />
          Search commands
        </button>
        {/* Below md only: from md the Feedback tab is on the right edge, clear of the stage. */}
        {feedbackAvailable() ? (
          <button
            type="button"
            aria-haspopup="dialog"
            data-feedback-menu-item
            onClick={() => {
              setExpanded(false)
              openFeedback({ returnFocus: button.current })
            }}
            className={cn(rowClass(false), 'md:hidden')}
          >
            <MessageSquare aria-hidden className="size-5 text-flv-muted" />
            {FEEDBACK_COPY.button}
          </button>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Opens and closes the design's mood board (4 Dec). A cloud design only:
 * the board is kept with the design in the account.
 */
function MoodBoardToggle({ className, row = false, onDone }: { className: string; row?: boolean; onDone?: () => void }) {
  const cloud = useEditorStore((state) => Boolean(state.cloud))
  const open = useMoodBoard((state) => state.open)
  const setOpen = useMoodBoard((state) => state.setOpen)

  if (!cloud) {
    return null
  }

  return (
    <button
      type="button"
      aria-pressed={open}
      data-tip={open ? 'Close mood board' : 'Mood board'}
      data-rail-entry="mood-board"
      onClick={() => {
        onDone?.()
        setOpen({ open: !open })
      }}
      className={cn(className, { 'bg-flv-soft text-flv-ink': open })}
    >
      <SwatchBook aria-hidden className={cn('size-5', { 'text-flv-accent': open, 'text-flv-muted': row && !open })} />
      Mood board
    </button>
  )
}
