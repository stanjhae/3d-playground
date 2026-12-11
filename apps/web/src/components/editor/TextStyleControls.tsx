import { TEXT_OUTLINE_WIDTH, TEXT_TRACKING } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { INK_COLORS } from '../../lib/paint-colors'
import { chromeTextClass } from '../../lib/studio-chrome'
import { CommitSlider } from './CommitSlider'
import { ColourChoice } from './ColourChoice'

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
        ariaLabel={`Letter spacing of ${name}`}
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
              outline ? 'border-flv-ink bg-flv-ink text-white' : 'border-flv-line text-flv-muted hover:text-flv-ink',
            )}
          >
            {outline ? 'On' : 'Off'}
          </button>
        </div>
        {outline ? (
          <>
            <CommitSlider
              label="Outline width"
              ariaLabel={`Outline width of ${name}`}
              value={outline.width}
              min={TEXT_OUTLINE_WIDTH.min}
              max={TEXT_OUTLINE_WIDTH.max}
              step={0.01}
              disabled={disabled}
              shown={(value) => `${Math.round(value * 100)}%`}
              onCommit={({ value }) => onCommit({ patch: { outline: { ...outline, width: value } } })}
            />
            <ColourChoice
              label={`Outline colour of ${name}`}
              value={outline.color}
              disabled={disabled}
              presetName={({ preset }) => `Outline ${preset.name}`}
              onChange={({ color }) => onCommit({ patch: { outline: { ...outline, color } } })}
            />
          </>
        ) : null}
      </div>
    </div>
  )
}
