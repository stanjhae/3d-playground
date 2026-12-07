import { useEditorStore } from '../editor-store'
import { garmentPanels } from '../garments'
import { type PanelScale, fallbackPanelScale } from './garment-trims'
import { useGarmentTrimView } from './trim-view'

/** A render panel's millimetres across, as measured on the model, else a guess from its shape. */
export function panelScaleOf({ panel }: { panel: string }): PanelScale {
  const measured = useGarmentTrimView.getState().scales[panel]

  if (measured) {
    return measured
  }

  const aspect = useEditorStore.getState().document.panelAspects?.[panel] ?? 6 / 7
  return fallbackPanelScale({ aspect })
}

/** "Front", "Right sleeve": a render panel as the garment names it. */
export function panelLabelOf({ panel }: { panel: string }) {
  const garmentId = useEditorStore.getState().garmentId
  return garmentPanels({ garmentId }).find((entry) => entry.id === panel)?.label ?? panel
}
