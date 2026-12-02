import { useEffect, useState } from 'react'

import { cn } from '../../lib/cn'
import { INK_COLORS } from '../../lib/paint-colors'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { canRecolor, loadSvgText, normalizeRecolor, svgColours } from '../../lib/svg-recolor'
import { Swatch } from '../ui/Swatch'
import { ProColour } from './ProColour'

/** The colours a library SVG paints with, once its text has loaded; null until then. */
function useSvgColours({ src }: { src: string }) {
  const [found, setFound] = useState<{ src: string; colours: string[] } | null>(null)

  useEffect(() => {
    let current = true

    void loadSvgText({ src }).then((text) => {
      if (current) {
        setFound({ src, colours: text ? svgColours({ svg: text }) : [] })
      }
    })

    return () => {
      current = false
    }
  }, [src])

  return found?.src === src ? found.colours : null
}

/** A colour's studio name when it is one of the inks; screen readers never hear hex. */
function inkName({ color }: { color: string }) {
  return INK_COLORS.find((ink) => ink.value.toLowerCase() === color.toLowerCase())?.name ?? null
}

/**
 * Recolour a library graphic (2 Dec), as Kittl and Canva do: one swatch per
 * colour the SVG paints with; pick one, then an ink or any colour to draw it
 * in. Each swap is one undo step and saved with the design. Uploaded
 * images have no named colours, so they keep Colour strength only.
 */
export function GraphicRecolour({
  name,
  src,
  recolor,
  disabled,
  onCommit,
}: {
  name: string
  src: string
  recolor: Readonly<Record<string, string>> | undefined
  disabled: boolean
  onCommit: ({ recolor }: { recolor: Record<string, string> | null }) => void
}) {
  const colours = useSvgColours({ src })
  const [picked, setPicked] = useState<string | null>(null)

  if (!canRecolor({ src }) || !colours || colours.length === 0) {
    return null
  }

  const active = picked && colours.includes(picked) ? picked : colours[0]!
  const activeIndex = colours.indexOf(active)
  const shownOf = (original: string) => recolor?.[original] ?? original
  const swapped = Boolean(recolor && Object.keys(recolor).length)

  function swap({ to }: { to: string }) {
    onCommit({ recolor: normalizeRecolor({ recolor: { ...recolor, [active]: to } }) })
  }

  return (
    <div className="flex flex-col gap-2 border-t border-flv-line pt-3" data-testid="graphic-recolour">
      <span className="font-body text-xs font-medium text-flv-ink">Colours</span>
      <div role="group" aria-label={`Colours of ${name}`} className="flex flex-wrap gap-1.5">
        {colours.map((original, index) => {
          const shown = shownOf(original)
          const label = `Colour ${index + 1}${inkName({ color: shown }) ? `, ${inkName({ color: shown })}` : ''}`

          return (
            <Swatch
              key={original}
              name={label}
              color={shown}
              selected={original === active}
              className="size-9"
              disabled={disabled}
              data-original-colour={original}
              onClick={() => setPicked(original)}
            />
          )
        })}
      </div>
      <div role="group" aria-label={`New colour for colour ${activeIndex + 1}`} className="flex flex-col gap-2">
        <span className={chromeMutedClass()}>Colour {activeIndex + 1} becomes</span>
        <div className="flex flex-wrap gap-1.5">
          {INK_COLORS.map((ink) => (
            <Swatch
              key={ink.id}
              name={ink.name}
              color={ink.value}
              className="size-8"
              disabled={disabled}
              selected={shownOf(active).toLowerCase() === ink.value.toLowerCase()}
              onClick={() => swap({ to: ink.value })}
            />
          ))}
        </div>
        {disabled ? null : (
          <ProColour label={`Colour ${activeIndex + 1}`} value={shownOf(active)} onChange={({ color }) => swap({ to: color })} />
        )}
      </div>
      <button
        type="button"
        disabled={disabled || !swapped}
        onClick={() => onCommit({ recolor: null })}
        className={cn('min-h-11 border border-flv-line px-3 text-flv-muted hover:text-flv-accent disabled:opacity-50', chromeTextClass())}
      >
        Original colours
      </button>
    </div>
  )
}
