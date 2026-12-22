import { GRADIENT_DIRECTION_LABELS, GRADIENT_ENDS } from '../base-gradient.ts'
import { MOTIF_LABELS, repeatFactor } from '../base-motifs.ts'
import { type CanonicalDocument, type CanonicalLayer, baseClothColor } from '../canonical-document.ts'
import type { MaterialOverride } from '../design-schema.ts'
import { getFabricById } from '../fabrics.ts'
import { DEFAULT_FIT_SIZE, FIT_SIZES, type FitSize } from '../fit-estimate.ts'
import { shapeSpecFor } from '../garment-shape-params.ts'
import { partLabel } from '../garments.ts'
import { GRAPHIC_ASSETS, GRAPHIC_DEFAULT_AUTHOR, GRAPHIC_DEFAULT_LICENCE } from '../graphics-library.ts'
import { CM_PER_INCH, repeatCm } from '../print-resolution.ts'
import { READY_PRINTS } from '../ready-prints.ts'
import { resolveTemplate } from '../template-manifest.ts'
import { TEXT_FACE_CATALOGUE, faceStyle } from '../text-face-catalogue.ts'
import { oneLineText } from '../text-style.ts'
import type { ArtworkPlacement } from './artwork-placement.ts'
import { allowanceText, formatMm, type ExportPiece } from './pattern-pieces.ts'
import type { CanonicalPattern, PatternCollar } from '../pattern/pattern-document.ts'
import { pocketPrintText, sewnEdgesText, trimName } from '../pattern/trims.ts'
import { BAND_KINDS, BAND_NAMES, EYELET_MM, type GarmentFitting, type GarmentTrims, LOOP_WIDE_MM, PATCH_SHAPE_NAMES, type PanelScale, collarName, graphicWords, isLabel, isPatch, metalName, patchShapeOf, sewnEdgesWords, trimName as garmentTrimName } from '../trims/garment-trims.ts'
import {
  APPROVAL_STAGES,
  SAMPLING_STATUS,
  constructionRows,
  designPatternFabric,
  gradedPoms,
  gradedSeamCheck,
  isKnit,
  mmCell,
} from './sampling-draft.ts'

/**
 * What a tech pack says about a design, as rows of words: its cloth and
 * colours, every layer on every side, the fonts and pictures it uses, its
 * shape, its pattern pieces, a bill of materials, colourways and an empty
 * approvals path; with a pattern, also the graded measurements, seams and
 * stitches and seam check of a sampling draft (`sampling-draft.ts`). Plain
 * data, so it is unit tested; the PDF only lays it out (`tech-pack.ts`).
 */

export type SpecRow = { label: string; value: string; /** Colours to show as swatches beside it. */ swatches?: string[] }

/** A column of a table section: its share of the page's width, and how its cells line up. */
export type SpecColumn = { title: string; width: number; align?: 'left' | 'right' }

/** A grid of cells, for the measurement, construction and approvals tables. */
export type SpecTable = { columns: SpecColumn[]; rows: string[][]; /** Points: room to write in by hand (the approvals). */ minRowHeight?: number }

/** Label and value rows, or a table; `note` is a line under the title. */
export type SpecSection = { title: string; rows: SpecRow[]; note?: string; table?: SpecTable }

const LIBRARY_PREFIX = 'asset_lib_'
const PRINTS = new Map(READY_PRINTS.map((print) => [print.assetId, print]))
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
  const print = PRINTS.get(assetId)

  if (print) {
    return `Ready-made print "${print.label}" (${GRAPHIC_DEFAULT_AUTHOR}, ${GRAPHIC_DEFAULT_LICENCE})`
  }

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
      // As drawn: the bold or italic face where the font has one (client mockups, 11 Dec).
      const drawn = face ? faceStyle({ face: layer.face, bold: layer.bold, italic: layer.italic }) : null
      const styles = [
        drawn && layer.bold && face?.bold ? 'bold' : null,
        drawn?.italicFace ? 'italic' : drawn?.slant ? 'slanted italic' : null,
        layer.underline ? 'underlined' : null,
        layer.align ? `lines ${layer.align}-aligned` : null,
      ].filter(Boolean)
      return {
        label: `Text${hidden}`,
        value: `${name}"${oneLineText(layer.content)}", ${face && drawn ? `${face.label} (${drawn.family} ${drawn.weight}${drawn.italicFace ? ' italic' : ''})` : layer.face}${styles.length ? `, ${styles.join(', ')}` : ''}, ${layer.color}`,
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

/** One base repeat, in cm on the cloth beside the share of the side, where the template measures it. */
function repeatText({ document, period }: { document: CanonicalDocument; period: number }) {
  const share = `${Math.round(period * 100)}% of the side`
  const repeat = repeatCm({ template: document.template, period, patternMode: Boolean(document.pattern) })
  return !repeat ? share : repeat.measured ? `${cmText(repeat.cm)} (${share})` : `${share} (about ${cmText(repeat.cm)})`
}

/** Centimetres, one decimal; never "-0.0". */
function cmText(cm: number) {
  const rounded = Math.round(cm * 10) / 10
  return `${(rounded === 0 ? 0 : rounded).toFixed(1)} cm`
}

/**
 * The cloth each piece is draped and cut in, as the drape picks it: a
 * piece's own, else the design's fabric, else jersey (`build-cloth.ts`).
 */
function drapedCloths({ document }: { document: CanonicalDocument }) {
  const fallback = designPatternFabric({ fabricId: document.base.fabric }) ?? 'jersey'
  return unique((document.pattern?.pieces ?? []).map((piece) => piece.fabric ?? fallback))
}

/**
 * The fabric's name. With none chosen, a Pattern-mode design is still
 * draped and cut in a cloth (jersey by default), so the sheet says which
 * rather than leave "Not chosen" beside "Cut in Jersey" (expert audit P1-3).
 */
function fabricText({ document }: { document: CanonicalDocument }) {
  if (document.base.fabric) {
    return getFabricById({ id: document.base.fabric })?.name ?? document.base.fabric
  }

  const cloths = drapedCloths({ document })
  return cloths.length ? `Not chosen (draped and cut as ${cloths.join(', ')})` : 'Not chosen'
}

function baseRows({ document }: { document: CanonicalDocument }): SpecRow[] {
  const { base } = document
  const rows: SpecRow[] = [{ label: 'Fabric', value: fabricText({ document }) }]

  switch (base.kind) {
    case 'solid':
      rows.push({ label: 'Colour', value: base.color, swatches: [base.color] })
      break
    case 'stripes':
      rows.push({ label: 'Stripes', value: `${base.colors.join(' / ')}, every ${repeatText({ document, period: base.period })}, at ${Math.round((base.angle * 180) / Math.PI)}°`, swatches: [...base.colors] })
      break
    case 'check':
      rows.push({ label: 'Check', value: `${base.colors.join(' / ')}, every ${repeatText({ document, period: base.period })}${turnText({ angle: base.angle })}`, swatches: [...base.colors] })
      break
    case 'motif':
      rows.push({ label: 'Motif', value: `${MOTIF_LABELS[base.motif] ?? base.motif} ${base.colors.join(' / ')}, every ${repeatText({ document, period: base.period * repeatFactor({ pattern: base.motif }) })}${turnText({ angle: base.angle })}`, swatches: [...base.colors] })
      break
    case 'gradient': {
      const [first, second] = GRADIENT_ENDS[base.direction]
      rows.push({
        label: 'Gradient',
        value: `${first.toLowerCase()} ${base.colors[0]} blending to ${second.toLowerCase()} ${base.colors[1]} (${GRADIENT_DIRECTION_LABELS[base.direction].toLowerCase()}), half and half ${Math.round(base.midpoint * 100)}% of the way`,
        swatches: [...base.colors],
      })
      break
    }
    case 'blend':
      rows.push({
        label: 'Colour blend',
        value: `${base.points.length} colour points blending into each other: ${base.points.map((point) => `${point.color} on the ${point.panel}`).join(', ')}`,
        swatches: base.points.map((point) => point.color),
      })
      break
  }

  return rows
}

/** Every colour the design names, in the order first seen. */
export function designColors({ document, overrides = [] }: { document: CanonicalDocument; overrides?: readonly MaterialOverride[] }) {
  const { base } = document
  const colors: string[] = base.kind === 'solid' ? [base.color] : base.kind === 'blend' ? base.points.map((point) => point.color) : [...base.colors]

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
      piece.cut.note,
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
    ...(trims.pockets ?? []).map((pocket) =>
      isPatch(pocket)
        ? {
            label: garmentTrimName({ trims, id: pocket.id }),
            value: `${PATCH_SHAPE_NAMES[patchShapeOf(pocket)]} patch on ${panelLabel(pocket.panel)}, ${patchShapeOf(pocket) === 'circle' ? `${formatMm(pocket.w)} across` : `${formatMm(pocket.w)} × ${formatMm(pocket.h)}`}, ${placementText({ x: pocket.x, y: pocket.y, scale: scaleOf(pocket.panel) })}, stitched all round${pocket.text ? `, embroidered “${pocket.text}”` : pocket.graphic ? `, embroidered ${graphicWords(pocket.graphic)} graphic` : ''}`,
            swatches: [pocket.color ?? '#ffffff', ...(pocket.ink && (pocket.text || pocket.graphic) ? [pocket.ink] : [])] as `#${string}`[],
          }
        : isLabel(pocket)
        ? {
            label: garmentTrimName({ trims, id: pocket.id }),
            value: `Woven label on ${panelLabel(pocket.panel)}, ${formatMm(pocket.w)} × ${formatMm(pocket.h)}, ${placementText({ x: pocket.x, y: pocket.y, scale: scaleOf(pocket.panel) })}, stitched all round`,
            ...(pocket.color ? { swatches: [pocket.color] } : {}),
          }
        : {
            label: garmentTrimName({ trims, id: pocket.id }),
            value: `Patch pocket on ${panelLabel(pocket.panel)}, ${formatMm(pocket.w)} × ${formatMm(pocket.h)}${pocket.r ? `, ${formatMm(pocket.r)} corners` : ''}, ${placementText({ x: pocket.x, y: pocket.y, scale: scaleOf(pocket.panel) })}, sewn on the ${sewnEdgesWords(pocket.sewn)}${pocket.flap ? `, with a ${formatMm(pocket.flap.h)} flap${pocket.flap.button ? ' and button' : ''}` : ''}${pocket.pleat ? ', box pleat down the middle' : ''}${pocket.color ? ', in its own cloth' : ''}`,
            ...(pocket.color ? { swatches: [pocket.color] } : {}),
          },
    ),
    ...(trims.buttons ?? []).map((button) => ({
      label: garmentTrimName({ trims, id: button.id }),
      value: `${formatMm(button.size)} ${button.style === 'rivet' ? `${metalName(button.color).toLowerCase()} rivet, cap and burr` : button.style === 'snap' ? `${metalName(button.color).toLowerCase()} snap, cap, socket, stud and post` : 'four-hole'} on ${panelLabel(button.panel)}, ${placementText({ x: button.x, y: button.y, scale: scaleOf(button.panel) })}`,
      swatches: [button.color],
    })),
    ...(trims.fittings ?? []).map((fitting) => ({
      label: garmentTrimName({ trims, id: fitting.id }),
      value: `${fittingSpecText(fitting)} on ${panelLabel(fitting.panel)}, ${placementText({ x: fitting.x, y: fitting.y, scale: scaleOf(fitting.panel) })}`,
      ...(fitting.color ? { swatches: [fitting.color] } : {}),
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
    ...BAND_KINDS.flatMap((kind) => {
      const band = trims[kind]
      return band
        ? [
            {
              label: BAND_NAMES[kind],
              value: `1×1 rib, ${formatMm(band.height)} deep, knitted on at the ${kind === 'cuffs' ? 'sleeve ends' : 'hem'}${band.color ? '' : ', in the garment’s colour'}`,
              ...(band.color ? { swatches: [band.color] } : {}),
            },
          ]
        : []
    }),
  ]
}

/** A drawstring, zip or set of belt loops as a maker reads it. */
function fittingSpecText(fitting: GarmentFitting) {
  if (fitting.kind === 'drawstring') {
    return `Drawstring through two metal eyelets ${formatMm(EYELET_MM)} across, ${formatMm(fitting.w)} apart, cords hanging ${formatMm(fitting.h ?? 0)}, metal tips`
  }

  if (fitting.kind === 'zip') {
    return `${fitting.teeth === 'match' ? 'Moulded' : 'Metal'} zip, ${formatMm(fitting.w)} stop to stop, running ${fitting.across ? 'across' : 'down'}, ${fitting.color ? 'tape in its own colour' : 'tape in the garment’s colour'}, with slider and pull`
  }

  return `${fitting.count ?? 0} belt loops ${formatMm(LOOP_WIDE_MM)} wide × ${formatMm(fitting.h ?? 0)}, evenly spaced over ${formatMm(fitting.w)}, bar-tacked${fitting.color ? ', in their own cloth' : ''}`
}

/** Pattern-mode trims as rows of materials: the pockets are cut pieces, so only their count and cloth. */
function patternTrimRows({ trims, collar }: { trims: CanonicalPattern['trims']; collar: PatternCollar | null }): SpecRow[] {
  const buttons = trims?.buttons ?? []
  const sizes = [...new Set(buttons.map((button) => formatMm(button.size)))]
  return [
    ...(trims?.pockets ?? []).map((pocket) => ({
      label: trimName({ trims, id: pocket.id }),
      value: `Patch pocket in self fabric, ${formatMm(pocket.w)} × ${formatMm(pocket.h)}${pocket.flap ? `, with a ${formatMm(pocket.flap.h)} flap` : ''} (cut piece, see Pattern pieces)`,
    })),
    ...(buttons.length ? [{ label: 'Buttons', value: `${buttons.length} × ${sizes.join(', ')} four-hole, colour to choose; placed as marked on the pieces` }] : []),
    ...(collar ? [{ label: 'Collar', value: `Rib knit, ${formatMm(collar.height)} high, sewn to the neckline` }] : []),
    ...BAND_KINDS.flatMap((kind) => {
      const band = trims?.[kind]
      return band
        ? [{ label: BAND_NAMES[kind], value: `1×1 rib, ${formatMm(band.height)} deep, knitted on at the ${kind === 'cuffs' ? 'sleeve ends' : 'hem'}${band.color ? '' : ', in the garment’s colour'}`, ...(band.color ? { swatches: [band.color] } : {}) }]
        : []
    }),
  ]
}

/** The design's first colour: the thread is matched to it. */
function mainColor({ document }: { document: CanonicalDocument }) {
  return baseClothColor({ base: document.base }).toLowerCase()
}

/**
 * The bill of materials: fabric (the studio's name for it; composition and
 * weight are left for the designer, since a document doesn't hold them),
 * trims, thread matched to the main colour, and the labels as placeholders.
 * Care symbols are the designer's to choose: the sheet never picks them.
 */
export function bomRows({ document, pattern = null, trimRows = [] }: { document: CanonicalDocument; pattern?: CanonicalPattern | null; trimRows?: readonly SpecRow[] }): SpecRow[] {
  const preset = document.base.fabric ? fabricText({ document }) : null
  const fallback = designPatternFabric({ fabricId: document.base.fabric })
  const byCloth = new Map<string, string[]>()

  for (const piece of pattern?.pieces ?? []) {
    const cloth = piece.fabric ?? fallback
    const named = cloth ? `${cloth[0]!.toUpperCase()}${cloth.slice(1)}` : null
    const name = !cloth ? 'Cloth not set' : cloth === 'woven' ? 'Woven' : `${named} (${isKnit(cloth) ? 'knit' : 'woven'})`
    byCloth.set(name, [...(byCloth.get(name) ?? []), piece.label])
  }

  const color = mainColor({ document })
  const lower = pattern ? !pattern.pieces.some((piece) => piece.place.anchor === 'front' || piece.place.anchor === 'back') : false
  return [
    { label: 'Main fabric', value: `${preset ? `${preset} (the studio’s fabric)` : fabricText({ document })}. Composition and weight: to fill in`, swatches: [color] },
    ...[...byCloth].map(([cloth, labels]) => ({ label: `Cut in ${cloth}`, value: labels.join(', ') })),
    ...trimRows,
    { label: 'Thread', value: `Sewing thread matched to the main colour ${color}; type and ticket to agree with the factory`, swatches: [color] },
    {
      label: 'Main label',
      value: `Brand and size: to be designed. Placement: centre back, sewn into the ${lower ? 'waist' : 'neck'} seam (suggested)`,
    },
    {
      label: 'Care label',
      value: `Care symbols: to be chosen (ISO 3758). Fibre composition: to fill in. Placement: wearer’s left side seam, ${lower ? '100 mm below the waist' : '100 mm above the hem'} (suggested)`,
    },
  ]
}

/** The design as drawn is the first colourway; more are the designer's to add. */
function colourwayRows({ document, overrides, trims }: { document: CanonicalDocument; overrides: readonly MaterialOverride[]; trims: GarmentTrims | null }): SpecRow[] {
  const colors = designColors({ document, overrides })
  const trimColors = unique([
    ...(trims?.buttons ?? []).map((button) => button.color.toLowerCase()),
    ...(trims?.fittings ?? []).flatMap((fitting) => (fitting.color ? [fitting.color.toLowerCase()] : [])),
    ...(trims?.collar?.color ? [trims.collar.color.toLowerCase()] : []),
  ])
  return [
    {
      label: 'Colourway 1 (as designed)',
      value: `Main ${mainColor({ document })}, thread matched${colors.length > 1 ? `; all colours ${colors.join(' ')}` : ''}${trimColors.length ? `; trims ${trimColors.join(' ')}` : ''}`,
      swatches: unique([...colors, ...trimColors]),
    },
    { label: 'Further colourways', value: 'None yet: add each with its fabric, thread, trim and label colours' },
  ]
}

const SIZE_COLUMN_WIDTH = 0.065

/**
 * The sections a factory samples from: graded points of measure, the
 * seam and stitch table and the graded seam check. Only with a pattern;
 * every value comes from its sew lines (`sampling-draft.ts`).
 */
export function samplingSections({ pattern, fabricId = null, sizes = FIT_SIZES, base = DEFAULT_FIT_SIZE }: { pattern: CanonicalPattern; fabricId?: string | null; sizes?: readonly FitSize[]; base?: FitSize }): SpecSection[] {
  const poms = gradedPoms({ pattern, sizes, base })
  const construction = constructionRows({ pattern, fallbackFabric: designPatternFabric({ fabricId }) })
  const seams = gradedSeamCheck({ pattern, sizes, base })
  const sizeTitle = (size: FitSize) => (size === base ? `${size} (sample)` : size)

  return [
    {
      title: `Points of measure, graded (${sizes.length} sizes)`,
      note: `Millimetres, measured flat on the pattern's sew lines, graded from the sample size ${base} by FLV's draft grade rules. Tolerances are draft tolerances, to agree with the factory.`,
      rows: [],
      table: {
        columns: [
          { title: 'Code', width: 0.04 },
          { title: 'Point of measure', width: 0.14 },
          { title: 'How to measure', width: 0.3 },
          { title: 'Tol. ±', width: 0.06, align: 'right' },
          ...sizes.map((size) => ({ title: sizeTitle(size), width: SIZE_COLUMN_WIDTH, align: 'right' as const })),
        ],
        rows: poms.map((pom) => [pom.code, pom.name, pom.how, mmCell(pom.toleranceMm), ...pom.sizes.map(({ mm }) => mmCell(mm))]),
      },
    },
    {
      title: 'Seams and stitches',
      note: `Seam classes to ISO 4916, stitch types to ISO 4915, suggested from each seam's role and the cloth (knit or woven). Letters match the pattern pieces. Cut with allowances of ${allowanceText()}, as the pattern files are cut; stitch density to agree with the factory.`,
      rows: [],
      table: {
        columns: [
          { title: 'Seam', width: 0.045 },
          { title: 'What', width: 0.13 },
          { title: 'Joins', width: 0.17 },
          { title: 'Length, mm', width: 0.1, align: 'right' },
          { title: 'Seam class (ISO 4916)', width: 0.14 },
          { title: 'Stitches (ISO 4915)', width: 0.18 },
          { title: 'Status', width: 0.235 },
        ],
        rows: construction.map((row) => [row.label || '-', row.what, row.joins, row.length.replace(/ mm/g, ''), row.seamClass, row.stitches, row.note]),
      },
    },
    {
      title: 'Graded seam check',
      note: `Each seam's two sides, measured in every size (${sizes.join(', ')}). A seam holds when its sides differ by no more than at ${base} plus 3 mm or 1% of its length. A sleeve cap is eased on purpose.`,
      rows: [],
      table: {
        columns: [
          { title: 'Seam', width: 0.05 },
          { title: 'What', width: 0.18 },
          { title: 'Joins', width: 0.22 },
          { title: `Difference at ${base}, mm`, width: 0.13, align: 'right' },
          { title: 'Worst difference, mm', width: 0.13, align: 'right' },
          { title: 'In size', width: 0.08 },
          { title: 'Holds in every size', width: 0.21 },
        ],
        rows: seams.map((seam) => [
          seam.label,
          seam.what,
          seam.joins,
          mmCell(seam.sampleMm),
          mmCell(seam.worstMm),
          // No size to name when no size differs at all.
          seam.worstMm >= 0.05 ? seam.worstSize : '-',
          seam.kind === 'ease' ? 'Eased on purpose' : seam.ok ? 'Yes' : `No: over the ${mmCell(seam.allowedMm)} mm allowed`,
        ]),
      },
    },
  ]
}

/** A size in cm with inches after it, for a factory working in either. */
function sizeText({ widthCm, heightCm }: { widthCm: number; heightCm: number }) {
  const inches = (cm: number) => (Math.round((cm / CM_PER_INCH) * 10) / 10).toFixed(1)
  return `${cmText(widthCm).replace(' cm', '')} × ${cmText(heightCm)} (${inches(widthCm)} × ${inches(heightCm)} in)`
}

/** What a placed image or word is, by name, for the placement table. */
function artworkName({ layer }: { layer: CanonicalLayer }) {
  const name = layer.name ? `${layer.name}: ` : ''
  const hidden = layer.visible ? '' : ' (hidden)'

  switch (layer.kind) {
    case 'text':
      return `${name}Text "${layer.content}"${hidden}`
    case 'image':
      return `${name}${imageName({ assetId: layer.assetId })}${hidden}`
    default:
      return `${name}${layer.kind}${hidden}`
  }
}

/**
 * Every placed image and word, measured on the cloth (expert audit P1-3):
 * size, where its top edge and centre sit, its turn, and an upload's pixels
 * per inch at that size. Measured on the side's print area, as you look at
 * it, from the template's size for that side; estimated sizes say so.
 */
export function placementSection({ document, placements }: { document: CanonicalDocument; placements: readonly ArtworkPlacement[] }): SpecSection {
  const template = resolveTemplate(document.template)
  const regions = template.ok ? template.manifest.regions : {}
  const found = new Map(
    Object.entries(document.panels).flatMap(([panel, { layers }]) => layers.map((layer) => [layer.id, { panel, layer }] as const)),
  )
  const rows = placements.flatMap(({ layerId, placement, rotationDeg, ppi, vector }) => {
    const entry = found.get(layerId)

    if (!entry) {
      return []
    }

    const about = placement.measured ? '' : '~'
    const across = Math.abs(placement.fromCentreCm) < 0.05 ? 'Centred' : `${cmText(Math.abs(placement.fromCentreCm))} ${placement.fromCentreCm > 0 ? 'right' : 'left'}`
    const below = placement.belowTopCm >= 0 ? cmText(placement.belowTopCm) : `${cmText(-placement.belowTopCm)} above`
    const sharpness = vector
      ? 'Vector: any size'
      : ppi
        ? `${ppi.dpi} ppi${ppi.quality === 'sharp' ? '' : ppi.quality === 'soft' ? ' (may print soft)' : ' (will print blurry)'}`
        : 'Not measured'
    return [[regions[entry.panel]?.label ?? entry.panel, artworkName({ layer: entry.layer }), `${about}${sizeText(placement)}`, `${about}${below}`, `${about}${across}`, `${rotationDeg}°`, sharpness]]
  })

  return {
    title: 'Artwork placement',
    note: 'On the cloth, as you look at each side, in its print area: each artwork’s own box before any turn. Top edge: measured down from the top of the side. Centre: across from the side’s centre line. ~ marks a side the template doesn’t measure (estimated). Print method: to agree with the factory.',
    rows: rows.length ? [] : [{ label: '—', value: 'No images or words placed' }],
    ...(rows.length
      ? {
          table: {
            columns: [
              { title: 'Side', width: 0.08 },
              { title: 'Artwork', width: 0.27 },
              { title: 'Size W × H', width: 0.2 },
              { title: 'Top edge below the top', width: 0.11, align: 'right' as const },
              { title: 'Centre from the centre line', width: 0.12, align: 'right' as const },
              { title: 'Turn', width: 0.06, align: 'right' as const },
              { title: 'Pixels per inch at size', width: 0.16 },
            ],
            rows,
          },
        }
      : {}),
  }
}

/** The approvals path, every sign-off left empty for a person to fill in on paper. */
export function approvalsSection(): SpecSection {
  return {
    title: 'Approvals',
    note: SAMPLING_STATUS,
    rows: [],
    table: {
      columns: [
        { title: 'Stage', width: 0.1 },
        { title: 'What is checked', width: 0.44 },
        { title: 'Approved by', width: 0.28 },
        { title: 'Date', width: 0.18 },
      ],
      rows: APPROVAL_STAGES.map(({ stage, checks }) => [stage, checks, '', '']),
      minRowHeight: 30,
    },
  }
}

export function techPackSpec({
  document,
  overrides = [],
  garmentLabel,
  pieces = [],
  collar = null,
  garmentTrims = null,
  pattern = null,
  placements = null,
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
  /**
   * The pattern the pieces were drawn from: with it the sheet adds the
   * graded points of measure, the seams and stitches and the seam check.
   * Without one (no Pattern mode) those are left out, with a note.
   */
  pattern?: CanonicalPattern | null
  /** Each placed image and word measured on the cloth (`artwork-placement.ts`); null leaves the table out. */
  placements?: readonly ArtworkPlacement[] | null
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
    {
      title: 'Colours',
      note: colors.length ? 'Screen colours (hex). Write in each colour’s Pantone TCX reference once matched to a lab dip.' : undefined,
      rows: colors.map((color, index) => ({ label: `Colour ${index + 1}`, value: `${color} · Pantone TCX: ____________________`, swatches: [color] })),
    },
    {
      title: 'Prints by side',
      rows: Object.entries(document.panels).flatMap(([panel, { layers: panelLayers }]) =>
        panelLayers.map((layer) => {
          const row = layerRow({ layer })
          return { ...row, label: `${regions[panel]?.label ?? panel} · ${row.label}` }
        }),
      ),
    },
    ...(placements ? [placementSection({ document, placements })] : []),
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

  // Trims are materials: listed in the bill, Pattern mode's from the pattern, trims anywhere placed on their side.
  const trimRows = pattern || collar ? patternTrimRows({ trims: pattern?.trims, collar }) : garmentTrims ? garmentTrimRows(garmentTrims) : []
  sections.push({ title: 'Bill of materials', rows: bomRows({ document, pattern, trimRows }) })
  sections.push({ title: 'Colourways', rows: colourwayRows({ document, overrides, trims: pattern ? null : (garmentTrims?.trims ?? null) }) })

  if (pattern) {
    sections.push(...samplingSections({ pattern, fabricId: document.base.fabric }))
  } else {
    sections.push({
      title: 'Measurements and construction',
      rows: [
        {
          label: 'Not in this sheet',
          value: 'This design has no pattern, so the graded points of measure, the seams and stitches and the graded seam check are left out. Turn on Pattern for the garment to add them.',
        },
      ],
    })
  }

  sections.push(approvalsSection())
  return sections.map((section) => (section.rows.length || section.table ? section : { ...section, rows: [{ label: '—', value: 'None' }] }))
}
