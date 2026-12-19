import {
  Brush,
  ChevronLeft,
  ChevronRight,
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

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import type { CreateStepId } from '../../lib/create-steps'
import { type DesignTool, useEditorStore } from '../../lib/editor-store'
import { useMoodBoard } from '../../lib/mood-board-shared'
import { useStudioChromePrefs } from '../../lib/studio-chrome-prefs'
import { MOOD_BOARD, STUDIO_LAYOUT, TRIMS } from '../../lib/studio-flags'
import { FEEDBACK_COPY } from '../feedback/app-feedback'
import { feedbackAvailable, openFeedback } from '../feedback/feedback-entry'
import { designOrder, type StudioToolId } from '../../lib/studio-hints'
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
 * With the 11 Dec layout (`STUDIO_LAYOUT`) the bar holds every entry in
 * design order and scrolls sideways instead (`PhoneToolBar`), and "lg" for
 * the studio starts at 768 px (`studioWideQuery`).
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
const TRIMS_ENTRY: RailEntry = { id: 'trims', label: 'Pockets & buttons', barLabel: 'Pockets', tip: 'Pockets, buttons & collars', icon: Disc3, step: 'design', tool: 'trims' }
const DRAW: RailEntry = { id: 'draw', label: 'Draw', icon: Brush, step: 'design', tool: 'draw' }
const TEXT: RailEntry = { id: 'text', label: 'Text', icon: Type, step: 'design', tool: 'text' }
const GRAPHICS: RailEntry = { id: 'graphics', label: 'Graphics', icon: Shapes, step: 'design', tool: 'graphics' }
const UPLOAD: RailEntry = { id: 'upload', label: 'Upload', icon: ImageUp, step: 'design', tool: 'upload' }
/**
 * The phone's bar: colour first, the first thing a beginner wants (beginner
 * audit, 10 Dec, P1-7), then the four design tools. Pockets & buttons and
 * Garment go under More with Publish.
 */
const BAR_TOOLS: readonly RailEntry[] = [DRAW, TEXT, GRAPHICS, UPLOAD]
const PUBLISH: RailEntry = { id: 'publish', label: 'Publish', icon: Send, step: 'share' }
const BAR_MORE: readonly RailEntry[] = [GARMENT, ...(TRIMS ? [TRIMS_ENTRY] : []), PUBLISH]

const ENTRY_BY_ID: Readonly<Record<StudioToolId, RailEntry>> = {
  garment: GARMENT,
  cloth: CLOTH,
  draw: DRAW,
  text: TEXT,
  graphics: GRAPHICS,
  upload: UPLOAD,
  trims: TRIMS_ENTRY,
  publish: PUBLISH,
}

/**
 * Every entry in the order a design is made (`designOrder`), the one list
 * the side rail, the phone bar and Next all read, so Next never appears to
 * go back or skip one (client, 19 Dec: the rail had Pockets before Upload).
 */
function orderedEntries({ trims }: { trims: boolean }): readonly RailEntry[] {
  return designOrder({ trims }).map((id) => ENTRY_BY_ID[id])
}

export const RAIL_ENTRIES: readonly RailEntry[] = orderedEntries({ trims: TRIMS })
/** The design tools in the side rail, between Colour & fabric and Publish. */
const TOOLS: readonly RailEntry[] = RAIL_ENTRIES.filter((entry) => entry.tool !== undefined)

/**
 * The portrait phone's bar with the 11 Dec layout (`STUDIO_LAYOUT`, client
 * feedback Phase 3): every tool, in the order a design is made, scrolling
 * sideways. Garment, then its colour, then what goes on it, then publishing.
 * Pockets & buttons comes after Upload, as in the side rail and on Next, so
 * the four everyday tools sit together. More keeps only Search and Feedback.
 */
export function phoneBarEntries({ trims = TRIMS }: { trims?: boolean } = {}): readonly RailEntry[] {
  return orderedEntries({ trims })
}

/**
 * Opens an entry's panel, as a press on it in the rail or the bar does; the
 * guided first run's Next (`NextToolButton`) opens the next one the same way.
 */
export function openRailEntry({ id }: { id: string }) {
  const entry = RAIL_ENTRIES.find((each) => each.id === id)
  const editor = useEditorStore.getState()

  if (!entry) {
    return
  }

  if (entry.tool) {
    editor.setDesignTool({ designTool: entry.tool })
  }

  if (entry.step !== editor.createStep) {
    editor.setCreateStep({ createStep: entry.step })
  }

  useStudioMode.getState().setPanelOpen({ panelOpen: true })
}

export function activeRailEntry({ step, tool }: { step: CreateStepId; tool: DesignTool }) {
  return RAIL_ENTRIES.find((entry) => entry.step === step && (entry.tool === undefined || entry.tool === tool)) ?? GARMENT
}

const entryClass = ({ current, side, flare = false, scroll = false }: { current: boolean; side: boolean; flare?: boolean; scroll?: boolean }) =>
  cn(
    'relative flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl font-body text-[11px] leading-none transition-colors',
    // Two-word labels ("Colour & fabric") wrap onto two centred lines in the side rail.
    side
      ? 'min-h-14 w-full px-0.5 text-center leading-tight'
      : // The scrolling bar: one width each, so about five and a half show and the cut one says there is more.
        scroll
        ? 'min-h-14 w-[3.75rem] snap-start px-0.5'
        : 'min-h-12 min-w-0 flex-1 px-1',
    // The 11 Dec rail (`STUDIO_LAYOUT`): the current row tinted in the accent, with a bar at its edge.
    side && STUDIO_LAYOUT
      ? {
          'bg-flv-accent/10 font-semibold text-flv-ink before:absolute before:inset-y-2 before:-left-1.5 before:w-1 before:rounded-r-full before:bg-flv-accent': current,
          'text-flv-muted hover:bg-flv-soft hover:text-flv-ink': !current && !flare,
          'font-medium text-flv-flare-ink hover:bg-flv-soft': !current && flare,
        }
      : {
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
  const panelOpen = useStudioMode((state) => state.panelOpen)
  const setPanelOpen = useStudioMode((state) => state.setPanelOpen)
  const active = activeRailEntry({ step: createStep, tool: designTool })
  const side = variant === 'side'

  function open(entry: RailEntry) {
    openRailEntry({ id: entry.id })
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

  if (!side && STUDIO_LAYOUT) {
    return <PhoneToolBar active={active} onOpen={open} />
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
        className={cn('flex gap-1', side ? 'flex-col border-y border-flv-line py-1' : 'min-w-0 flex-[4] flex-row')}
      >
        {tools.map((tool) => (
          <ToolRadio key={tool.id} tool={tool} side={side} onOpen={open} />
        ))}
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

/** One design tool in the rail or the bar: the four (or five) share one radio group. */
function ToolRadio({ tool, side, scroll = false, onOpen }: { tool: RailEntry; side: boolean; scroll?: boolean; onOpen: (entry: RailEntry) => void }) {
  const createStep = useEditorStore((state) => state.createStep)
  const designTool = useEditorStore((state) => state.designTool)
  const graphicsSeen = useStudioChromePrefs((state) => state.graphicsSeen)
  const checked = createStep === 'design' && designTool === tool.tool
  const Icon = tool.icon
  const flare = railEntryFlare({ id: tool.id, current: checked })

  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      // The bar's short word starts the full name ("Pockets" of "Pockets & buttons"), so speech still finds it.
      aria-label={scroll && tool.barLabel ? tool.label : undefined}
      data-tip={tool.tip ?? tool.label}
      data-rail-entry={tool.id}
      onClick={() => onOpen(tool)}
      className={entryClass({ current: checked, side, flare, scroll })}
    >
      <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': checked, 'text-flv-flare': flare })} />
      {scroll ? (tool.barLabel ?? tool.label) : tool.label}
      {tool.id === 'graphics' && !graphicsSeen ? (
        <span
          aria-hidden
          data-new-dot
          className={cn('absolute size-2 rounded-full bg-flv-flare ring-2 ring-flv-paper', side ? 'top-2 right-3' : 'top-1.5 right-[calc(50%-1rem)]')}
        />
      ) : null}
    </button>
  )
}

/** How far a bar's scroller has more out of sight on each side. */
export function barOverflow({ scrollLeft, clientWidth, scrollWidth }: { scrollLeft: number; clientWidth: number; scrollWidth: number }) {
  // A pixel or two of rounding is not "more".
  return { before: scrollLeft > 2, after: scrollLeft + clientWidth < scrollWidth - 2 }
}

/**
 * Where to scroll a bar so its current entry shows whole, with a little of
 * its neighbour (so the next is seen to be there); unchanged when it already
 * shows whole.
 */
export function scrollToShow({
  scrollLeft,
  clientWidth,
  left,
  width,
  peek = 24,
}: {
  scrollLeft: number
  clientWidth: number
  /** The entry's left edge in the scroller's content. */
  left: number
  width: number
  peek?: number
}) {
  if (left < scrollLeft) {
    return Math.max(0, left - peek)
  }

  if (left + width > scrollLeft + clientWidth) {
    return left + width + peek - clientWidth
  }

  return scrollLeft
}

/**
 * The portrait phone's bar with the 11 Dec layout (`STUDIO_LAYOUT`): every
 * entry of `phoneBarEntries`, scrolling sideways, labels under icons and
 * 44 px (and more) to tap. An edge that has more past it fades, with an
 * arrow, so nothing seems to be missing; the current entry is scrolled into
 * view whenever it changes (from a "Continue", the palette or the address).
 */
function PhoneToolBar({ active, onOpen }: { active: RailEntry; onOpen: (entry: RailEntry) => void }) {
  const scroller = useRef<HTMLDivElement | null>(null)
  const [more, setMore] = useState({ before: false, after: false })
  const entries = phoneBarEntries()
  const firstTool = entries.findIndex((entry) => entry.tool)
  const lastTool = entries.findLastIndex((entry) => entry.tool)
  const lead = entries.slice(0, firstTool)
  const tools = entries.slice(firstTool, lastTool + 1)
  const tail = entries.slice(lastTool + 1)

  const measure = useCallback(() => {
    const box = scroller.current

    if (box) {
      const next = barOverflow(box)
      setMore((last) => (last.before === next.before && last.after === next.after ? last : next))
    }
  }, [])

  useLayoutEffect(() => {
    const box = scroller.current
    const entry = box?.querySelector<HTMLElement>(`[data-rail-entry="${active.id}"]`)

    if (box && entry) {
      box.scrollLeft = scrollToShow({ scrollLeft: box.scrollLeft, clientWidth: box.clientWidth, left: entry.offsetLeft, width: entry.offsetWidth })
    }

    measure()
  }, [active.id, measure])

  useEffect(() => {
    const box = scroller.current

    if (!box || typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [measure])

  function page(direction: 1 | -1) {
    const box = scroller.current
    box?.scrollBy({ left: direction * box.clientWidth * 0.7, behavior: 'smooth' })
  }

  function plain(entry: RailEntry) {
    const Icon = entry.icon
    const current = entry.id === active.id

    return (
      <button
        key={entry.id}
        type="button"
        aria-current={current ? 'true' : undefined}
        data-rail-entry={entry.id}
        onClick={() => onOpen(entry)}
        className={entryClass({ current, side: false, scroll: true })}
      >
        <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': current })} />
        {entry.barLabel ?? entry.label}
      </button>
    )
  }

  // The arrows are for a finger: a keyboard reaches every entry by Tab, and focus scrolls it into view.
  const cue = (side: 'before' | 'after') => (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      data-bar-cue={side}
      onClick={() => page(side === 'before' ? -1 : 1)}
      className={cn(
        'absolute inset-y-0 z-10 flex w-7 items-center text-flv-ink',
        side === 'before'
          ? 'left-0 justify-start bg-gradient-to-r from-flv-paper from-30% to-flv-paper/0'
          : 'right-0 justify-end bg-gradient-to-l from-flv-paper from-30% to-flv-paper/0',
      )}
    >
      {side === 'before' ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
    </button>
  )

  return (
    <nav aria-label="Studio" data-phone-bar className="flex items-stretch gap-1">
      <div className="relative min-w-0 flex-1">
        <div
          ref={scroller}
          onScroll={measure}
          data-bar-scroller
          className="flex snap-x snap-proximity gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {lead.map(plain)}
          <RadioGroup aria-label="Tools" className="flex shrink-0 flex-row gap-1">
            {tools.map((tool) => (
              <ToolRadio key={tool.id} tool={tool} side={false} scroll onOpen={onOpen} />
            ))}
          </RadioGroup>
          {tail.map(plain)}
        </div>
        {more.before ? cue('before') : null}
        {more.after ? cue('after') : null}
      </div>
      <MoreEntries entries={[]} active={active} onOpen={onOpen} narrow />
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
  narrow = false,
}: {
  entries: readonly RailEntry[]
  active: RailEntry
  onOpen: (entry: RailEntry) => void
  /** Beside the scrolling bar: a fixed narrow button at its end, with Search and Feedback alone. */
  narrow?: boolean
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
      className={cn('relative flex', narrow ? 'shrink-0 border-l border-flv-line pl-1' : 'min-w-0 flex-1')}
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
        className={cn(entryClass({ current: current || expanded, side: false }), { 'min-h-14 w-12 flex-none': narrow })}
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
