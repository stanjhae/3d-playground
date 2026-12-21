import type { DesignDocument, PanelId } from './design-document.ts'
import { printSpaceTable } from './print-space.ts'
import { READY_PRINT_ROWS } from './ready-prints.gen.ts'

/**
 * The Patterns step's ready-made prints (client, 19 Dec): seamless tiles
 * that come with their own colours, for a side or the whole garment. They
 * are drawn by scripts/build-prints.mjs, which also writes the rows this
 * module reads. Ids are stable: a saved design names a print by its library
 * asset id, in an ordinary image `fill` layer, so nothing in the saved
 * format knows about this list.
 */

export const READY_PRINT_GROUPS = [
  { id: 'classic', label: 'Classic' },
  { id: 'nature', label: 'Nature' },
  { id: 'geometric', label: 'Geometric' },
  { id: 'street', label: 'Street' },
] as const

export type ReadyPrintGroup = (typeof READY_PRINT_GROUPS)[number]['id']

export type ReadyPrint = {
  /** Also its file's name: `public/graphics/<id>.svg`. */
  id: string
  label: string
  group: ReadyPrintGroup
  tags: readonly string[]
  src: string
  assetId: string
  /** What the layer list calls it. */
  voice: string
  /** One repeat when first put on, as a share of the front's width. */
  tile: number
}

export const READY_PRINTS: readonly ReadyPrint[] = READY_PRINT_ROWS.map(([id, label, group, tags, tile]) => ({
  id,
  label,
  group,
  tags: tags.split(' '),
  src: `/graphics/${id}.svg`,
  assetId: `asset_lib_${id}`,
  voice: `${label} print`,
  tile,
}))

const BY_ID = new Map(READY_PRINTS.map((print) => [print.id, print]))
const BY_SRC = new Map(READY_PRINTS.map((print) => [print.src, print]))
const ASSET_IDS = new Set(READY_PRINTS.map((print) => print.assetId))

export function readyPrint({ id }: { id: string }) {
  return BY_ID.get(id) ?? null
}

/** The print a fill's image is, or null for an upload or a library graphic. */
export function readyPrintOf({ src }: { src: string }) {
  return BY_SRC.get(src) ?? null
}

/** Whether a saved layer is a ready-made print: a fill of one of these tiles, however it got there. */
export function isReadyPrintLayer({ layer }: { layer: { kind: string; source?: unknown } }) {
  const source = layer.kind === 'fill' ? (layer.source as { assetId?: string } | undefined) : undefined
  return source?.assetId !== undefined && ASSET_IDS.has(source.assetId)
}

/**
 * How many times narrower than the front a panel's print area is, where a
 * fill is drawn to each panel's own width; 1 where the model has a print
 * space, which already measures every panel by the front
 * (`drawPrintSpaceFill`). Pattern mode has none.
 */
function tileFactor({ document, panel }: { document: Pick<DesignDocument, 'modelSrc' | 'pattern' | 'panelUv'>; panel: PanelId }) {
  const front = document.panelUv?.front
  const rect = document.panelUv?.[panel]

  if (!front || !rect || printSpaceTable({ document })?.panels[panel]) {
    return 1
  }

  return (front.u1 - front.u0) / Math.max(1e-6, rect.u1 - rect.u0)
}

/** The `tile` a side's layer stores so that one repeat is `tile` of the front's width on the cloth, sleeves included. */
export function storedPrintTile({ document, panel, tile }: { document: Pick<DesignDocument, 'modelSrc' | 'pattern' | 'panelUv'>; panel: PanelId; tile: number }) {
  const stored = tile * tileFactor({ document, panel })
  // The saved format's bounds (`CANONICAL_LIMITS`), to its six decimals.
  return Math.round(Math.min(1, Math.max(0.05, stored)) * 1e6) / 1e6
}

/** The ready-made print on each side that has one: the top visible one, with its size as the step shows it. */
export function readyPrintsOn({ document }: { document: Pick<DesignDocument, 'modelSrc' | 'pattern' | 'panelUv' | 'layers'> }) {
  const on = new Map<PanelId, { print: ReadyPrint; layerId: string; tile: number; locked: boolean; opaque: boolean }>()

  for (const layer of document.layers) {
    const print = layer.kind === 'fill' && layer.visible && layer.source.kind === 'image' ? readyPrintOf({ src: layer.source.src }) : null

    if (print && layer.kind === 'fill') {
      on.set(layer.panel, {
        print,
        layerId: layer.id,
        tile: layer.tile / tileFactor({ document, panel: layer.panel }),
        locked: layer.locked === true,
        opaque: layer.opacity >= 0.95,
      })
    }
  }

  return on
}
