import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { acrossFace, printFace } from '../../lib/print-face'
import {
  DEFAULT_POCKET_MM,
  type PanelScale,
  type TrimEdit,
  type TrimKind,
  type TrimPresetId,
  fallbackPanelScale,
  fittingDefaults,
  fittingSpot,
  isFittingKind,
  placeTrimEdit,
  pocketHalfExtent,
} from '../../lib/trims/garment-trims'
import { panelLabelOf, panelScaleOf } from '../../lib/trims/panel-scale'
import { useGarmentTrimView } from '../../lib/trims/trim-view'

/** The same, kept current in a component. */
export function usePanelScale({ panel }: { panel: string }): PanelScale {
  const measured = useGarmentTrimView((state) => state.scales[panel])
  const aspect = useEditorStore((state) => state.document.panelAspects?.[panel] ?? 6 / 7)
  return measured ?? fallbackPanelScale({ aspect })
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
  const candidates =
    kind === 'pocket'
      ? panel === 'front'
        ? [
            [0.7, 0.68],
            [0.68, 0.6],
            [0.66, 0.4],
            [0.7, 0.3],
            [0.5, 0.5],
          ]
        : [
            [0.5, 0.5],
            [0.5, 0.65],
            [0.5, 0.35],
          ]
      : [
          [0.5, 0.6],
          [0.5, 0.5],
          [0.5, 0.75],
        ]
  const spots = candidates.map(([x, y]) => ({ x: across(x!), y: y! }))
  // The first that sits on the cloth (a dress's front has a gap between bodice and skirt), measured on the model when it has been.
  const onCloth = useGarmentTrimView.getState().onCloth
  const scale = panelScaleOf({ panel })
  const reach = kind === 'pocket' ? pocketHalfExtent({ pocket: DEFAULT_POCKET_MM, scale }) : { hx: 0, hy: 0 }
  const fits = ({ x, y }: { x: number; y: number }) =>
    !onCloth ||
    [
      [0, 0],
      [-0.8, -0.8],
      [0.8, -0.8],
      [-0.8, 0.8],
      [0.8, 0.8],
    ].every(([dx, dy]) => onCloth(panel, x + dx! * reach.hx, y + dy! * reach.hy))
  return spots.find(fits) ?? spots[0]!
}

/** The body's centre line across a panel: the middle of what a picture shows of it. */
function centreOf({ panel }: { panel: string }) {
  const face = printFace({ template: getCanonicalDocument().template, panel })
  return Math.round(acrossFace({ x: 0.5, face }) * 1000) / 1000
}

/**
 * The edit that adds a trim waiting to be placed at a panel point (a tap
 * on a side or the garment), or at its default spot from the keyboard
 * (`at` left out). A drawstring or a set of belt loops goes to the top of
 * that panel's cloth, centred: the waist, a hoodie's neckline.
 */
export function placeTrim({
  kind,
  id,
  panel,
  at,
  scale,
  preset,
  onCloth = useGarmentTrimView.getState().onCloth,
}: {
  kind: TrimKind
  id: string
  panel: string
  at?: { x: number; y: number }
  scale: PanelScale
  preset?: TrimPresetId | null
  onCloth?: ((panel: string, x: number, y: number) => boolean) | null
}): TrimEdit {
  const garmentId = useEditorStore.getState().garmentId
  const snapped = isFittingKind(kind) ? fittingSpot({ kind, garmentId, panel, centreX: centreOf({ panel }), scale, onCloth }) : null
  // From the keyboard a front zip goes down the centre line; a pocket zip where a pocket would.
  const frontZip = kind === 'zip' && !fittingDefaults({ kind, garmentId }).across
  const spot = snapped ?? at ?? (frontZip ? { x: centreOf({ panel }), y: 0.55 } : defaultSpot({ kind: kind === 'button' || kind === 'rivet' || kind === 'snap' ? 'button' : 'pocket', panel }))
  return placeTrimEdit({ kind, id, panel, ...spot, scale, preset, garmentId })
}

export { panelLabelOf, panelScaleOf }
