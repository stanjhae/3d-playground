import { ChevronDown } from 'lucide-react'
import { useId, type ReactNode } from 'react'

import { cn } from '../../lib/cn'
import { colourWords } from '../../lib/colour-words'
import { optionGroupOpen, useOptionGroups } from '../../lib/studio-chrome-prefs'
import { optionGroupHeaderClass } from '../../lib/studio-chrome'

/**
 * A titled group of options that opens and closes (client mockups, 11 Dec:
 * "group options under one button"). The title is a real button with
 * `aria-expanded`; closed, it shows the current choice beside the title, so
 * nothing chosen is hidden. Each tool opens one group by default
 * (`defaultOpen`), so the next step is always in sight. A group opened or
 * closed by hand stays so on this device (`useOptionGroups`).
 *
 * Built on the Layers & history dock's pattern (`create.tsx`): a 44px header
 * bar, a chevron that turns, the options unmounted while closed.
 */
export function OptionGroup({
  id,
  title,
  summary,
  defaultOpen = false,
  divider = true,
  action,
  children,
  className,
}: {
  /** Where the open state is kept, e.g. `text.font`. One per group. */
  id: string
  title: string
  /** The current choice, shown beside the title while closed. */
  summary?: ReactNode
  defaultOpen?: boolean
  /** A line above the group, between it and the one before. */
  divider?: boolean
  /** Something beside the title that is not part of the toggle (an `InfoTip`). */
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  const open = useOptionGroups((state) => optionGroupOpen({ saved: state.saved, id, defaultOpen }))
  const setOpen = useOptionGroups((state) => state.setOpen)
  const bodyId = useId()

  return (
    <section
      data-option-group={id}
      className={cn('flex flex-col', { 'border-t border-flv-line pt-1': divider }, className)}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => setOpen({ id, open: !open })}
          className={optionGroupHeaderClass()}
        >
          <span className="shrink-0">{title}</span>
          {!open && summary !== undefined && summary !== null ? (
            <span className="min-w-0 flex-1 truncate text-right font-normal text-flv-muted" data-option-summary>
              {summary}
            </span>
          ) : (
            <span className="flex-1" />
          )}
          <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', { '-rotate-90': !open })} />
        </button>
        {action}
      </div>
      {open ? (
        <div id={bodyId} className="flex flex-col gap-3 pt-1 pb-2">
          {children}
        </div>
      ) : null}
    </section>
  )
}

/** A colour as a closed group shows it: a dot and its everyday name. */
export function ColourSummary({ color }: { color: string }) {
  const words = colourWords({ color })
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span aria-hidden className="size-4 shrink-0 rounded-full border border-black/15" style={{ backgroundColor: color }} />
      {words ? words[0]!.toUpperCase() + words.slice(1) : color}
    </span>
  )
}
