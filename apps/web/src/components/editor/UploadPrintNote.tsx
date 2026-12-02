import { TriangleAlert } from 'lucide-react'

import type { GraphicLayer } from '../../lib/design-document'
import { activeTemplate, uploadedAssetOf, useEditorStore } from '../../lib/editor-store'
import { useNaturalSizes } from '../../lib/image-size'
import { panelPrintSize, printResolution } from '../../lib/print-resolution'

/**
 * A gentle note by Publish when an uploaded image is placed larger than its
 * pixels print sharp. It doesn't block publishing: the design still looks
 * right on screen, and the person may be fine with a softer print.
 */
export function UploadPrintNote() {
  const layers = useEditorStore((state) => state.document.layers)
  const revision = useEditorStore((state) => state.revision)
  const uploads = layers.filter(
    (layer): layer is GraphicLayer =>
      layer.kind === 'graphic' && layer.visible && Boolean(layer.src) && revision >= 0 && uploadedAssetOf({ layerId: layer.id }) !== null,
  )
  const sizes = useNaturalSizes({ srcs: uploads.map((layer) => layer.src) })
  const template = activeTemplate()
  const soft = uploads.filter((layer) => {
    const pixels = sizes[layer.src]

    return (
      pixels &&
      printResolution({
        layer,
        pixels,
        panelSize: panelPrintSize({ template, panel: layer.panel, panelAspect: layer.surface?.panelAspect }),
      }).quality !== 'sharp'
    )
  })

  if (soft.length === 0) {
    return null
  }

  return (
    <p data-testid="publish-print-note" className="flex items-start gap-2 font-body text-xs text-flv-muted">
      <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-flv-accent" />
      {soft.length === 1
        ? 'One image may print blurry at its size. Select it to see how large it prints sharp.'
        : `${soft.length} images may print blurry at their size. Select one to see how large it prints sharp.`}
    </p>
  )
}
