import { useEffect, useState } from 'react'

/**
 * A slider that shows its value as it moves and commits once, when let go
 * (pointer, key or leaving it), so a drag is one undo step.
 */
export function CommitSlider({
  label,
  ariaLabel,
  value,
  min,
  max,
  step,
  shown,
  disabled = false,
  onCommit,
}: {
  label: string
  /** The slider's accessible name, e.g. "Letter spacing of HELLO". */
  ariaLabel: string
  value: number
  min: number
  max: number
  step: number
  shown: (value: number) => string
  disabled?: boolean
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
        aria-label={ariaLabel}
        aria-valuetext={shown(draft)}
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
