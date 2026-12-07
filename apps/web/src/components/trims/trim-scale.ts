import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { garmentPanels } from '../../lib/garments'
import { acrossFace, printFace } from '../../lib/print-face'
import { type PanelScale, fallbackPanelScale } from '../../lib/trims/garment-trims'
import { useGarmentTrimView } from '../../lib/trims/trim-view'

/** A render panel's millimetres across, as measured on the model, else a guess from its shape. */
export function panelScaleOf({ panel }: { panel: string }): PanelScale {
  const measured = useGarmentTrimView.getState().scales[panel]

  if (measured) {
    return measured
  }

  const aspect = useEditorStore.getState().document.panelAspects?.[panel] ?? 6 / 7
  return fallbackPanelScale({ aspect })
}

/** The same, kept current in a component. */
export function usePanelScale({ panel }: { panel: string }): PanelScale {
  const measured = useGarmentTrimView((state) => state.scales[panel])
  const aspect = useEditorStore((state) => state.document.panelAspects?.[panel] ?? 6 / 7)
  return measured ?? fallbackPanelScale({ aspect })
}

/** "Front", "Right sleeve": a render panel as the garment names it. */
export function panelLabelOf({ panel }: { panel: string }) {
  const garmentId = useEditorStore.getState().garmentId
  return garmentPanels({ garmentId }).find((entry) => entry.id === panel)?.label ?? panel
}

/**
 * Where a pocket or button goes when added from the keyboard: a chest
 * pocket on the wearer's left (the front's right as you look at it), else
 * the middle of the side; a button down the middle.
 */
export function defaultSpot({ kind, panel }: { kind: 'pocket' | 'button'; panel: string }) {
  // Shares across what a picture shows of the side, so the middle is the body's centre line.
  const face = printFace({ template: getCanonicalDocument().template, panel })
  const across = (x: number) => Math.round(acrossFace({ x, face }) * 1000) / 1000

  if (kind === 'pocket') {
    return panel === 'front' ? { x: across(0.7), y: 0.68 } : { x: across(0.5), y: 0.5 }
  }

  return { x: across(0.5), y: 0.6 }
}
