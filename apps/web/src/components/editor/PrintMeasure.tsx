import { useEffect, useId, useState, type KeyboardEvent } from 'react'

import { cn } from '../../lib/cn'
import type { LayerPatch } from '../../lib/design-commands'
import { activeTemplate } from '../../lib/editor-store'
import type { PlaceableLayer } from '../../lib/layer-hit'
import { clampLayerScale } from '../../lib/layer-scale'
import { panelPrintSize, printPlacement, type PrintPlacement } from '../../lib/print-resolution'
import { formatLength, parseLength, usePrintUnit, type PrintUnit } from '../../lib/print-units'
import { chromeMutedClass } from '../../lib/studio-chrome'
import { roundPlacement } from '../../lib/transform-fields'

/**
 * Real sizes beside the studio's shares of the side (expert audit P1-4): a
 * placement print is specced as "28 cm wide, 7.5 cm below the top,
 * centred", never as "% of the side". The panel's size comes from the
 * template (`panelPrintSize`); where it is only estimated, the sizes say
 * "about". Display, plus a typed width that resizes as the Size field does.
 */

/** cm or in, one setting for the whole studio (`print-units.ts`). */
export function PrintUnitToggle({ className }: { className?: string }) {
  const unit = usePrintUnit((state) => state.unit)
  const setUnit = usePrintUnit((state) => state.setUnit)

  return (
    <span role="group" aria-label="Units" className={cn('inline-flex shrink-0 border border-flv-line', className)}>
      {(['cm', 'in'] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={unit === option}
          onClick={() => setUnit({ unit: option })}
          className={cn(
            'min-h-7 px-2 font-body text-xs',
            unit === option ? 'bg-flv-ink text-white' : 'bg-white text-flv-muted hover:text-flv-accent',
          )}
        >
          {/* The name keeps the visible "cm" / "in" so voice control finds it (WCAG 2.5.3). */}
          {option}
          <span className="sr-only"> ({option === 'cm' ? 'centimetres' : 'inches'})</span>
        </button>
      ))}
    </span>
  )
}

/** The selected print's size and place on its side, in the studio's unit. */
export function usePrintPlacement({ layer }: { layer: PlaceableLayer }): PrintPlacement {
  return printPlacement({
    layer,
    panelSize: panelPrintSize({ template: activeTemplate(), panel: layer.panel, panelAspect: layer.kind === 'pattern' ? undefined : layer.surface?.panelAspect }),
  })
}

/** Size and stretch scaled together so the print is `widthCm` wide; null when it already is. */
export function patchForWidth({ layer, placement, widthCm }: { layer: PlaceableLayer; placement: PrintPlacement; widthCm: number }) {
  const scale = clampLayerScale(roundPlacement({ value: (layer.scale * widthCm) / Math.max(0.01, placement.widthCm) }), { kind: layer.kind })
  const factor = scale / layer.scale

  if (scale === layer.scale) {
    return null
  }

  const patch: LayerPatch = { scale }

  if (layer.kind !== 'pattern' && layer.scaleY !== undefined) {
    patch.scaleY = clampLayerScale(roundPlacement({ value: layer.scaleY * factor }), { kind: layer.kind })
  }

  return patch
}

function WidthField({ placement, unit, onWidth }: { placement: PrintPlacement; unit: PrintUnit; onWidth: ({ widthCm }: { widthCm: number }) => boolean }) {
  const shown = formatLength({ cm: placement.widthCm, unit }).replace(` ${unit}`, '')
  const [text, setText] = useState(shown)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()

  useEffect(() => {
    setText(shown)
    setError(null)
  }, [shown])

  function commit() {
    if (text.trim() === shown) {
      return
    }

    const widthCm = parseLength({ text, unit })

    if (widthCm === null) {
      setError(`Type a width in ${unit}.`)
      return
    }

    setError(null)

    if (!onWidth({ widthCm })) {
      setText(shown)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setText(shown)
      setError(null)
    }
  }

  return (
    <>
      <input
        type="text"
        inputMode="decimal"
        aria-label={`Print width, ${unit === 'cm' ? 'centimetres' : 'inches'}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className={cn('min-h-7 w-14 border bg-white px-1.5 text-right font-body text-xs text-flv-ink', error ? 'border-flv-accent' : 'border-flv-line')}
      />
      {error ? (
        <span id={errorId} role="alert" className="basis-full font-body text-xs text-flv-accent">
          {error}
        </span>
      ) : null}
    </>
  )
}

/**
 * "On the cloth: W [28.0] × H 21.0 cm", the width typed to resize. Past
 * the size range the print stops at its largest or smallest, and the
 * readout shows where it stopped.
 */
export function PrintSize({ layer, onCommit }: { layer: PlaceableLayer; onCommit: ({ patch }: { patch: LayerPatch }) => void }) {
  const unit = usePrintUnit((state) => state.unit)
  const placement = usePrintPlacement({ layer })

  return (
    <div data-testid="print-size" data-width-cm={placement.widthCm.toFixed(1)} className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      <span className={chromeMutedClass()}>On the cloth{placement.measured ? '' : ', about'}: W</span>
      <WidthField
        placement={placement}
        unit={unit}
        onWidth={({ widthCm }) => {
          const patch = patchForWidth({ layer, placement, widthCm })

          if (patch) {
            onCommit({ patch })
          }

          return patch !== null
        }}
      />
      <span className={chromeMutedClass()}>× H {formatLength({ cm: placement.heightCm, unit })}</span>
      <PrintUnitToggle className="ml-auto" />
    </div>
  )
}

/** "Top edge 7.5 cm below the side's top · centred": where the print sits, from the side's top and centre line. */
export function PrintPosition({ layer }: { layer: PlaceableLayer }) {
  const unit = usePrintUnit((state) => state.unit)
  const placement = usePrintPlacement({ layer })
  const across = Math.abs(placement.fromCentreCm) < 0.05
    ? 'centred on the side’s centre line'
    : `centre ${formatLength({ cm: Math.abs(placement.fromCentreCm), unit })} ${placement.fromCentreCm > 0 ? 'right' : 'left'} of the side’s centre line`
  const down = placement.belowTopCm >= 0
    ? `top edge ${formatLength({ cm: placement.belowTopCm, unit })} below the top of the side`
    : `top edge ${formatLength({ cm: -placement.belowTopCm, unit })} above the top of the side`

  return (
    <p data-testid="print-position" data-below-top-cm={placement.belowTopCm.toFixed(1)} data-from-centre-cm={placement.fromCentreCm.toFixed(1)} className={chromeMutedClass()}>
      On the cloth{placement.measured ? '' : ', about'}: {down}; {across}, as you look at it.
    </p>
  )
}
