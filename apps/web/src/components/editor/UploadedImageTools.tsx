import { useState } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'
import { CircleCheck, TriangleAlert, WandSparkles } from 'lucide-react'

import { cn } from '../../lib/cn'
import type { GraphicLayer } from '../../lib/design-document'
import { activeTemplate, uploadedAssetOf, useEditorStore } from '../../lib/editor-store'
import { useNaturalSizes } from '../../lib/image-size'
import { panelPrintSize, printResolution, printWarning } from '../../lib/print-resolution'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'

// The pixel work and its slider load only when someone opens the tool.
const RemoveBackground = retryableLazy(() => import('./RemoveBackground'))

/**
 * What the inspector adds for an uploaded image: whether it prints sharp at
 * the size it is placed (Printful-style), and removing a plain background.
 * Library graphics are vectors drawn at any size, so they get neither.
 */
export function UploadedImageTools({
  layer,
  name,
  locked,
}: {
  /** The selected image, with the inspector's live pose. */
  layer: GraphicLayer
  name: string
  locked: boolean
}) {
  const assetId = useEditorStore((state) => (state.revision >= 0 ? uploadedAssetOf({ layerId: layer.id }) : null))
  const sizes = useNaturalSizes({ srcs: assetId && layer.src ? [layer.src] : [] })
  const pixels = sizes[layer.src]
  const [removing, setRemoving] = useState(false)

  if (!assetId) {
    return null
  }

  const resolution = pixels
    ? printResolution({
        layer,
        pixels,
        panelSize: panelPrintSize({ template: activeTemplate(), panel: layer.panel, panelAspect: layer.surface?.panelAspect }),
      })
    : null
  const warning = resolution ? printWarning({ resolution }) : null
  const estimate = resolution && !resolution.measured ? ' (estimated)' : ''

  return (
    <div className="flex flex-col gap-2 border-t border-flv-line pt-3">
      {resolution ? (
        warning ? (
          <div role="note" aria-label="Print quality" data-testid="print-quality" data-quality={resolution.quality} className="flex items-start gap-2 rounded-lg border border-flv-accent/40 bg-flv-accent/5 p-2">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-flv-accent" />
            <div className="flex flex-col gap-0.5">
              <p className="font-body text-sm font-medium text-flv-ink">{warning.title}</p>
              <p className={chromeMutedClass()}>
                {warning.detail}
                {estimate ? ` Panel size${estimate}.` : ''}
              </p>
            </div>
          </div>
        ) : (
          <p role="note" aria-label="Print quality" data-testid="print-quality" data-quality="sharp" className={cn(chromeMutedClass(), 'flex items-center gap-1.5')}>
            <CircleCheck aria-hidden className="size-3.5 shrink-0" />
            Prints sharp at this size: about {resolution.dpi} pixels per inch{estimate}.
          </p>
        )
      ) : null}
      {removing ? (
        <ToolSuspense fallback={<p className={chromeMutedClass()}>Loading…</p>}>
          <RemoveBackground layerId={layer.id} src={layer.src} name={name} onClose={() => setRemoving(false)} />
        </ToolSuspense>
      ) : (
        <button
          type="button"
          disabled={locked || !layer.src}
          aria-label={`Remove background of ${name}`}
          onClick={() => setRemoving(true)}
          className={cn('flex min-h-11 items-center justify-center gap-2 border border-flv-line px-3 text-flv-muted hover:text-flv-accent disabled:opacity-50', chromeTextClass())}
        >
          <WandSparkles aria-hidden className="size-4" />
          Remove background
        </button>
      )}
    </div>
  )
}
