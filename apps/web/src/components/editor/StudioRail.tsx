import {
  Brush,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Ellipsis,
  Grid2x2,
  ImageUp,
  MessageSquare,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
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
import {
  type StudioEntry,
  type StudioEntryFlags,
  type StudioEntryId,
  activeEntry,
  entryAccessibleName,
  isStudioEntryId,
  studioEntry,
} from '../../lib/studio-entries'
import { MOOD_BOARD, STUDIO_LAYOUT } from '../../lib/studio-flags'
import { FEEDBACK_COPY } from '../feedback/app-feedback'
import { feedbackAvailable, openFeedback } from '../feedback/feedback-entry'
import { designOrder } from '../../lib/studio-hints'
import { useStudioMode } from '../../lib/studio-mode'
import { RadioGroup } from '../ui/RadioGroup'
import { useCommandPalette } from './CommandPalette'

/**
 * One place for everything the studio does (studio redesign, 1 Dec): the
 * garment, its cloth, each design tool and publishing. Each entry opens its
 * panel beside the garment; nothing has to be done in order. The old steps
 * still name the panel in the address (`?step=`), so links and bookmarks
 * keep working. The design tools stay one radio group ("Tools"), so the
 * arrow keys move between them as before. At lg, Hide panel folds the panel
 * away and gives the garment the room. Below lg, with the 11 Dec layout
 * (`STUDIO_LAYOUT`), the bar holds every entry in the same order and
 * scrolls sideways (`PhoneToolBar`); "lg" for the studio starts at 768 px
 * (`studioWideQuery`).
 *
 * The entries and their order are the step bar's one list
 * (`studio-entries.ts`, client review 17 Dec): this file adds icons and
 * draws it. Advanced entries are drawn in the soft orange with an asterisk.
 */
export type RailEntry = StudioEntry & { icon: LucideIcon }

const ICONS: Readonly<Record<StudioEntryId, LucideIcon>> = {
  garment: Shirt,
  cloth: Palette,
  patterns: Grid2x2,
  draw: Brush,
  text: Type,
  graphics: Shapes,
  upload: ImageUp,
  sketch: PenLine,
  sewing: Disc3,
  publish: Send,
}

const withIcon = (entry: StudioEntry): RailEntry => ({ ...entry, icon: ICONS[entry.id] })

/**
 * The shown entries in the order a design is made (`designOrder`, which reads
 * `STUDIO_ENTRIES`): the one list the side rail, the phone bar and Next all
 * follow, so Next never appears to go back or skip one (client, 19 Dec).
 */
function orderedEntries({ flags }: { flags?: StudioEntryFlags } = {}): readonly RailEntry[] {
  return designOrder({ flags }).map((id) => withIcon(studioEntry({ id })))
}

/** Every entry this build shows. The desktop rail draws them all. */
export const RAIL_ENTRIES: readonly RailEntry[] = orderedEntries()

const GARMENT = RAIL_ENTRIES.find((entry) => entry.id === 'garment')!
const PUBLISH = RAIL_ENTRIES.find((entry) => entry.id === 'publish')!
const TOOLS = RAIL_ENTRIES.filter((entry) => entry.tool)

/**
 * With the 11 Dec layout off only: the old phone bar (Colour, four tools
 * and More, which holds the rest).
 */
const BAR_TOOLS: readonly RailEntry[] = TOOLS.filter((entry) => !entry.advanced && entry.id !== 'patterns')
const BAR_MORE: readonly RailEntry[] = [GARMENT, ...TOOLS.filter((entry) => !BAR_TOOLS.includes(entry)), PUBLISH]

/**
 * The portrait phone's bar (`STUDIO_LAYOUT`): every entry, in the same order
 * as the rail and Next, scrolling sideways. More keeps only Search and
 * Feedback. `flags` are for tests; the studio passes none.
 */
export function phoneBarEntries({ flags }: { flags?: StudioEntryFlags } = {}): readonly RailEntry[] {
  return orderedEntries({ flags })
}

/**
 * Opens an entry's panel, as a press on it in the rail or the bar does; the
 * guided first run's Next (`NextToolButton`) opens the next one the same way.
 */
export function openRailEntry({ id }: { id: string }) {
  const entry = isStudioEntryId(id) ? studioEntry({ id }) : undefined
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

export function activeRailEntry({ step, tool }: { step: CreateStepId; tool: DesignTool }): RailEntry {
  return withIcon(activeEntry({ step, tool }))
}

const entryClass = ({ current, side, advanced = false, scroll = false }: { current: boolean; side: boolean; advanced?: boolean; scroll?: boolean }) =>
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
          'text-flv-muted hover:bg-flv-soft hover:text-flv-ink': !current && !advanced,
          'text-flv-flare-ink hover:bg-flv-soft': !current && advanced,
        }
      : {
          'bg-flv-soft font-medium text-flv-ink': current,
          'text-flv-muted hover:bg-flv-soft hover:text-flv-ink': !current && !advanced,
          // The soft orange is 3.1:1 on paper: fine for the icon, too light
          // for 11px words, so an advanced label takes the darker flare ink (5:1).
          'text-flv-flare-ink hover:bg-flv-soft': !current && advanced,
        },
  )

/** An entry's words: an advanced one ends in an asterisk, and says "advanced" to a screen reader. */
function EntryLabel({ entry, short }: { entry: RailEntry; short: boolean }) {
  const words = short ? (entry.barLabel ?? entry.label) : entry.label

  if (!entry.advanced) {
    return <>{words}</>
  }

  return (
    <span data-advanced-entry>
      {words}
      <span aria-hidden>*</span>
      <span className="sr-only">, advanced</span>
    </span>
  )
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
        key={entry.id}
        type="button"
        aria-current={current ? 'true' : undefined}
        data-tip={entry.tip ?? entry.label}
        data-rail-entry={entry.id}
        onClick={() => open(entry)}
        className={entryClass({ current, side, advanced: entry.advanced })}
      >
        <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': current, 'text-flv-flare': !current && entry.advanced })} />
        <EntryLabel entry={entry} short={!side} />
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
      {RAIL_ENTRIES.filter((entry) => !entry.tool && entry.step === 'color').map(plain)}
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

/** One design tool in the rail or the bar: the tools share one radio group. */
function ToolRadio({ tool, side, scroll = false, onOpen }: { tool: RailEntry; side: boolean; scroll?: boolean; onOpen: (entry: RailEntry) => void }) {
  const createStep = useEditorStore((state) => state.createStep)
  const designTool = useEditorStore((state) => state.designTool)
  const checked = createStep === 'design' && designTool === tool.tool
  const Icon = tool.icon

  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      // The bar's short word starts the full name ("Sewing" of "Sewing pattern & pockets"), so speech still finds it.
      aria-label={tool.advanced || (scroll && tool.barLabel) ? entryAccessibleName({ entry: tool }) : undefined}
      data-tip={tool.tip ?? tool.label}
      data-rail-entry={tool.id}
      data-advanced={tool.advanced ? 'true' : undefined}
      onClick={() => onOpen(tool)}
      className={entryClass({ current: checked, side, advanced: tool.advanced, scroll })}
    >
      <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': checked, 'text-flv-flare': !checked && tool.advanced })} />
      <EntryLabel entry={tool} short={scroll || !side} />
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
        className={entryClass({ current, side: false, scroll: true, advanced: entry.advanced })}
      >
        <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': current, 'text-flv-flare': !current && entry.advanced })} />
        <EntryLabel entry={entry} short />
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
              <Icon aria-hidden className={cn('size-5', on ? 'text-flv-accent' : entry.advanced ? 'text-flv-flare' : 'text-flv-muted')} />
              <EntryLabel entry={entry} short={false} />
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
