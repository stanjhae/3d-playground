import { DETAIL_LABELS, SURFACE_CHOICES, type SurfaceChoice } from '../../lib/fabric-detail'
import { useEditorStore } from '../../lib/editor-store'
import { HOUSE_COPY } from '../../lib/house-copy'
import { cn } from '../../lib/cn'
import { choiceClass, chromeKickerClass } from '../../lib/studio-chrome'
import { ClothSwatch } from './ClothSwatch'

function surfaceLabel({ surface }: { surface: SurfaceChoice }) {
  if (surface === 'preset') {
    return 'Fabric’s own'
  }

  if (surface === 'none') {
    return 'None'
  }

  return DETAIL_LABELS[surface]
}

/**
 * The relief of the cloth: each fabric's own (twill on denim, knit on
 * jersey), another one, or none; on a plain garment, its knit or another. A view setting: it is not saved with the
 * design, so it needs no document change.
 */
export function SurfaceChooser({ onPicked }: { onPicked?: () => void }) {
  const surface = useEditorStore((state) => state.surface)
  const setSurface = useEditorStore((state) => state.setSurface)
  const tint = useEditorStore((state) => state.overrides.find((entry) => entry.meshName === 'body')?.color ?? '#f3efe6')
  // "Fabric's own" is drawn as the fabric it belongs to.
  const fabricId = useEditorStore((state) => state.baseFabricId) ?? 'cotton'

  return (
    <div role="group" aria-labelledby="surface-chooser-label" aria-describedby="surface-chooser-hint" className="flex flex-col gap-2 border-t border-flv-line pt-4">
      <p id="surface-chooser-label" className={chromeKickerClass()}>
        {HOUSE_COPY.surface}
      </p>
      <p id="surface-chooser-hint" className="font-body text-xs text-flv-muted">
        {HOUSE_COPY.surfaceHint}
      </p>
      <div className="grid grid-cols-2 gap-1.5">
        {SURFACE_CHOICES.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={surface === choice}
            onClick={() => {
              setSurface({ surface: choice })
              onPicked?.()
            }}
            className={cn(choiceClass({ selected: surface === choice, shape: 'tile', padded: false }), 'relative flex flex-col gap-1.5 p-1.5 text-left')}
          >
            <ClothSwatch id={choice === 'preset' ? fabricId : `surface-${choice}`} color={tint} className="h-16 w-full" />
            <span className="px-0.5">{surfaceLabel({ surface: choice })}</span>
            {surface === choice ? <span aria-hidden className="absolute right-2 bottom-1.5 text-flv-accent">✓</span> : null}
          </button>
        ))}
      </div>
    </div>
  )
}
