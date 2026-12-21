import { cn } from '../../lib/cn'
import { TYPE_SIZES } from '../../lib/paint-colors'
import { choiceClass } from '../../lib/studio-chrome'

/** The named sizes for words: the next one's, or the picked one's. */
export function TextSizes({ scale, onPick }: { scale: number; onPick: ({ scale }: { scale: number }) => void }) {
  return (
    <div role="group" aria-label="Text size" className="flex flex-wrap gap-2">
      {TYPE_SIZES.map((size) => (
        <button
          key={size.id}
          type="button"
          aria-pressed={scale === size.scale}
          onClick={() => onPick({ scale: size.scale })}
          className={cn(choiceClass({ selected: scale === size.scale, padded: false }), 'flex-1 px-1')}
        >
          {size.label}
        </button>
      ))}
    </div>
  )
}
