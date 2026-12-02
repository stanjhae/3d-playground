import {
  Brush,
  Ellipsis,
  ImageUp,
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
 * bottom (studio workspace, 2 Dec): the four tools and More, which holds the
 * rest, so all five fit on a phone with nothing scrolled out of sight.
 */
type RailEntry = {
  id: string
  label: string
  icon: LucideIcon
  step: CreateStepId
  tool?: DesignTool
}

const GARMENT: RailEntry = { id: 'garment', label: 'Garment', icon: Shirt, step: 'select' }
const CLOTH: RailEntry = { id: 'cloth', label: 'Colour', icon: Palette, step: 'color' }
const TOOLS: readonly RailEntry[] = [
  { id: 'draw', label: 'Draw', icon: Brush, step: 'design', tool: 'draw' },
  { id: 'text', label: 'Text', icon: Type, step: 'design', tool: 'text' },
  { id: 'graphics', label: 'Graphics', icon: Shapes, step: 'design', tool: 'graphics' },
  { id: 'upload', label: 'Upload', icon: ImageUp, step: 'design', tool: 'upload' },
]
const PUBLISH: RailEntry = { id: 'publish', label: 'Publish', icon: Send, step: 'share' }

export const RAIL_ENTRIES: readonly RailEntry[] = [GARMENT, CLOTH, ...TOOLS, PUBLISH]

export function activeRailEntry({ step, tool }: { step: CreateStepId; tool: DesignTool }) {
  return RAIL_ENTRIES.find((entry) => entry.step === step && (entry.tool === undefined || entry.tool === tool)) ?? GARMENT
}

const entryClass = ({ current, side }: { current: boolean; side: boolean }) =>
  cn(
    'flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl font-body text-[11px] leading-none transition-colors',
    side ? 'min-h-14 w-full' : 'min-h-12 min-w-0 flex-1 px-1',
    {
      'bg-flv-soft font-medium text-flv-ink': current,
      'text-flv-muted hover:bg-flv-soft hover:text-flv-ink': !current,
    },
  )

export function StudioRail({ variant }: { variant: 'side' | 'bar' }) {
  const createStep = useEditorStore((state) => state.createStep)
  const designTool = useEditorStore((state) => state.designTool)
  const setCreateStep = useEditorStore((state) => state.setCreateStep)
  const setDesignTool = useEditorStore((state) => state.setDesignTool)
  const panelOpen = useStudioMode((state) => state.panelOpen)
  const setPanelOpen = useStudioMode((state) => state.setPanelOpen)
  const active = activeRailEntry({ step: createStep, tool: designTool })
  const side = variant === 'side'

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
        data-tip={entry.label}
        data-rail-entry={entry.id}
        onClick={() => open(entry)}
        className={entryClass({ current, side })}
      >
        <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': current })} />
        {entry.label}
      </button>
    )
  }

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
      {side ? plain(CLOTH) : null}
      <RadioGroup
        aria-label="Tools"
        data-hint-anchor="precise"
        className={cn('flex gap-1', side ? 'flex-col border-y border-flv-line py-1' : 'min-w-0 flex-[4] flex-row')}
      >
        {TOOLS.map((tool) => {
          const checked = createStep === 'design' && designTool === tool.tool
          const Icon = tool.icon

          return (
            <button
              key={tool.id}
              type="button"
              role="radio"
              aria-checked={checked}
              data-tip={tool.label}
              data-rail-entry={tool.id}
              data-hint-anchor={tool.id === 'draw' ? 'drawing' : undefined}
              onClick={() => open(tool)}
              className={entryClass({ current: checked, side })}
            >
              <Icon aria-hidden className={cn('size-5', { 'text-flv-accent': checked })} />
              {tool.label}
            </button>
          )
        })}
      </RadioGroup>
      {side ? plain(PUBLISH) : <MoreEntries entries={[GARMENT, CLOTH, PUBLISH]} active={active} onOpen={open} />}
      {side ? <MoodBoardToggle className={entryClass({ current: false, side })} /> : null}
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
 * More, on the phone's bottom bar: Garment, Colour and Publish, and on a
 * phone the command search the header has no room for. A disclosure, so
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
        <MoodBoardToggle className={rowClass(false)} row onDone={() => setExpanded(false)} />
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
