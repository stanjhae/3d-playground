import { trackBackdropPicked } from '../../lib/assumption-events'
import { backgroundCss, STAGE_BACKGROUNDS, stageBackground } from '../../lib/backgrounds'
import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { choiceClass, chromeMutedClass } from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'

/** "The stage's background", spoken and shown above the choices. */
export const BACKGROUND_NOTE = 'Behind your garment on the stage, in your published pictures and on its share page.'

/**
 * The one Background choice (client clip 14, 11 Dec): Black, White, Grey,
 * Forest, Beach. A choice changes the stage at once and is saved with the
 * design (`CanonicalDocument.background`); the share page and the Virtual
 * shoot show the same one. Each is a radio with a small picture of itself
 * and its name, so it reads without the colour.
 */
export function BackgroundChoice({ className }: { className?: string }) {
  const background = useEditorStore((state) => state.background)
  const setBackground = useEditorStore((state) => state.setBackground)

  return (
    <div className={cn('flex flex-col gap-2', className)} data-background-choice>
      <p className={chromeMutedClass()}>{BACKGROUND_NOTE}</p>
      <RadioGroup className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-3" aria-label="Background">
        {STAGE_BACKGROUNDS.map((entry) => {
          const on = background === entry.id
          return (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-testid={`background-${entry.id}`}
              onClick={() => {
                if (on) return
                setBackground({ background: entry.id })
                // Usage event (Phase 7, docs/analytics.md): which backgrounds get picked.
                trackBackdropPicked({ backdrop: entry.id })
              }}
              className={cn(choiceClass({ selected: on, shape: 'tile', padded: false }), 'flex flex-col items-stretch gap-1 px-1.5 py-1.5')}
            >
              <span aria-hidden className="block h-9 rounded-md border border-black/10" style={{ background: backgroundCss({ id: entry.id }) }} />
              <span className="text-center text-xs">{entry.label}</span>
            </button>
          )
        })}
      </RadioGroup>
    </div>
  )
}

/** The chosen background's name, for a closed group's summary. */
export function backgroundSummary({ id }: { id: string }) {
  return stageBackground({ id }).label
}
