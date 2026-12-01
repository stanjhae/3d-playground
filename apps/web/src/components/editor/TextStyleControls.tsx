import { useEffect, useState } from 'react'

import { TEXT_OUTLINE_WIDTH, TEXT_TRACKING } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { INK_COLORS } from '../../lib/paint-colors'
import { chromeTextClass } from '../../lib/studio-chrome'
import { Swatch } from '../ui/Swatch'
import { ProColour } from './ProColour'

/**
 * A slider that shows its value as it moves and commits once, when let go
 * (pointer, key or leaving it), so a drag is one undo step.
 */
function CommitSlider({
  label,
  name,
  value,
  min,
  max,
  step,
  shown,
  disabled,
  onCommit,
}: {
  label: string
  name: string
  value: number
  min: number
  max: number
  step: number
  shown: (value: number) => string
  disabled: boolean
  onCommit: ({ value }: { value: number }) => void
}) {
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  function commit({ next }: { next: number }) {
    const rounded = Math.round(next * 1000) / 1000

    if (rounded !== value) {
      onCommit({ value: rounded })
    }
  }

  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between font-body text-xs font-medium text-flv-ink">
        {label}
        <span className="font-normal text-flv-muted">{shown(draft)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={`${label} of ${name}`}
        className="accent-[var(--color-flv-accent)]"
        value={draft}
        onChange={(event) => setDraft(Number(event.target.value))}
        onPointerUp={(event) => commit({ next: Number(event.currentTarget.value) })}
        onKeyUp={(event) => commit({ next: Number(event.currentTarget.value) })}
        onBlur={(event) => commit({ next: Number(event.currentTarget.value) })}
      />
    </label>
  )
}

/**
 * Letter spacing and an outline for a word (1 Dec): the type controls a
 * fashion designer reaches for after font, size and colour.
 */
export function TextStyleControls({
  name,
  tracking,
  outline,
  disabled,
  onCommit,
}: {
  name: string
  tracking: number
  outline: { color: string; width: number } | null
  disabled: boolean
  onCommit: ({ patch }: { patch: { tracking?: number; outline?: { color: string; width: number } | null } }) => void
}) {
  const defaultOutline = { color: INK_COLORS[0]?.value ?? '#1a1c22', width: 0.06 }

  return (
    <div className="flex flex-col gap-3 border-t border-flv-line pt-3">
      <CommitSlider
        label="Letter spacing"
        name={name}
        value={tracking}
        min={TEXT_TRACKING.min}
        max={TEXT_TRACKING.max}
        step={0.01}
        disabled={disabled}
        shown={(value) => (Math.round(value * 100) === 0 ? 'Even' : `${Math.round(value * 100) > 0 ? '+' : ''}${Math.round(value * 100)}%`)}
        onCommit={({ value }) => onCommit({ patch: { tracking: value } })}
      />

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-body text-xs font-medium text-flv-ink">Outline</span>
          <button
            type="button"
            role="switch"
            aria-checked={outline !== null}
            aria-label={`Outline on ${name}`}
            disabled={disabled}
            onClick={() => onCommit({ patch: { outline: outline ? null : defaultOutline } })}
            className={cn(
              'min-h-9 rounded-full border px-3 disabled:opacity-50',
              chromeTextClass(),
              outline ? 'border-flv-accent text-flv-accent' : 'border-flv-line text-flv-muted hover:text-flv-ink',
            )}
          >
            {outline ? 'On' : 'Off'}
          </button>
        </div>
        {outline ? (
          <>
            <CommitSlider
              label="Outline width"
              name={name}
              value={outline.width}
              min={TEXT_OUTLINE_WIDTH.min}
              max={TEXT_OUTLINE_WIDTH.max}
              step={0.01}
              disabled={disabled}
              shown={(value) => `${Math.round(value * 100)}%`}
              onCommit={({ value }) => onCommit({ patch: { outline: { ...outline, width: value } } })}
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Outline colour of ${name}`}>
              {INK_COLORS.map((ink) => (
                <Swatch
                  key={ink.id}
                  name={`Outline ${ink.name}`}
                  color={ink.value}
                  selected={outline.color.toLowerCase() === ink.value.toLowerCase()}
                  className="size-9"
                  disabled={disabled}
                  onClick={() => onCommit({ patch: { outline: { ...outline, color: ink.value } } })}
                />
              ))}
            </div>
            <ProColour
              label="Outline colour"
              value={outline.color}
              onChange={({ color }) => onCommit({ patch: { outline: { ...outline, color } } })}
            />
          </>
        ) : null}
      </div>
    </div>
  )
}
