import {
  Brush,
  ImageUp,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Shapes,
  Shirt,
  Type,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '../../lib/cn'
import type { CreateStepId } from '../../lib/create-steps'
import { type DesignTool, useEditorStore } from '../../lib/editor-store'
import { useStudioMode } from '../../lib/studio-mode'
import { RadioGroup } from '../ui/RadioGroup'

/**
 * One place for everything the studio does (studio redesign, 1 Dec): the
 * garment, its cloth, each design tool and publishing. Each entry opens its
 * panel beside the garment; nothing has to be done in order. The old steps
 * still name the panel in the address (`?step=`), so links and bookmarks
 * keep working. The four design tools stay one radio group ("Tools"), so
 * the arrow keys move between them as before. At lg, Hide panel folds the
 * panel away and gives the garment the room.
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
    side ? 'min-h-14 w-full' : 'min-h-12 min-w-16 px-2',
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
          : '-mx-1 flex gap-1 overflow-x-auto px-1 pb-1',
      )}
    >
      {plain(GARMENT)}
      {plain(CLOTH)}
      <RadioGroup
        aria-label="Tools"
        data-hint-anchor="precise"
        className={cn('flex gap-1', side ? 'flex-col border-y border-flv-line py-1' : 'flex-row')}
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
      {plain(PUBLISH)}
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
