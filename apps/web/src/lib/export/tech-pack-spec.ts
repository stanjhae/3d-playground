import { MOTIF_LABELS } from '../base-motifs.ts'
import type { CanonicalDocument, CanonicalLayer } from '../canonical-document.ts'
import type { MaterialOverride } from '../design-schema.ts'
import { getFabricById } from '../fabrics.ts'
import { shapeSpecFor } from '../garment-shape-params.ts'
import { partLabel } from '../garments.ts'
import { GRAPHIC_ASSETS } from '../graphics-library.ts'
import { resolveTemplate } from '../template-manifest.ts'
import { TEXT_FACE_CATALOGUE } from '../text-face-catalogue.ts'
import { formatMm, type ExportPiece } from './pattern-pieces.ts'
import type { PatternCollar } from '../pattern/pattern-document.ts'
import { pocketPrintText, sewnEdgesText } from '../pattern/trims.ts'
import { type GarmentTrims, type PanelScale, collarName, sewnEdgesWords } from '../trims/garment-trims.ts'

/**
 * What a tech pack says about a design, as rows of words: its cloth and
 * colours, every layer on every side, the fonts and pictures it uses, its
 * shape, and its pattern pieces. Plain data, so it is unit tested; the PDF
 * only lays it out (`tech-pack.ts`).
 */

export type SpecRow = { label: string; value: string; /** Colours to show as swatches beside it. */ swatches?: string[] }
export type SpecSection = { title: string; rows: SpecRow[] }

const LIBRARY_PREFIX = 'asset_lib_'
const GRAPHICS = new Map(GRAPHIC_ASSETS.map((asset) => [asset.id, asset]))

function unique<T>(items: readonly T[]) {
  return [...new Set(items)]
}

function percent(value: number) {
  const rounded = Math.round(value * 100)
  return `${rounded > 0 ? '+' : ''}${rounded}%`
}

/** An uploaded image or a library graphic, by name. */
export function imageName({ assetId }: { assetId: string }) {
  if (assetId.startsWith(LIBRARY_PREFIX)) {
    const graphic = GRAPHICS.get(assetId.slice(LIBRARY_PREFIX.length))
    return graphic ? `Graphic "${graphic.label}" (${graphic.author}, ${graphic.licence})` : `Graphic ${assetId.slice(LIBRARY_PREFIX.length)}`
  }

  return `Uploaded image ${assetId}`
}

function layerRow({ layer }: { layer: CanonicalLayer }): SpecRow {
  const name = layer.name ? `${layer.name}: ` : ''
  const hidden = layer.visible ? '' : ' (hidden)'

  switch (layer.kind) {
    case 'paint': {
      const colors = unique(layer.strokes.flatMap((stroke) => (stroke.tool === 'brush' ? [stroke.color] : [])))
      return {
        label: `Paint${hidden}`,
        value: `${name}${layer.strokes.length} stroke${layer.strokes.length === 1 ? '' : 's'}${colors.length ? `, ${colors.join(' ')}` : ''}`,
        swatches: colors,
      }
    }
    case 'text': {
      const face = TEXT_FACE_CATALOGUE[layer.face]
      return {
        label: `Text${hidden}`,
        value: `${name}"${layer.content}", ${face ? `${face.label} (${face.family} ${face.weight})` : layer.face}, ${layer.color}`,
        swatches: [layer.color],
      }
    }
    case 'image':
      return { label: `Image${hidden}`, value: `${name}${imageName({ assetId: layer.assetId })}` }
    case 'fill':
      return 'pattern' in layer.source
        ? {
            label: `Fill${hidden}`,
            value: `${name}${layer.source.pattern === 'check' ? 'Check' : 'Stripes'} ${layer.source.colors.join(' / ')}, repeat ${Math.round(layer.tile * 100)}% of the side`,
            swatches: [...layer.source.colors],
          }
        : { label: `Fill${hidden}`, value: `${name}${imageName({ assetId: layer.source.assetId })}, repeat ${Math.round(layer.tile * 100)}% of the side` }
  }
}

/** A check's or motif's turn, when it has one, for the factory. */
function turnText({ angle }: { angle?: number }) {
  return angle ? `, at ${Math.round((angle * 180) / Math.PI)}°` : ''
}

function baseRows({ document }: { document: CanonicalDocument }): SpecRow[] {
  const { base } = document
  const fabric = base.fabric ? (getFabricById({ id: base.fabric })?.name ?? base.fabric) : 'Not chosen'
  const rows: SpecRow[] = [{ label: 'Fabric', value: fabric }]

  switch (base.kind) {
    case 'solid':
      rows.push({ label: 'Colour', value: base.color, swatches: [base.color] })
      break
    case 'stripes':
      rows.push({ label: 'Stripes', value: `${base.colors.join(' / ')}, every ${Math.round(base.period * 100)}% of the side, at ${Math.round((base.angle * 180) / Math.PI)}°`, swatches: [...base.colors] })
      break
    case 'check':
      rows.push({ label: 'Check', value: `${base.colors.join(' / ')}, every ${Math.round(base.period * 100)}% of the side${turnText({ angle: base.angle })}`, swatches: [...base.colors] })
      break
    case 'motif':
      rows.push({ label: 'Motif', value: `${MOTIF_LABELS[base.motif] ?? base.motif} ${base.colors.join(' / ')}, every ${Math.round(base.period * 100)}% of the side${turnText({ angle: base.angle })}`, swatches: [...base.colors] })
      break
  }

  return rows
}

/** Every colour the design names, in the order first seen. */
export function designColors({ document, overrides = [] }: { document: CanonicalDocument; overrides?: readonly MaterialOverride[] }) {
  const { base } = document
  const colors: string[] = base.kind === 'solid' ? [base.color] : [...base.colors]

  for (const override of overrides) {
    if (override.color) {
      colors.push(override.color)
    }
  }

  for (const panel of Object.values(document.panels)) {
    for (const layer of panel.layers) {
      colors.push(...(layerRow({ layer }).swatches ?? []))
    }
  }

  return unique(colors.map((color) => color.toLowerCase()))
}

export function shapeRows({ document }: { document: CanonicalDocument }): SpecRow[] {
  if (document.pattern) {
    return [{ label: 'Shape', value: 'Set by the pattern pieces (Pattern mode)' }]
  }

  const spec = shapeSpecFor({ template: document.template })

  if (!spec) {
    return [{ label: 'Shape', value: 'This garment has no shape sliders' }]
  }

  return spec.controls.map((control) => {
    const value = document.shape?.[control.field] ?? 0
    const limits = spec.limits[control.field]
    // The neckline runs 0 (as made) to 1 (deepest); the rest are ± a fraction of themselves.
    const shown = control.field === 'necklineDepth' ? `${Math.round(value * 100)}% of the deepest` : value === 0 ? 'As made' : percent(value)
    return { label: control.label, value: limits ? `${shown} (range ${percent(limits.min)} to ${percent(limits.max)})` : shown }
  })
}

export function patternRows({ pieces }: { pieces: readonly ExportPiece[] }): SpecRow[] {
  return pieces.map((piece) => ({
    label: `${piece.label}${piece.mirrored ? ' (mirrored)' : ''}`,
    value: [
      `${formatMm(piece.widthMm)} × ${formatMm(piece.heightMm)} cut`,
      `${Math.round(piece.areaMm2 / 100) / 100} dm² sewn`,
      ...(piece.fabric ? [piece.fabric] : []),
      ...piece.seams.map((seam) => `${seam.label} ${formatMm(seam.lengthMm)} to ${seam.joins}`),
      ...(piece.sewnOnto ? [`sewn onto ${piece.sewnOnto.label} along the ${sewnEdgesText(piece.sewnOnto.edges)}`, pocketPrintText({ print: piece.sewnOnto.print, host: piece.sewnOnto.label }).toLowerCase()] : []),
      ...(piece.marks.buttons.length ? [`${piece.marks.buttons.length} button${piece.marks.buttons.length === 1 ? '' : 's'} (${[...new Set(piece.marks.buttons.map((button) => formatMm(button.sizeMm)))].join(', ')})`] : []),
    ].join(', '),
  }))
}

/** Where a trim's centre sits on its side, as you look at it, from the side's middle. */
function placementText({ x, y, scale }: { x: number; y: number; scale: PanelScale }) {
  const across = Math.round((x - 0.5) * scale.mmX)
  const up = Math.round((y - 0.5) * scale.mmY)
  const sideways = across === 0 ? 'on the middle line' : `${formatMm(Math.abs(across))} ${across > 0 ? 'right' : 'left'} of the middle`
  const height = up === 0 ? 'half way up' : `${formatMm(Math.abs(up))} ${up > 0 ? 'above' : 'below'} the middle`
  return `centre ${sideways}, ${height}`
}

/**
 * Trims anywhere (`document.trims`), in the render frame (as you look at
 * each side), placed in millimetres from each side's middle by the scale the
 * studio measured on the model.
 */
export function garmentTrimRows({ trims, panelLabel, scaleOf }: { trims: GarmentTrims; panelLabel: (panel: string) => string; scaleOf: (panel: string) => PanelScale }): SpecRow[] {
  return [
    ...(trims.pockets ?? []).map((pocket, index) => ({
      label: `Pocket ${index + 1}`,
      value: `Patch pocket on ${panelLabel(pocket.panel)}, ${formatMm(pocket.w)} × ${formatMm(pocket.h)}${pocket.r ? `, ${formatMm(pocket.r)} corners` : ''}, ${placementText({ x: pocket.x, y: pocket.y, scale: scaleOf(pocket.panel) })}, sewn on the ${sewnEdgesWords(pocket.sewn)}`,
    })),
    ...(trims.buttons ?? []).map((button, index) => ({
      label: `Button ${index + 1}`,
      value: `${formatMm(button.size)} four-hole on ${panelLabel(button.panel)}, ${placementText({ x: button.x, y: button.y, scale: scaleOf(button.panel) })}`,
      swatches: [button.color],
    })),
    ...(trims.collar
      ? [
          {
            label: 'Collar',
            value: `${collarName(trims.collar.style)}, ${formatMm(trims.collar.height)} ${trims.collar.style === 'rib' ? 'high' : 'deep'}, sewn to the neckline${trims.collar.color ? '' : ', in the garment’s colour'}`,
            ...(trims.collar.color ? { swatches: [trims.collar.color] } : {}),
          },
        ]
      : []),
  ]
}

export function techPackSpec({
  document,
  overrides = [],
  garmentLabel,
  pieces = [],
  collar = null,
  garmentTrims = null,
}: {
  document: CanonicalDocument
  /** The render document's part colours (`DesignDocument.overrides`). */
  overrides?: readonly MaterialOverride[]
  garmentLabel: string
  pieces?: readonly ExportPiece[]
  /** A rib collar (Pattern mode trims): swept, so not a cut piece. */
  collar?: PatternCollar | null
  /** Trims anywhere, with how to name and measure each side (`garmentTrimRows`). */
  garmentTrims?: Parameters<typeof garmentTrimRows>[0] | null
}): SpecSection[] {
  const template = resolveTemplate(document.template)
  const regions = template.ok ? template.manifest.regions : {}
  const layers = Object.entries(document.panels).flatMap(([panel, { layers }]) => layers.map((layer) => ({ panel, layer })))
  const faces = unique(layers.flatMap(({ layer }) => (layer.kind === 'text' ? [layer.face] : [])))
  const images = unique(
    layers.flatMap(({ layer }) =>
      layer.kind === 'image' ? [layer.assetId] : layer.kind === 'fill' && 'assetId' in layer.source ? [layer.source.assetId] : [],
    ),
  )
  const parts = overrides.filter((override) => override.color)
  const colors = designColors({ document, overrides })
  const sections: SpecSection[] = [
    {
      title: 'Garment',
      rows: [
        { label: 'Garment', value: `${garmentLabel} (template ${document.template.id} v${document.template.version})` },
        ...baseRows({ document }),
        ...parts.map((override) => ({ label: partLabel({ meshName: override.meshName }), value: override.color!, swatches: [override.color!] })),
      ],
    },
    { title: 'Colours', rows: colors.length ? [{ label: `${colors.length} in all`, value: colors.join('  '), swatches: colors }] : [] },
    {
      title: 'Prints by side',
      rows: Object.entries(document.panels).flatMap(([panel, { layers: panelLayers }]) =>
        panelLayers.map((layer) => {
          const row = layerRow({ layer })
          return { ...row, label: `${regions[panel]?.label ?? panel} · ${row.label}` }
        }),
      ),
    },
    {
      title: 'Text and fonts',
      rows: faces.map((face) => {
        const info = TEXT_FACE_CATALOGUE[face]
        return { label: info?.label ?? face, value: info ? `${info.family} ${info.weight}, ${info.package}, ${info.license}` : face }
      }),
    },
    { title: 'Images and graphics', rows: images.map((assetId) => ({ label: assetId.startsWith(LIBRARY_PREFIX) ? 'Graphic' : 'Upload', value: imageName({ assetId }) })) },
    { title: 'Shape', rows: shapeRows({ document }) },
  ]

  if (pieces.length > 0) {
    sections.push({ title: 'Pattern pieces', rows: patternRows({ pieces }) })
  }

  if (collar) {
    sections.push({ title: 'Trims', rows: [{ label: 'Collar', value: `Rib knit, ${formatMm(collar.height)} high, sewn to the neckline` }] })
  } else if (garmentTrims) {
    const rows = garmentTrimRows(garmentTrims)

    if (rows.length) {
      sections.push({ title: 'Trims', rows })
    }
  }

  return sections.map((section) => (section.rows.length ? section : { ...section, rows: [{ label: '—', value: 'None' }] }))
}
